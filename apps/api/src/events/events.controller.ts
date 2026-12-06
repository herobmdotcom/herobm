import { outbox } from '@herobm/db-schema';
import { SystemResource } from '@herobm/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import * as crypto from 'crypto';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { emitEvent } from '../common/emit-event';
import {
  EntityType,
  EventType,
  EXTERNAL_EVENT_PATTERN,
} from '../common/event-types';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { PublishEventDto, PublishEventResponseDto } from './dto';

@ApiTags('Webhooks & Events')
@ApiBearerAuth()
@Controller('events')
@CasbinResource(SystemResource.EVENTS) // Assigning 'events' resource for Casbin
export class EventsController {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  @Post('publish')
  @ApiBody({ type: PublishEventDto })
  @CasbinAction('write')
  @ApiCreatedResponse({
    description: 'The event was successfully published.',
    type: PublishEventResponseDto,
  })
  @ApiOperation({
    summary: 'Publish External Event',
    description:
      "Publishes a custom external event (must match 'external.<name>') to the backend message queue (outbox) to trigger workflows or webhooks.",
  })
  async publish(@Body() body: PublishEventDto, @AuthUser() user: JwtUser) {
    const { type, payload, entityDisplayName } = body;

    if (!EXTERNAL_EVENT_PATTERN.test(type)) {
      throw new BadRequestException(
        `Unsupported event type '${type}'. Published events must match 'external.<name>'.`,
      );
    }

    const entityId = crypto.randomUUID();
    const displayName = entityDisplayName?.trim() || type;
    const cleanPayload =
      payload && typeof payload === 'object' ? payload : { value: payload };
    const actor = user?.username || 'system';

    const inserted = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(outbox)
        .values({
          entityType: 'external_event',
          entityId,
          eventType: type,
          entityDisplayName: displayName,
          payload: cleanPayload,
        })
        .returning({ outboxId: outbox.outboxId });

      await emitEvent(tx, {
        entityType: EntityType.INTEGRATION,
        entityId,
        eventType: EventType.CREATED,
        entityDisplayName: displayName,
        payload: {
          eventType: type,
          action: 'external_event_published',
        },
        actor,
      });

      return row;
    });

    return { success: true, outboxId: inserted.outboxId };
  }
}
