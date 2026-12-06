import { outbox } from '@herobm/db-schema';
import { EntityType, EventType, SystemResource } from '@herobm/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { emitEvent } from '../common/emit-event';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { RetryOutboxEventDto, RetryOutboxEventResponseDto } from './dto';

export class SyncSummaryDto {
  @ApiProperty() pending!: number;
  @ApiProperty() processed!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() total!: number;
}

export class TypeBreakdownDto {
  @ApiProperty() eventType!: string;
  @ApiProperty() total!: number;
  @ApiProperty() pending!: number;
  @ApiProperty() processed!: number;
  @ApiProperty() failed!: number;
}

export class OutboxEventDto {
  @ApiProperty() outboxId!: string;
  @ApiProperty() entityType!: string;
  @ApiProperty() entityId!: string;
  @ApiProperty() eventType!: string;
  @ApiProperty() payload!: unknown;
  @ApiProperty() createdOn!: Date;
  @ApiProperty({ required: false }) processedAt!: Date;
  @ApiProperty({ required: false }) lastError!: string;
}

export class SyncStatusResponseDto {
  @ApiProperty({ type: SyncSummaryDto }) summary!: SyncSummaryDto;
  @ApiProperty({ type: [TypeBreakdownDto] }) byType!: TypeBreakdownDto[];
  @ApiProperty({ type: [OutboxEventDto] }) recentEvents!: OutboxEventDto[];
}

export class SyncEventsResponseDto {
  @ApiProperty({ type: [OutboxEventDto] }) events!: OutboxEventDto[];
  @ApiProperty() total!: number;
}

export class DeleteEventsResponseDto {
  @ApiProperty() deleted!: number;
  @ApiProperty() eventType!: string;
}

@ApiTags('Webhooks & Events')
@ApiBearerAuth()
@Controller('settings/external-sync')
@CasbinResource(SystemResource.SETTINGS)
export class ExternalSyncController {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  private parseLimit(limitStr?: string): number {
    const parsed = Number.parseInt(limitStr || '50', 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 200) : 50;
  }

  /**
   * Returns a summary overview of outbox health + recent events for the sync dashboard.
   */
  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Sync Status',
    description:
      'Retrieve summary counts and recent events for the external sync dashboard.',
  })
  @ApiOkResponse({ type: SyncStatusResponseDto })
  @ApiQuery({ name: 'limit', required: false })
  async getSyncStatus(@Query('limit') limitStr?: string) {
    const limit = this.parseLimit(limitStr);

    const [pendingResult] = await this.db
      .select({ count: count() })
      .from(outbox)
      .where(and(isNull(outbox.processedAt), isNull(outbox.lastError)));

    const [processedResult] = await this.db
      .select({ count: count() })
      .from(outbox)
      .where(isNotNull(outbox.processedAt));

    const [failedResult] = await this.db
      .select({ count: count() })
      .from(outbox)
      .where(isNotNull(outbox.lastError));

    const byType = await this.db
      .select({
        eventType: outbox.eventType,
        total: count(),
        pending: sql<number>`COUNT(*) FILTER (WHERE ${outbox.processedAt} IS NULL AND ${outbox.lastError} IS NULL)`,
        processed: sql<number>`COUNT(*) FILTER (WHERE ${outbox.processedAt} IS NOT NULL)`,
        failed: sql<number>`COUNT(*) FILTER (WHERE ${outbox.lastError} IS NOT NULL)`,
      })
      .from(outbox)
      .groupBy(outbox.eventType)
      .orderBy(outbox.eventType);

    const recentEvents = await this.db
      .select({
        outboxId: outbox.outboxId,
        entityType: outbox.entityType,
        entityId: outbox.entityId,
        eventType: outbox.eventType,
        payload: outbox.payload,
        createdOn: outbox.createdOn,
        processedAt: outbox.processedAt,
        lastError: outbox.lastError,
      })
      .from(outbox)
      .orderBy(desc(outbox.createdOn))
      .limit(limit);

    const pending = Number(pendingResult?.count ?? 0);
    const processed = Number(processedResult?.count ?? 0);
    const failed = Number(failedResult?.count ?? 0);

    return {
      summary: {
        pending,
        processed,
        failed,
        total: pending + processed + failed,
      },
      byType,
      recentEvents,
    };
  }

  /**
   * Returns outbox events for a specific event type (pending only by default).
   */
  @Get('events')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Events By Type',
    description:
      'Retrieve pending or processed outbox events for a specific type.',
  })
  @ApiOkResponse({ type: SyncEventsResponseDto })
  @ApiQuery({ name: 'type', required: true })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async getEventsByType(
    @Query('type') eventType: string,
    @Query('status') status?: string,
    @Query('limit') limitStr?: string,
  ) {
    if (!eventType?.trim()) {
      throw new BadRequestException('type query parameter is required');
    }

    const limit = this.parseLimit(limitStr);

    const conditions = [eq(outbox.eventType, eventType)];
    if (status === 'processed') {
      conditions.push(isNotNull(outbox.processedAt));
    } else if (status === 'failed') {
      conditions.push(isNotNull(outbox.lastError));
    } else if (status === 'all') {
      // no additional conditions
    } else {
      // default: pending only
      conditions.push(isNull(outbox.processedAt));
      conditions.push(isNull(outbox.lastError));
    }

    const whereClause = and(...conditions);

    const [events, [totalResult]] = await Promise.all([
      this.db
        .select({
          outboxId: outbox.outboxId,
          entityType: outbox.entityType,
          entityId: outbox.entityId,
          eventType: outbox.eventType,
          payload: outbox.payload,
          createdOn: outbox.createdOn,
          processedAt: outbox.processedAt,
          lastError: outbox.lastError,
        })
        .from(outbox)
        .where(whereClause)
        .orderBy(desc(outbox.createdOn))
        .limit(limit),
      this.db.select({ count: count() }).from(outbox).where(whereClause),
    ]);

    return { events, total: Number(totalResult?.count ?? 0) };
  }

  /**
   * Resets a specific outbox event to pending so the relay worker re-processes it.
   */
  @Post('events/:outboxId/retry')
  @HttpCode(200)
  @ApiBody({ type: RetryOutboxEventDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Retry Outbox Event',
    description:
      'Resets processedAt, lockedUntil, and lastError on a specific outbox event so the worker replays it.',
  })
  @ApiOkResponse({ type: RetryOutboxEventResponseDto })
  async retryEvent(
    @Param('outboxId') outboxId: string,
    @Body() body: RetryOutboxEventDto,
    @AuthUser() user: JwtUser,
  ): Promise<RetryOutboxEventResponseDto> {
    return this.db.transaction(async (tx) => {
      const existingRows = await tx
        .select({
          outboxId: outbox.outboxId,
          eventType: outbox.eventType,
        })
        .from(outbox)
        .where(eq(outbox.outboxId, outboxId))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundException('Outbox event not found');
      }

      await tx
        .update(outbox)
        .set({
          processedAt: null,
          lockedUntil: null,
          lastError: null,
        })
        .where(eq(outbox.outboxId, outboxId));

      await tx.execute(
        sql`SELECT pg_notify('herobm_outbox_events', ${outboxId})`,
      );

      await emitEvent(tx, {
        entityType: EntityType.INTEGRATION,
        entityId: outboxId,
        eventType: EventType.UPDATED,
        entityDisplayName: `Outbox Event Retried: ${existing.eventType}`,
        payload: {
          action: 'outbox_event_retried',
          outboxId,
          eventType: existing.eventType,
          reason: body?.reason,
        },
        actor: user?.username || 'system',
      });

      return { success: true, outboxId };
    });
  }

  /**
   * Clears (deletes) all outbox events of a given type.
   * Affects only pending events by default; pass status=all to delete everything.
   */
  @Delete('events')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Clear Events By Type',
    description: 'Delete all pending or failed outbox events of a given type.',
  })
  @ApiOkResponse({ type: DeleteEventsResponseDto })
  @ApiQuery({ name: 'type', required: true })
  @ApiQuery({ name: 'status', required: false })
  async clearEventsByType(
    @Query('type') eventType: string,
    @AuthUser() user: JwtUser,
    @Query('status') status?: string,
  ) {
    if (!eventType?.trim()) {
      throw new BadRequestException('type query parameter is required');
    }

    const conditions = [eq(outbox.eventType, eventType)];
    if (status === 'failed') {
      conditions.push(isNotNull(outbox.lastError));
    } else if (status !== 'all') {
      // Default: only clear pending events
      conditions.push(isNull(outbox.processedAt));
      conditions.push(isNull(outbox.lastError));
    }

    return this.db.transaction(async (tx) => {
      const result = await tx
        .delete(outbox)
        .where(and(...conditions))
        .returning({ id: outbox.outboxId });

      await emitEvent(tx, {
        entityType: EntityType.INTEGRATION,
        entityId: result[0]?.id ?? randomUUID(),
        eventType: EventType.UPDATED,
        entityDisplayName: `External Sync Outbox Cleared: ${eventType}`,
        payload: {
          eventType,
          status: status || 'pending',
          deleted: result.length,
        },
        actor: user?.username || 'system',
      });

      return { deleted: result.length, eventType };
    });
  }
}
