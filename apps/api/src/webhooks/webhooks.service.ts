import { webhookDeliveries, webhooks } from '@herobm/db-schema';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac, randomBytes, randomUUID } from 'crypto';
import * as dns from 'dns/promises';
import * as net from 'net';
import { and, asc, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import { AuditMode, calculateAuditTrail } from '../common/audit';
import { emitEvent } from '../common/emit-event';
import { EncryptionService } from '../common/encryption.service';
import {
  EntityType,
  EventType,
  OUTBOX_EVENT_TYPES,
  WEBHOOK_CANONICAL_TO_LEGACY,
  isValidWebhookEventPattern,
} from '../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import {
  CreateWebhookDto,
  ReplayWebhookDeliveryDto,
  RotateWebhookSecretDto,
  TestWebhookDto,
  UpdateWebhookDto,
  WebhookDeliveriesQueryDto,
} from './dto';

@Injectable()
export class WebhooksService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly encryptionService: EncryptionService,
  ) {}

  private decryptSecret(secret: string | null): string | null {
    if (!secret) return null;
    if (secret.includes(':')) {
      return this.encryptionService.decrypt(secret);
    }
    return secret;
  }

  private formatWebhookResponse(w: typeof webhooks.$inferSelect) {
    const decrypted = this.decryptSecret(w.secretKey);
    return {
      webhookId: w.webhookId,
      targetUrl: w.targetUrl,
      eventTypes: (w.eventTypes as string[]) ?? [],
      secretKey: decrypted ? `${decrypted.substring(0, 10)}...` : null,
      isActive: w.isActive,
      description: w.description ?? null,
      previousSecretExpiresAt: w.previousSecretExpiresAt ?? null,
      createdOn: w.createdOn ?? null,
    };
  }

  async list() {
    const records = await this.db.select().from(webhooks);
    return records.map((w) => this.formatWebhookResponse(w));
  }

  async findOne(id: string) {
    const rows = await this.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.webhookId, id))
      .limit(1);
    const webhook = rows[0];
    if (!webhook) {
      throw new NotFoundException('Webhook not found');
    }
    return this.formatWebhookResponse(webhook);
  }

  async listEvents() {
    return Array.from(
      new Set([
        ...OUTBOX_EVENT_TYPES,
        ...Object.keys(WEBHOOK_CANONICAL_TO_LEGACY),
      ]),
    ).sort();
  }

  private isPrivateOrReservedIp(ip: string): boolean {
    const normalized = ip.replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
    if (net.isIPv4(normalized)) {
      const [a, b] = normalized.split('.').map(Number);
      return (
        a === 10 ||
        a === 127 ||
        a === 0 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      );
    }
    if (net.isIPv6(normalized)) {
      const lower = normalized.toLowerCase();
      return (
        lower === '::1' ||
        lower === '::' ||
        lower.startsWith('fc') ||
        lower.startsWith('fd') ||
        lower.startsWith('fe80')
      );
    }
    return true;
  }

  /**
   * ADV-255: Reject SSRF webhook targets (loopback, RFC1918, cloud metadata, internal Docker hostnames).
   */
  private assertSafeTargetUrl(rawUrl: string): {
    hostname: string;
    allowLoopbackInTest: boolean;
  } {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new BadRequestException('Invalid webhook URL');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException('Webhook URL must use http or https');
    }
    const hostname = parsed.hostname.toLowerCase();
    const allowLoopbackInTest =
      process.env.NODE_ENV === 'test' &&
      (hostname === '127.0.0.1' ||
        hostname === 'localhost' ||
        hostname === 'webhook-catcher');
    if (allowLoopbackInTest) {
      return { hostname, allowLoopbackInTest };
    }
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      (!hostname.includes('.') && !net.isIP(hostname))
    ) {
      throw new BadRequestException(
        'Webhook URL cannot target internal or loopback hostnames',
      );
    }
    const normalized = hostname
      .replace(/^\[|\]$/g, '')
      .replace(/^::ffff:/i, '');
    if (net.isIP(normalized) && this.isPrivateOrReservedIp(normalized)) {
      throw new BadRequestException(
        'Webhook URL cannot target private or reserved IP ranges',
      );
    }
    return { hostname, allowLoopbackInTest };
  }

  private async assertSafeTargetUrlWithDns(rawUrl: string): Promise<void> {
    const { hostname, allowLoopbackInTest } = this.assertSafeTargetUrl(rawUrl);
    if (allowLoopbackInTest) return;
    const normalized = hostname
      .replace(/^\[|\]$/g, '')
      .replace(/^::ffff:/i, '');
    if (net.isIP(normalized)) {
      return;
    }
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new BadRequestException(
        `Unable to resolve webhook host: ${hostname}`,
      );
    }
    if (!records || records.length === 0) {
      throw new BadRequestException(
        `Unable to resolve webhook host: ${hostname}`,
      );
    }
    for (const rec of records) {
      if (this.isPrivateOrReservedIp(rec.address)) {
        throw new BadRequestException(
          'Webhook URL resolved to private or reserved IP address',
        );
      }
    }
  }

  private assertValidEventTypes(eventTypes: string[]): void {
    if (!Array.isArray(eventTypes) || eventTypes.length === 0) {
      throw new BadRequestException(
        'eventTypes must be a non-empty array of event patterns. Call GET /api/webhooks/events for supported event types.',
      );
    }
    const invalid = eventTypes.filter(
      (evt) => !isValidWebhookEventPattern(evt),
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Invalid webhook event pattern(s): ${invalid.join(', ')}. Call GET /api/webhooks/events for supported event types, or use '*', '<entity>.*', or 'external.*'.`,
      );
    }
  }

  async create(body: CreateWebhookDto, actorUsername: string) {
    const { targetUrl, eventTypes, description } = body;
    this.assertSafeTargetUrl(targetUrl);
    this.assertValidEventTypes(eventTypes);
    const rawSecretKey = `whsec_${randomBytes(32).toString('hex')}`;
    const encryptedSecretKey = this.encryptionService.encrypt(rawSecretKey);

    const [created] = await this.db.transaction(async (tx) => {
      const [newWebhook] = await tx
        .insert(webhooks)
        .values({
          targetUrl,
          eventTypes,
          secretKey: encryptedSecretKey,
          previousSecretKey: null,
          previousSecretExpiresAt: null,
          description: description ?? null,
          isActive: true,
        })
        .returning();

      await emitEvent(tx, {
        entityType: EntityType.WEBHOOK,
        entityId: newWebhook.webhookId,
        eventType: EventType.CREATED,
        entityDisplayName: newWebhook.targetUrl,
        payload: { targetUrl: newWebhook.targetUrl },
        actor: actorUsername,
      });

      return [newWebhook];
    });

    return {
      ...this.formatWebhookResponse(created),
      secretKey: rawSecretKey,
    };
  }

  async update(id: string, body: UpdateWebhookDto, actorUsername: string) {
    if (body.targetUrl) {
      this.assertSafeTargetUrl(body.targetUrl);
    }
    if (body.eventTypes !== undefined) {
      this.assertValidEventTypes(body.eventTypes);
    }
    const [updated] = await this.db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(webhooks)
        .where(eq(webhooks.webhookId, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return [];

      const audit = calculateAuditTrail(body, existing, AuditMode.DIFF);

      if (audit.hasChanges) {
        const [updatedWebhook] = await tx
          .update(webhooks)
          .set({ ...audit.changes })
          .where(eq(webhooks.webhookId, id))
          .returning();

        if (updatedWebhook) {
          await emitEvent(tx, {
            entityType: EntityType.WEBHOOK,
            entityId: updatedWebhook.webhookId,
            eventType: EventType.UPDATED,
            entityDisplayName: updatedWebhook.targetUrl,
            payload: {
              changes: audit.changes,
              previous: audit.previousValues,
            },
            actor: actorUsername,
          });
        }

        return [updatedWebhook];
      }
      return [existing];
    });

    if (!updated) throw new NotFoundException('Webhook not found');
    return this.formatWebhookResponse(updated);
  }

  async rotateSecret(
    id: string,
    body: RotateWebhookSecretDto,
    actorUsername: string,
  ) {
    const rawNewSecret = `whsec_${randomBytes(32).toString('hex')}`;
    const encryptedNewSecret = this.encryptionService.encrypt(rawNewSecret);
    const graceHours = body?.graceHours ?? 24;
    const previousSecretExpiresAt =
      graceHours > 0 ? new Date(Date.now() + graceHours * 3600_000) : null;

    const [updated] = await this.db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(webhooks)
        .where(eq(webhooks.webhookId, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return [];

      const [rotated] = await tx
        .update(webhooks)
        .set({
          secretKey: encryptedNewSecret,
          previousSecretKey: graceHours > 0 ? existing.secretKey : null,
          previousSecretExpiresAt,
        })
        .where(eq(webhooks.webhookId, id))
        .returning();

      await emitEvent(tx, {
        entityType: EntityType.WEBHOOK,
        entityId: id,
        eventType: EventType.UPDATED,
        entityDisplayName: existing.targetUrl,
        payload: {
          action: 'secret_rotated',
          graceHours,
          previousSecretExpiresAt,
        },
        actor: actorUsername,
      });

      return [rotated];
    });

    if (!updated) throw new NotFoundException('Webhook not found');
    return {
      webhookId: updated.webhookId,
      secretKey: rawNewSecret,
      previousSecretExpiresAt: updated.previousSecretExpiresAt ?? null,
    };
  }

  async testWebhook(id: string, body: TestWebhookDto, actorUsername: string) {
    const rows = await this.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.webhookId, id))
      .limit(1);
    const wh = rows[0];
    if (!wh) {
      throw new NotFoundException('Webhook not found');
    }

    await this.assertSafeTargetUrlWithDns(wh.targetUrl);

    const activeSecret = this.decryptSecret(wh.secretKey) ?? '';
    const now = new Date();
    const hasValidPreviousSecret =
      Boolean(wh.previousSecretKey) &&
      Boolean(wh.previousSecretExpiresAt) &&
      new Date(wh.previousSecretExpiresAt!).getTime() > now.getTime();
    const previousSecret = hasValidPreviousSecret
      ? this.decryptSecret(wh.previousSecretKey)
      : null;

    const deliveryId = randomUUID();
    const eventType = body?.eventType?.trim() || 'webhook.test';
    const timestampSec = Math.floor(now.getTime() / 1000);
    const payloadString = JSON.stringify({
      eventId: deliveryId,
      eventType,
      entityId: wh.webhookId,
      entityType: 'webhook',
      entityDisplayName: wh.description || wh.targetUrl,
      timestamp: now.toISOString(),
      payload: body?.payload ?? {
        webhookId: wh.webhookId,
        message: 'HeroBM webhook test event',
        triggeredBy: actorUsername,
      },
    });

    const signedContent = `${deliveryId}.${timestampSec}.${payloadString}`;
    const standardSigs = [activeSecret, previousSecret]
      .filter((s): s is string => typeof s === 'string' && s.length > 0)
      .map(
        (secret) =>
          `v1,${createHmac('sha256', secret).update(signedContent).digest('base64')}`,
      )
      .join(' ');
    const legacySig = createHmac('sha256', activeSecret)
      .update(payloadString)
      .digest('hex');

    let status: 'succeeded' | 'failed' = 'failed';
    let httpStatus: number | null = null;
    let latencyMs: number | null = null;
    let responseSnippet: string | null = null;
    let error: string | null = null;
    let deliveredAt: Date | null = null;

    const startedAt = Date.now();
    try {
      const res = await fetch(wh.targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Encoding': 'identity',
          'webhook-id': deliveryId,
          'webhook-timestamp': String(timestampSec),
          'webhook-signature': standardSigs,
          'x-herobm-signature': legacySig,
          'x-herobm-event-type': eventType,
          'User-Agent': 'HeroBM-Webhook/1.2.5',
        },
        body: payloadString,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      latencyMs = Math.max(0, Date.now() - startedAt);
      httpStatus = res.status;
      if (typeof res.text === 'function') {
        const text = await res.text();
        responseSnippet = text ? text.slice(0, 1000) : null;
      }
      if (res.ok) {
        status = 'succeeded';
        deliveredAt = new Date();
      } else {
        error = `Webhook returned status ${res.status}`;
      }
    } catch (err: unknown) {
      latencyMs = Math.max(0, Date.now() - startedAt);
      error =
        err instanceof Error ? err.message : 'Webhook test request failed';
    }

    await this.db.transaction(async (tx) => {
      await tx.insert(webhookDeliveries).values({
        deliveryId,
        outboxId: null,
        webhookId: wh.webhookId,
        eventType,
        status,
        attemptCount: 1,
        httpStatus,
        latencyMs,
        responseSnippet,
        lastError: error,
        deliveredAt,
        createdOn: now,
      });

      await emitEvent(tx, {
        entityType: EntityType.WEBHOOK,
        entityId: wh.webhookId,
        eventType: EventType.UPDATED,
        entityDisplayName: wh.targetUrl,
        payload: {
          action: 'webhook_tested',
          deliveryId,
          status,
          httpStatus,
        },
        actor: actorUsername,
      });
    });

    return {
      deliveryId,
      status,
      httpStatus,
      latencyMs,
      responseSnippet,
      error,
    };
  }

  async listDeliveries(webhookId: string, query: WebhookDeliveriesQueryDto) {
    const existingRows = await this.db
      .select({ webhookId: webhooks.webhookId })
      .from(webhooks)
      .where(eq(webhooks.webhookId, webhookId))
      .limit(1);
    if (!existingRows[0]) {
      throw new NotFoundException('Webhook not found');
    }

    const { limit, cursor, direction } = parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      createdOn: assertValidIsoTimestamp,
      deliveryId: assertValidUuid,
    });

    const baseConditions = [eq(webhookDeliveries.webhookId, webhookId)];
    if (query?.status) {
      baseConditions.push(eq(webhookDeliveries.status, query.status));
    }

    const qb = this.db
      .select({
        deliveryId: webhookDeliveries.deliveryId,
        outboxId: webhookDeliveries.outboxId,
        webhookId: webhookDeliveries.webhookId,
        eventType: webhookDeliveries.eventType,
        status: webhookDeliveries.status,
        attemptCount: webhookDeliveries.attemptCount,
        httpStatus: webhookDeliveries.httpStatus,
        latencyMs: webhookDeliveries.latencyMs,
        responseSnippet: webhookDeliveries.responseSnippet,
        lastError: webhookDeliveries.lastError,
        deliveredAt: webhookDeliveries.deliveredAt,
        createdOn: webhookDeliveries.createdOn,
        createdOnCursor: sql<string>`to_char(${webhookDeliveries.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(webhookDeliveries)
      .$dynamic();

    const { data, nextCursor, prevCursor } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const cursorTimestamp = sql`${c.createdOn}::timestamptz`;
        if (dir === 'next') {
          return q.where(
            and(
              ...baseConditions,
              or(
                sql`${webhookDeliveries.createdOn} < ${cursorTimestamp}`,
                and(
                  sql`${webhookDeliveries.createdOn} = ${cursorTimestamp}`,
                  lt(webhookDeliveries.deliveryId, c.deliveryId),
                ),
              ),
            ),
          );
        }
        return q.where(
          and(
            ...baseConditions,
            or(
              sql`${webhookDeliveries.createdOn} > ${cursorTimestamp}`,
              and(
                sql`${webhookDeliveries.createdOn} = ${cursorTimestamp}`,
                gt(webhookDeliveries.deliveryId, c.deliveryId),
              ),
            ),
          ),
        );
      },
      applyOrderBy: (q, dir) => {
        const qWithWhere = cursor ? q : q.where(and(...baseConditions));
        return dir === 'next'
          ? qWithWhere.orderBy(
              desc(webhookDeliveries.createdOn),
              desc(webhookDeliveries.deliveryId),
            )
          : qWithWhere.orderBy(
              asc(webhookDeliveries.createdOn),
              asc(webhookDeliveries.deliveryId),
            );
      },
      encodeRow: (row) => ({
        createdOn:
          typeof row.createdOnCursor === 'string' &&
          row.createdOnCursor.length > 0
            ? row.createdOnCursor
            : row.createdOn instanceof Date
              ? row.createdOn.toISOString()
              : String(row.createdOn),
        deliveryId: row.deliveryId,
      }),
    });

    const sanitizedData = data.map((row) => {
      const rest = { ...row };
      delete (rest as { createdOnCursor?: string }).createdOnCursor;
      return rest as Omit<typeof row, 'createdOnCursor'>;
    });

    return { data: sanitizedData, limit, nextCursor, prevCursor };
  }

  async replayDelivery(
    webhookId: string,
    deliveryId: string,
    body: ReplayWebhookDeliveryDto,
    actorUsername: string,
  ) {
    const whRows = await this.db
      .select()
      .from(webhooks)
      .where(eq(webhooks.webhookId, webhookId))
      .limit(1);
    const wh = whRows[0];
    if (!wh) {
      throw new NotFoundException('Webhook not found');
    }

    const deliveryRows = await this.db
      .select()
      .from(webhookDeliveries)
      .where(
        and(
          eq(webhookDeliveries.deliveryId, deliveryId),
          eq(webhookDeliveries.webhookId, webhookId),
        ),
      )
      .limit(1);
    const original = deliveryRows[0];
    if (!original) {
      throw new NotFoundException('Webhook delivery not found');
    }

    this.assertSafeTargetUrl(wh.targetUrl);
    const newDeliveryId = randomUUID();

    await this.db.transaction(async (tx) => {
      await tx.insert(webhookDeliveries).values({
        deliveryId: newDeliveryId,
        outboxId: original.outboxId,
        webhookId,
        eventType: original.eventType,
        status: 'pending',
        attemptCount: 0,
        createdOn: new Date(),
      });

      await tx.execute(
        sql`SELECT pg_notify('herobm_outbox_events', ${newDeliveryId})`,
      );

      await emitEvent(tx, {
        entityType: EntityType.WEBHOOK,
        entityId: webhookId,
        eventType: EventType.UPDATED,
        entityDisplayName: wh.targetUrl,
        payload: {
          action: 'delivery_replayed',
          originalDeliveryId: deliveryId,
          replayDeliveryId: newDeliveryId,
          reason: body?.reason,
        },
        actor: actorUsername,
      });
    });

    return {
      deliveryId: newDeliveryId,
      status: 'pending' as const,
    };
  }

  async remove(id: string, actorUsername: string) {
    const [deleted] = await this.db.transaction(async (tx) => {
      const [deletedWebhook] = await tx
        .delete(webhooks)
        .where(eq(webhooks.webhookId, id))
        .returning();

      if (deletedWebhook) {
        await emitEvent(tx, {
          entityType: EntityType.WEBHOOK,
          entityId: deletedWebhook.webhookId,
          eventType: EventType.DELETED,
          entityDisplayName: deletedWebhook.targetUrl,
          payload: {},
          actor: actorUsername,
        });
      }

      return [deletedWebhook];
    });

    if (!deleted) throw new NotFoundException('Webhook not found');
    return { success: true };
  }
}
