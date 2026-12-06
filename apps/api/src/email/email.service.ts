import { emailOutbox } from '@herobm/db-schema';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EntityTypeValue, EventType } from '../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { EmailListQueryDto } from './dto';

export interface QueueEmailParams {
  entityType?: EntityTypeValue;
  entityId?: string;
  toAddress: string;
  replyTo?: string;
  subject: string;
  htmlBody: string;
  attachments?: { filename: string; contentType: string; content?: string }[];
  actor?: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleDB) {}

  async findAll(query: EmailListQueryDto = {}) {
    if (!this.db) {
      throw new Error('DrizzleDB not available');
    }
    const { limit, cursor, direction, searchTerm } =
      parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      createdAt: assertValidIsoTimestamp,
      id: assertValidUuid,
    });

    const conditions = [];
    if (query.entityType) {
      conditions.push(eq(emailOutbox.entityType, query.entityType));
    }
    if (query.entityId) {
      conditions.push(eq(emailOutbox.entityId, query.entityId));
    }
    if (query.status) {
      conditions.push(eq(emailOutbox.status, query.status));
    }
    if (searchTerm) {
      const rawSearch = searchTerm.replace(/^%+|%+$/g, '');
      const pattern = `%${rawSearch}%`;
      conditions.push(
        or(
          ilike(emailOutbox.toAddress, pattern),
          ilike(emailOutbox.subject, pattern),
          ilike(emailOutbox.lastError, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let qb = this.db
      .select({
        id: emailOutbox.id,
        entityType: emailOutbox.entityType,
        entityId: emailOutbox.entityId,
        toAddress: emailOutbox.toAddress,
        subject: emailOutbox.subject,
        status: emailOutbox.status,
        retries: emailOutbox.retries,
        lastError: emailOutbox.lastError,
        nextRetryAt: emailOutbox.nextRetryAt,
        createdAt: emailOutbox.createdAt,
        createdAtCursor: sql<string>`to_char(${emailOutbox.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        processedAt: emailOutbox.processedAt,
        attachments: emailOutbox.attachments,
      })
      .from(emailOutbox)
      .$dynamic();

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    let countQb = this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(emailOutbox)
      .$dynamic();
    if (whereClause) {
      countQb = countQb.where(whereClause);
    }
    const [{ count }] = await countQb;

    const {
      data: rows,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const cursorTs = sql`${c.createdAt}::timestamptz`;
        const cursorCond =
          dir === 'next'
            ? or(
                sql`${emailOutbox.createdAt} < ${cursorTs}`,
                and(
                  sql`${emailOutbox.createdAt} = ${cursorTs}`,
                  sql`${emailOutbox.id} < ${c.id}`,
                ),
              )
            : or(
                sql`${emailOutbox.createdAt} > ${cursorTs}`,
                and(
                  sql`${emailOutbox.createdAt} = ${cursorTs}`,
                  sql`${emailOutbox.id} > ${c.id}`,
                ),
              );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return q.orderBy(
          orderFn(emailOutbox.createdAt),
          orderFn(emailOutbox.id),
        );
      },
      encodeRow: (row) => ({
        createdAt: row.createdAtCursor,
        id: row.id,
      }),
    });

    // ADV-256: Strip base64 attachment payloads from list responses
    const data = rows.map(({ createdAtCursor: _c, ...row }) => ({
      ...row,
      attachments: Array.isArray(row.attachments)
        ? (
            row.attachments as Array<{
              filename?: string;
              contentType?: string;
            }>
          ).map(({ filename, contentType }) => ({ filename, contentType }))
        : null,
    }));

    return {
      data,
      limit,
      total: Number(count || 0),
      nextCursor,
      prevCursor,
    };
  }

  /**
   * Securely queues an email to be sent asynchronously by the outbox worker.
   * This must be called within an existing Drizzle transaction to ensure exactly-once delivery semantics.
   */
  async queueEmail(tx: DrizzleDB, params: QueueEmailParams): Promise<void> {
    this.logger.debug(
      `Queueing email to ${params.toAddress} (subject: ${params.subject})`,
    );

    const [insertedEmail] = await tx
      .insert(emailOutbox)
      .values({
        entityType: params.entityType,
        entityId: params.entityId,
        toAddress: params.toAddress,
        replyTo: params.replyTo,
        subject: params.subject,
        htmlBody: params.htmlBody,
        attachments: params.attachments || [],
        status: 'pending',
        retries: 0,
      })
      .returning({ id: emailOutbox.id });

    const payload = {
      emailId: insertedEmail.id,
      toAddress: params.toAddress,
      subject: params.subject,
    };

    // 1. Always log an event specifically for the EMAIL entity
    await emitEvent(tx, {
      entityType: EntityType.EMAIL,
      entityId: insertedEmail.id,
      eventType: EventType.QUEUED,
      entityDisplayName: `Email to ${params.toAddress}`,
      payload: payload,
      actor: params.actor,
    });
  }
}
