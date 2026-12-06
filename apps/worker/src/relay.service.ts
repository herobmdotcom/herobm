import { Job, Queue } from 'bullmq';
import { outbox, webhookDeliveries, webhooks } from '@herobm/db-schema';
import { eq, isNull, and, or, lt, sql } from 'drizzle-orm';
import * as crypto from 'crypto';
import * as dns from 'dns/promises';
import * as net from 'net';
import { getMatchingWebhookPatternsForEvent } from '@herobm/shared';
import { deriveEncryptionKey, decrypt } from '@herobm/shared/node';
import { relayLogger, processingLogger } from './logger';

export interface DeliverWebhookJobData {
  deliveryId: string;
  webhookId: string;
  outboxId: string | null;
  eventType: string;
  entityId: string;
  entityType: string;
  entityDisplayName?: string | null;
  createdOn: Date | string;
  payload: unknown;
}

/**
 * Computes Standard Webhooks `webhook-signature` header value (`v1,<base64>` space-delimited)
 * over `${deliveryId}.${timestampSec}.${payloadString}` for all active/grace-window secrets.
 */
export function computeStandardWebhookSignatures(
  deliveryId: string,
  timestampSec: number | string,
  payloadString: string,
  secrets: string[],
): string {
  const signedContent = `${deliveryId}.${timestampSec}.${payloadString}`;
  return secrets
    .filter((s) => typeof s === 'string' && s.length > 0)
    .map((secret) => {
      const sig = crypto
        .createHmac('sha256', secret)
        .update(signedContent)
        .digest('base64');
      return `v1,${sig}`;
    })
    .join(' ');
}

/**
 * Computes legacy `x-herobm-signature` hex HMAC-SHA256 digest of the raw JSON payload.
 */
export function computeLegacyWebhookSignature(
  payloadString: string,
  activeSecret: string,
): string {
  return crypto
    .createHmac('sha256', activeSecret)
    .update(payloadString)
    .digest('hex');
}

/**
 * Builds outbound webhook headers conforming to the Standard Webhooks specification
 * plus HeroBM legacy compatibility headers.
 */
export function buildStandardWebhookHeaders(opts: {
  deliveryId: string;
  timestampSec: number;
  payloadString: string;
  activeSecret: string;
  previousSecret?: string | null;
  eventType: string;
}): Record<string, string> {
  const secrets = [opts.activeSecret];
  if (opts.previousSecret) {
    secrets.push(opts.previousSecret);
  }
  return {
    'Content-Type': 'application/json',
    'Accept-Encoding': 'identity',
    'webhook-id': opts.deliveryId,
    'webhook-timestamp': String(opts.timestampSec),
    'webhook-signature': computeStandardWebhookSignatures(
      opts.deliveryId,
      opts.timestampSec,
      opts.payloadString,
      secrets,
    ),
    'x-herobm-signature': computeLegacyWebhookSignature(
      opts.payloadString,
      opts.activeSecret,
    ),
    'x-herobm-event-type': opts.eventType,
    'User-Agent': 'HeroBM-Webhook/1.2.5',
  };
}

/**
 * ADV-255: Reject SSRF targets (loopback, RFC1918, link-local/cloud metadata, IPv6 ULA/loopback,
 * and internal single-label Docker hostnames) before issuing outbound webhook requests.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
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

export async function assertSafeWebhookUrl(rawUrl: string): Promise<void> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Disallowed webhook protocol: ${parsed.protocol}`);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    process.env.NODE_ENV === 'test' &&
    (hostname === '127.0.0.1' ||
      hostname === 'localhost' ||
      hostname === 'webhook-catcher')
  ) {
    return;
  }
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    (!hostname.includes('.') && !net.isIP(hostname))
  ) {
    throw new Error(`Disallowed internal webhook hostname: ${hostname}`);
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Disallowed private webhook IP: ${hostname}`);
    }
    return;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Unable to resolve webhook host: ${hostname}`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Webhook host ${hostname} resolved to private IP`);
    }
  }
}

/**
 * Decrypts a webhook secret key if stored in encrypted format (iv:authTag:cipher),
 * falling back to the raw secret for backwards compatibility.
 */
export function resolveWebhookSecretKey(storedSecret: string): string {
  if (!storedSecret) return '';
  if (storedSecret.includes(':')) {
    const rawKey = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET;
    if (!rawKey) {
      throw new Error(
        'ENCRYPTION_KEY is not configured; cannot decrypt webhook secret',
      );
    }
    const encryptionKey = deriveEncryptionKey(rawKey);
    return decrypt(storedSecret, encryptionKey);
  }
  return storedSecret;
}

/**
 * Polls the outbox table for unprocessed events and enqueues them for external sync.
 */
export async function pollOutbox(db: any, syncQueue: Queue) {
  try {
    const now = new Date();
    const pendingEvents = await db
      .select({
        id: outbox.outboxId,
        entityId: outbox.entityId,
        entityType: outbox.entityType,
        createdOn: outbox.createdOn,
        entityDisplayName: outbox.entityDisplayName,
        payload: outbox.payload,
        type: outbox.eventType,
      })
      .from(outbox)
      .where(
        and(
          isNull(outbox.processedAt),
          isNull(outbox.lastError),
          or(isNull(outbox.lockedUntil), lt(outbox.lockedUntil, now)),
        ),
      )
      .limit(500);

    for (const event of pendingEvents) {
      // Add to BullMQ with ID dedup and exponential backoff
      await syncQueue.add(
        'process-event',
        {
          eventId: event.id,
          type: event.type,
          entityId: event.entityId,
          entityType: event.entityType,
          entityDisplayName: event.entityDisplayName,
          createdOn: event.createdOn,
          payload: event.payload,
        },
        {
          jobId: event.id,
          removeOnComplete: true,
          attempts: 5,
          backoff: {
            type: 'exponential',
            delay: 1000,
          },
        },
      );

      const lockTime = new Date(now.getTime() + 5 * 60000); // +5 minutes
      await db
        .update(outbox)
        .set({ lockedUntil: lockTime })
        .where(eq(outbox.outboxId, event.id));
    }
  } catch (err) {
    relayLogger.error({ err }, 'Error polling outbox');
  }
}

/**
 * Polls `webhook_deliveries` for API-initiated replay rows (`status = 'pending'`, `attemptCount = 0`)
 * and enqueues per-subscriber BullMQ delivery jobs deduplicated by `jobId: deliveryId`.
 */
export async function pollPendingDeliveries(db: any, deliveryQueue: Queue) {
  try {
    const pendingDeliveries = await db
      .select({
        deliveryId: webhookDeliveries.deliveryId,
        webhookId: webhookDeliveries.webhookId,
        outboxId: webhookDeliveries.outboxId,
        eventType: webhookDeliveries.eventType,
        createdOn: webhookDeliveries.createdOn,
        entityId: outbox.entityId,
        entityType: outbox.entityType,
        entityDisplayName: outbox.entityDisplayName,
        outboxCreatedOn: outbox.createdOn,
        outboxProcessedAt: outbox.processedAt,
        payload: outbox.payload,
      })
      .from(webhookDeliveries)
      .leftJoin(outbox, eq(webhookDeliveries.outboxId, outbox.outboxId))
      .where(
        and(
          eq(webhookDeliveries.status, 'pending'),
          eq(webhookDeliveries.attemptCount, 0),
        ),
      )
      .limit(200);

    for (const row of pendingDeliveries) {
      // Skip initial outbox rows whose Stage 1 processEvent has not completed yet
      if (row.outboxId && !row.outboxProcessedAt) {
        continue;
      }

      const jobData: DeliverWebhookJobData = row.outboxId
        ? {
            deliveryId: row.deliveryId,
            webhookId: row.webhookId,
            outboxId: row.outboxId,
            eventType: row.eventType,
            entityId: row.entityId ?? row.webhookId,
            entityType: row.entityType ?? 'webhook',
            entityDisplayName: row.entityDisplayName ?? null,
            createdOn: row.outboxCreatedOn ?? row.createdOn ?? new Date(),
            payload: row.payload ?? {},
          }
        : {
            deliveryId: row.deliveryId,
            webhookId: row.webhookId,
            outboxId: null,
            eventType: row.eventType || 'webhook.test',
            entityId: row.webhookId,
            entityType: 'webhook',
            entityDisplayName: 'Webhook Replay',
            createdOn: row.createdOn ?? new Date(),
            payload: {
              webhookId: row.webhookId,
              replayedDeliveryId: row.deliveryId,
            },
          };

      await deliveryQueue.add('deliver-webhook', jobData, {
        jobId: row.deliveryId,
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: true,
      });
    }
  } catch (err) {
    relayLogger.error({ err }, 'Error polling pending webhook deliveries');
  }
}

/**
 * Stage 1: Resolves matching active webhooks for an outbox event, creates per-subscriber
 * `webhook_deliveries` rows, and enqueues isolated `deliver-webhook` BullMQ jobs.
 * Falls back to inline execution when `deliveryQueue` is omitted (e.g. legacy direct callers).
 */
export async function processEvent(
  job: Job,
  db: any,
  deliveryQueue?: Queue,
) {
  const {
    eventId,
    type,
    entityId,
    entityType,
    entityDisplayName,
    createdOn,
    payload,
  } = job.data;
  processingLogger.info(
    { eventId, eventType: type, entityId },
    'Processing event',
  );

  try {
    let processedAny = false;

    const patterns = getMatchingWebhookPatternsForEvent(type);
    const activeWebhooks = await db
      .select()
      .from(webhooks)
      .where(
        and(
          eq(webhooks.isActive, true),
          or(
            ...patterns.map(
              (pattern) =>
                sql`${webhooks.eventTypes} @> ${JSON.stringify([pattern])}::text::jsonb`,
            ),
          ),
        ),
      );

    if (activeWebhooks.length > 0) {
      processedAny = true;
      const errors: string[] = [];

      for (const wh of activeWebhooks) {
        const deliveryId = crypto.randomUUID();
        await db.insert(webhookDeliveries).values({
          deliveryId,
          outboxId: eventId,
          webhookId: wh.webhookId,
          eventType: type,
          status: 'pending',
          attemptCount: 0,
          createdOn: new Date(),
        });

        const deliveryJobData: DeliverWebhookJobData = {
          deliveryId,
          webhookId: wh.webhookId,
          outboxId: eventId,
          eventType: type,
          entityId,
          entityType,
          entityDisplayName,
          createdOn,
          payload,
        };

        if (deliveryQueue) {
          await deliveryQueue.add('deliver-webhook', deliveryJobData, {
            jobId: deliveryId,
            attempts: 5,
            backoff: {
              type: 'exponential',
              delay: 1000,
            },
            removeOnComplete: true,
          });
        } else {
          try {
            await deliverWebhook(
              {
                data: deliveryJobData,
                attemptsMade: 0,
                opts: { attempts: 1 },
              } as unknown as Job<DeliverWebhookJobData>,
              db,
            );
          } catch (whErr: any) {
            errors.push(whErr?.message || `Webhook ${wh.webhookId} failed`);
          }
        }
      }

      if (errors.length > 0) {
        throw new Error(`Webhook dispatch failed: ${errors.join('; ')}`);
      }
    }

    if (!processedAny) {
      processingLogger.debug(
        { eventId, eventType: type },
        'Unrecognized event type or no webhooks — skipping',
      );
    }

    // Terminal Success for outbox fan-out stage
    await db
      .update(outbox)
      .set({ processedAt: new Date(), lockedUntil: null, lastError: null })
      .where(eq(outbox.outboxId, eventId));
  } catch (err: any) {
    await db
      .update(outbox)
      .set({
        lastError: err.message || 'Unknown processing error',
        lockedUntil: null,
      })
      .where(eq(outbox.outboxId, eventId));

    throw err;
  }
}

/**
 * Stage 2: Delivers a single webhook notification for one subscriber (`webhookId`),
 * signing with Standard Webhooks headers (including active + grace-period previous secret)
 * and recording status, HTTP code, latency, and response snippet in `webhook_deliveries`.
 */
export async function deliverWebhook(
  job: Job<DeliverWebhookJobData>,
  db: any,
): Promise<void> {
  const {
    deliveryId,
    webhookId,
    outboxId,
    eventType,
    entityId,
    entityType,
    entityDisplayName,
    createdOn,
    payload,
  } = job.data;

  const webhookRows = await db
    .select()
    .from(webhooks)
    .where(eq(webhooks.webhookId, webhookId))
    .limit(1);
  const wh = webhookRows?.[0];

  if (!wh || !wh.isActive) {
    processingLogger.warn(
      { deliveryId, webhookId },
      'Webhook missing or inactive — skipping delivery',
    );
    await db
      .update(webhookDeliveries)
      .set({
        status: 'failed',
        lastError: 'Webhook missing or inactive',
      })
      .where(eq(webhookDeliveries.deliveryId, deliveryId));
    return;
  }

  const attemptCount = (job.attemptsMade ?? 0) + 1;
  const maxAttempts = job.opts?.attempts ?? 5;
  const isFinalAttempt = attemptCount >= maxAttempts;

  let startedAt = 0;
  let recordedFailure = false;

  try {
    await assertSafeWebhookUrl(wh.targetUrl);
    const activeSecret = resolveWebhookSecretKey(wh.secretKey);
    const now = new Date();
    const hasActivePreviousSecret =
      Boolean(wh.previousSecretKey) &&
      Boolean(wh.previousSecretExpiresAt) &&
      new Date(wh.previousSecretExpiresAt).getTime() > now.getTime();
    const previousSecret = hasActivePreviousSecret
      ? resolveWebhookSecretKey(wh.previousSecretKey)
      : null;

    const payloadString = JSON.stringify({
      eventId: outboxId ?? deliveryId,
      eventType,
      entityId,
      entityType,
      entityDisplayName,
      timestamp: createdOn,
      payload,
    });

    const timestampSec = Math.floor(now.getTime() / 1000);
    const headers = buildStandardWebhookHeaders({
      deliveryId,
      timestampSec,
      payloadString,
      activeSecret,
      previousSecret,
      eventType,
    });

    startedAt = Date.now();
    const res = await fetch(wh.targetUrl, {
      method: 'POST',
      headers,
      body: payloadString,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);
    let responseSnippet: string | null = null;
    try {
      if (typeof res.text === 'function') {
        const text = await res.text();
        responseSnippet = text ? text.slice(0, 1000) : null;
      }
    } catch {
      responseSnippet = null;
    }

    if (res.ok) {
      await db
        .update(webhookDeliveries)
        .set({
          status: 'succeeded',
          attemptCount,
          httpStatus: res.status,
          latencyMs,
          responseSnippet,
          deliveredAt: new Date(),
          lastError: null,
        })
        .where(eq(webhookDeliveries.deliveryId, deliveryId));
      return;
    }

    const errMsg = `Webhook ${wh.webhookId} returned status ${res.status}`;
    processingLogger.warn(
      { deliveryId, webhookId: wh.webhookId, status: res.status, attemptCount },
      'Webhook returned non-2xx status',
    );
    await db
      .update(webhookDeliveries)
      .set({
        status: isFinalAttempt ? 'dead_letter' : 'failed',
        attemptCount,
        httpStatus: res.status,
        latencyMs,
        responseSnippet,
        lastError: errMsg,
      })
      .where(eq(webhookDeliveries.deliveryId, deliveryId));
    recordedFailure = true;
    throw new Error(`Webhook dispatch failed: ${errMsg}`);
  } catch (whErr: any) {
    if (recordedFailure) {
      throw whErr;
    }
    const latencyMs = startedAt > 0 ? Math.max(0, Date.now() - startedAt) : null;
    const message = whErr?.message || 'Unknown webhook delivery error';
    const fullError = `Webhook ${wh.webhookId} error: ${message}`;
    processingLogger.error(
      { deliveryId, webhookId: wh.webhookId, err: message, attemptCount },
      'Failed to dispatch webhook',
    );
    await db
      .update(webhookDeliveries)
      .set({
        status: isFinalAttempt ? 'dead_letter' : 'failed',
        attemptCount,
        latencyMs,
        lastError: fullError,
      })
      .where(eq(webhookDeliveries.deliveryId, deliveryId));
    throw new Error(`Webhook dispatch failed: ${fullError}`);
  }
}
