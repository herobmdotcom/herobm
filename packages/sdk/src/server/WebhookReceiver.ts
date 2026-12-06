import * as crypto from 'crypto';
import {
  matchesWebhookEventPattern,
  type HeroEventPayloadMap,
} from '@herobm/shared';

export interface HeroEvent<T = unknown> {
  eventId: string;
  eventType: string;
  entityId: string;
  entityType: string;
  entityDisplayName?: string | null;
  timestamp: string;
  payload: T;
}

export type Handler<T = unknown> = (event: HeroEvent<T>) => Promise<void> | void;

export interface WebhookReceiverConfig {
  secret: string;
  previousSecret?: string;
  toleranceSeconds?: number;
  requireTimestamp?: boolean;
}

export class WebhookReceiverError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'WebhookReceiverError';
    this.statusCode = statusCode;
  }
}

export class WebhookReceiver {
  private secret: string;
  private previousSecret?: string;
  private toleranceSeconds: number;
  private requireTimestamp: boolean;
  private handlers: Map<string, Handler[]> = new Map();

  constructor(config: WebhookReceiverConfig) {
    this.secret = config.secret;
    this.previousSecret = config.previousSecret;
    this.toleranceSeconds = config.toleranceSeconds ?? 300;
    this.requireTimestamp = config.requireTimestamp ?? false;
  }

  /**
   * Register a typed handler for a known HeroBM domain event.
   */
  public on<K extends keyof HeroEventPayloadMap>(
    eventType: K,
    handler: Handler<HeroEventPayloadMap[K]>,
  ): void;
  /**
   * Register a handler for any event type or wildcard pattern (`'*'`, `'<entity>.*'`, `'external.*'`).
   */
  public on<T = unknown>(eventType: string, handler: Handler<T>): void;
  public on<T = unknown>(eventType: string, handler: Handler<T>): void {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, []);
    }
    this.handlers.get(eventType)!.push(handler as unknown as Handler<unknown>);
  }

  private matchesPattern(pattern: string, eventType: string): boolean {
    return matchesWebhookEventPattern(pattern, eventType);
  }

  private async dispatchEvent(parsedEvent: HeroEvent): Promise<void> {
    const matchingHandlers: Handler[] = [];
    for (const [pattern, handlers] of this.handlers.entries()) {
      if (this.matchesPattern(pattern, parsedEvent.eventType)) {
        matchingHandlers.push(...handlers);
      }
    }
    await Promise.all(matchingHandlers.map((h) => h(parsedEvent)));
  }

  private verifyHmacHexWithSecret(
    rawPayload: string | Buffer,
    signature: string,
    secret: string,
  ): boolean {
    if (!secret) return false;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawPayload)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');
    if (sigBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(sigBuf, expectedBuf);
  }

  /**
   * Verifies the legacy `x-herobm-signature` hex HMAC-SHA256 header using constant-time comparison.
   * `rawPayload` MUST be the raw unparsed string or Buffer from the HTTP request.
   */
  public verifySignature(rawPayload: string | Buffer, signature: string): boolean {
    if (!signature || typeof signature !== 'string') {
      return false;
    }
    if (this.verifyHmacHexWithSecret(rawPayload, signature, this.secret)) {
      return true;
    }
    if (
      this.previousSecret &&
      this.verifyHmacHexWithSecret(rawPayload, signature, this.previousSecret)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Verifies Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`)
   * with replay window tolerance (`±toleranceSeconds`) and space-delimited `v1,<base64>` multi-secret signatures.
   */
  public verifyStandardWebhookHeaders(input: {
    rawBody: string | Buffer;
    webhookId: string;
    webhookTimestamp: string;
    webhookSignature: string;
    nowSeconds?: number;
  }): void {
    const { rawBody, webhookId, webhookTimestamp, webhookSignature } = input;
    if (!webhookId || !webhookTimestamp || !webhookSignature) {
      throw new WebhookReceiverError(
        401,
        'Missing Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature)',
      );
    }

    const trimmedTs = webhookTimestamp.trim();
    if (!/^\d+$/.test(trimmedTs)) {
      throw new WebhookReceiverError(401, 'Invalid webhook-timestamp header');
    }

    const ts = Number.parseInt(trimmedTs, 10);
    const nowSec = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > this.toleranceSeconds) {
      throw new WebhookReceiverError(
        401,
        'Webhook timestamp outside tolerance window',
      );
    }

    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const signedContent = `${webhookId}.${trimmedTs}.${bodyStr}`;
    const secrets = [this.secret];
    if (this.previousSecret) {
      secrets.push(this.previousSecret);
    }

    const expectedTokens = secrets
      .filter((s) => typeof s === 'string' && s.length > 0)
      .map((secret) => {
        const digest = crypto
          .createHmac('sha256', secret)
          .update(signedContent)
          .digest('base64');
        return `v1,${digest}`;
      });

    const providedTokens = webhookSignature.trim().split(/\s+/);
    let matched = false;
    for (const token of providedTokens) {
      if (!token.startsWith('v1,')) continue;
      const tokenBuf = Buffer.from(token, 'utf8');
      for (const expected of expectedTokens) {
        const expectedBuf = Buffer.from(expected, 'utf8');
        if (
          tokenBuf.length === expectedBuf.length &&
          crypto.timingSafeEqual(tokenBuf, expectedBuf)
        ) {
          matched = true;
          break;
        }
      }
      if (matched) break;
    }

    if (!matched) {
      throw new WebhookReceiverError(401, 'Signature verification failed');
    }
  }

  private getHeader(
    headers: Record<string, string | string[] | undefined> | undefined,
    name: string,
  ): string | undefined {
    if (!headers) return undefined;
    const lowerName = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lowerName) {
        if (Array.isArray(v)) return v[0];
        return v;
      }
    }
    return undefined;
  }

  /**
   * Framework-agnostic handler for raw HTTP payloads and signature/timestamp headers.
   */
  public async handleRaw(input: {
    rawBody: string | Buffer;
    signature?: string | null;
    headers?: Record<string, string | string[] | undefined>;
  }): Promise<HeroEvent> {
    const webhookId = this.getHeader(input.headers, 'webhook-id');
    const webhookTimestamp = this.getHeader(input.headers, 'webhook-timestamp');
    const webhookSignature = this.getHeader(input.headers, 'webhook-signature');
    const legacySig =
      input.signature ?? this.getHeader(input.headers, 'x-herobm-signature');

    const hasAnyStandardHeader = Boolean(
      webhookId || webhookTimestamp || webhookSignature,
    );

    if (hasAnyStandardHeader) {
      if (!webhookId || !webhookTimestamp || !webhookSignature) {
        throw new WebhookReceiverError(
          401,
          'Missing Standard Webhooks headers (webhook-id, webhook-timestamp, webhook-signature)',
        );
      }
      this.verifyStandardWebhookHeaders({
        rawBody: input.rawBody,
        webhookId,
        webhookTimestamp,
        webhookSignature,
      });
    } else if (this.requireTimestamp) {
      throw new WebhookReceiverError(
        401,
        'Missing required Standard Webhooks timestamp/signature headers',
      );
    } else {
      if (!legacySig || typeof legacySig !== 'string') {
        throw new WebhookReceiverError(401, 'Missing or invalid signature header');
      }
      if (!this.verifySignature(input.rawBody, legacySig)) {
        throw new WebhookReceiverError(401, 'Signature verification failed');
      }
    }

    const bodyStr = Buffer.isBuffer(input.rawBody)
      ? input.rawBody.toString('utf8')
      : input.rawBody;

    let parsedEvent: HeroEvent;
    try {
      parsedEvent = JSON.parse(bodyStr) as HeroEvent;
    } catch {
      throw new WebhookReceiverError(400, 'Invalid JSON payload');
    }

    if (!parsedEvent || typeof parsedEvent !== 'object' || !parsedEvent.eventType) {
      throw new WebhookReceiverError(400, 'Missing eventType');
    }

    await this.dispatchEvent(parsedEvent);
    return parsedEvent;
  }

  /**
   * Web Standard Request/Response handler (Next.js App Router, Hono, Fastify, Cloudflare Workers).
   */
  public async handleWebRequest(request: Request): Promise<Response> {
    try {
      const headers: Record<string, string | undefined> = {
        'webhook-id': request.headers.get('webhook-id') ?? undefined,
        'webhook-timestamp':
          request.headers.get('webhook-timestamp') ?? undefined,
        'webhook-signature':
          request.headers.get('webhook-signature') ?? undefined,
        'x-herobm-signature':
          request.headers.get('x-herobm-signature') ?? undefined,
      };
      const rawBody = await request.text();
      await this.handleRaw({
        rawBody,
        signature: headers['x-herobm-signature'],
        headers,
      });
      return new Response(JSON.stringify({ received: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (err: unknown) {
      if (err instanceof WebhookReceiverError) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: err.statusCode,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error('Webhook processing error:', errorMsg);
      return new Response(JSON.stringify({ error: 'Internal Server Error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  /**
   * Express middleware that automatically verifies the signature and dispatches the event.
   *
   * CRITICAL: You must use `express.raw({ type: 'application/json' })` before this middleware
   * so that `req.body` is a raw Buffer representing the exact HTTP payload.
   */
  public expressMiddleware() {
    return async (
      req: {
        headers: Record<string, string | string[] | undefined>;
        body: Buffer | unknown;
      },
      res: { status: (code: number) => { json: (body: unknown) => void } },
    ) => {
      try {
        const hasStandard = Boolean(
          this.getHeader(req.headers, 'webhook-id') ||
            this.getHeader(req.headers, 'webhook-timestamp') ||
            this.getHeader(req.headers, 'webhook-signature'),
        );
        const legacySignature = this.getHeader(
          req.headers,
          'x-herobm-signature',
        );

        if (!hasStandard && (!legacySignature || typeof legacySignature !== 'string')) {
          return res.status(401).json({
            error: this.requireTimestamp
              ? 'Missing required Standard Webhooks timestamp/signature headers'
              : 'Missing or invalid signature header',
          });
        }

        if (!Buffer.isBuffer(req.body)) {
          console.warn(
            '[HeroBM] Webhook error: req.body is not a Buffer. Make sure to use express.raw({ type: "application/json" })',
          );
          return res
            .status(500)
            .json({ error: 'Server misconfiguration. Expected raw buffer body.' });
        }

        await this.handleRaw({
          rawBody: req.body,
          signature: legacySignature,
          headers: req.headers,
        });
        return res.status(200).json({ received: true });
      } catch (err: unknown) {
        if (err instanceof WebhookReceiverError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        const errorMsg = err instanceof Error ? err.message : String(err);
        console.error('Webhook processing error:', errorMsg);
        return res.status(500).json({ error: 'Internal Server Error' });
      }
    };
  }
}
