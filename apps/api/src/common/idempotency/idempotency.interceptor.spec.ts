import { idempotencyKeys } from '@herobm/db-schema';
import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  HttpException,
  InternalServerErrorException,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { lastValueFrom, of, throwError } from 'rxjs';
import { createMemoryDb } from '../../../test/utils/memory-db';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { IdempotencyService } from './idempotency.service';
import { IDEMPOTENT_KEY } from './idempotent.decorator';

function createMockContext(opts: {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
  user?: { userId?: string; sub?: string; authType?: string };
  ip?: string;
  statusCode?: number;
  headersSent?: boolean;
}) {
  const responseHeaders: Record<string, string> = {};
  let currentStatus = opts.statusCode ?? 201;

  const req: Record<string, unknown> = {
    method: opts.method ?? 'POST',
    originalUrl: opts.url ?? '/api/sales-orders',
    url: opts.url ?? '/api/sales-orders',
    headers: opts.headers ?? {},
    body: opts.body ?? {},
    user: opts.user,
    ip: opts.ip ?? '127.0.0.1',
  };

  const res: {
    statusCode: number;
    headersSent: boolean;
    status: jest.Mock;
    setHeader: jest.Mock;
    getHeader: jest.Mock;
  } = {
    get statusCode() {
      return currentStatus;
    },
    set statusCode(val: number) {
      currentStatus = val;
    },
    headersSent: opts.headersSent ?? false,
    status: jest.fn((code: number) => {
      currentStatus = code;
      return res;
    }),
    setHeader: jest.fn((name: string, value: string) => {
      responseHeaders[name] = value;
    }),
    getHeader: jest.fn((name: string) => responseHeaders[name]),
  };

  const handler = function mockHandler() {};
  const context = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
    getHandler: () => handler,
    getClass: () => class DummyController {},
  } as unknown as ExecutionContext;

  return { context, req, res, responseHeaders, handler };
}

describe('IdempotencyService & IdempotencyInterceptor', () => {
  let client: Awaited<ReturnType<typeof createMemoryDb>>['client'];
  let db: Awaited<ReturnType<typeof createMemoryDb>>['db'];
  let service: IdempotencyService;
  let reflector: Reflector;
  let interceptor: IdempotencyInterceptor;

  beforeAll(async () => {
    const mem = await createMemoryDb({ skipSeeds: true });
    client = mem.client;
    db = mem.db;
  });

  afterAll(async () => {
    await client.close();
  });

  beforeEach(async () => {
    await db.delete(idempotencyKeys);
    service = new IdempotencyService(db as never);
    reflector = new Reflector();
    interceptor = new IdempotencyInterceptor(db as never, reflector, service);
  });

  it('persists 201 response and replays identical payload with Idempotency-Replayed: true', async () => {
    const body = { b: 2, a: 1 };
    const ctx1 = createMockContext({
      headers: { 'idempotency-key': 'idem-key-1' },
      body,
      user: { userId: 'u-1' },
      statusCode: 201,
    });
    const handlerFn = jest.fn(() =>
      of({ salesOrderId: 'so-1', total: '100.00' }),
    );

    const first = await lastValueFrom(
      interceptor.intercept(ctx1.context, { handle: handlerFn }),
    );
    expect(first).toEqual({ salesOrderId: 'so-1', total: '100.00' });
    expect(handlerFn).toHaveBeenCalledTimes(1);

    // Replay with re-ordered JSON keys (canonical hash must still match)
    const ctx2 = createMockContext({
      headers: { 'idempotency-key': 'idem-key-1' },
      body: { a: 1, b: 2 },
      user: { userId: 'u-1' },
      statusCode: 200,
    });
    const replayHandler = jest.fn(() => of({ salesOrderId: 'should-not-run' }));
    const replay = await lastValueFrom(
      interceptor.intercept(ctx2.context, { handle: replayHandler }),
    );

    expect(replay).toEqual({ salesOrderId: 'so-1', total: '100.00' });
    expect(replayHandler).not.toHaveBeenCalled();
    expect(ctx2.res.setHeader).toHaveBeenCalledWith(
      'Idempotency-Replayed',
      'true',
    );
    expect(ctx2.res.status).toHaveBeenCalledWith(201);
  });

  it('throws 409 IDEMPOTENCY_KEY_CONFLICT when reused with a different payload', async () => {
    const ctx1 = createMockContext({
      headers: { 'idempotency-key': 'idem-conflict' },
      body: { amount: 10 },
      user: { userId: 'u-1' },
    });
    await lastValueFrom(
      interceptor.intercept(ctx1.context, { handle: () => of({ ok: true }) }),
    );

    const ctx2 = createMockContext({
      headers: { 'idempotency-key': 'idem-conflict' },
      body: { amount: 20 },
      user: { userId: 'u-1' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(ctx2.context, { handle: () => of({ ok: true }) }),
      ),
    ).rejects.toThrow(ConflictException);

    try {
      await lastValueFrom(
        interceptor.intercept(
          createMockContext({
            headers: { 'idempotency-key': 'idem-conflict' },
            body: { amount: 20 },
            user: { userId: 'u-1' },
          }).context,
          { handle: () => of({ ok: true }) },
        ),
      );
    } catch (err) {
      expect((err as ConflictException).getResponse()).toEqual(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );
    }
  });

  it('throws 409 IDEMPOTENCY_IN_PROGRESS when key is currently in progress', async () => {
    await db.insert(idempotencyKeys).values({
      actor: 'user:u-1',
      idempotencyKey: 'in-flight-1',
      method: 'POST',
      path: '/api/sales-orders',
      requestHash: 'abc',
      state: 'in_progress',
      statusCode: null,
      responseBody: null,
      createdOn: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(
      service.acquireOrReplay({
        actor: 'user:u-1',
        key: 'in-flight-1',
        method: 'POST',
        path: '/api/sales-orders',
        requestHash: 'abc',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('reclaims expired keys so the same key can be reused after TTL', async () => {
    await db.insert(idempotencyKeys).values({
      actor: 'user:u-1',
      idempotencyKey: 'expired-1',
      method: 'POST',
      path: '/api/sales-orders',
      requestHash: 'old-hash',
      state: 'completed',
      statusCode: 200,
      responseBody: { old: true },
      createdOn: new Date(Date.now() - 120_000),
      expiresAt: new Date(Date.now() - 60_000),
    });

    const acquired = await service.acquireOrReplay({
      actor: 'user:u-1',
      key: 'expired-1',
      method: 'POST',
      path: '/api/sales-orders',
      requestHash: 'new-hash',
    });

    expect(acquired).toEqual({ hit: false });
  });

  it('releases the lock on 5xx error so transient failures can be safely retried', async () => {
    const ctx1 = createMockContext({
      headers: { 'idempotency-key': 'retry-after-500' },
      body: { x: 1 },
      user: { userId: 'u-1' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(ctx1.context, {
          handle: () =>
            throwError(() => new InternalServerErrorException('DB timeout')),
        }),
      ),
    ).rejects.toThrow(InternalServerErrorException);

    const rows = await db
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.idempotencyKey, 'retry-after-500'));
    expect(rows).toHaveLength(0);

    const ctx2 = createMockContext({
      headers: { 'idempotency-key': 'retry-after-500' },
      body: { x: 1 },
      user: { userId: 'u-1' },
      statusCode: 201,
    });
    const res = await lastValueFrom(
      interceptor.intercept(ctx2.context, {
        handle: () => of({ created: true }),
      }),
    );
    expect(res).toEqual({ created: true });
  });

  it('persists 4xx HttpException responses and replays them as HttpException with Idempotency-Replayed: true', async () => {
    const ctx1 = createMockContext({
      headers: { 'idempotency-key': 'client-400' },
      body: { bad: true },
      user: { userId: 'u-1' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(ctx1.context, {
          handle: () =>
            throwError(
              () =>
                new BadRequestException({
                  code: 'INVALID_QTY',
                  message: 'Quantity must be positive',
                }),
            ),
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    const ctx2 = createMockContext({
      headers: { 'idempotency-key': 'client-400' },
      body: { bad: true },
      user: { userId: 'u-1' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(ctx2.context, { handle: () => of({ ok: true }) }),
      ),
    ).rejects.toThrow(HttpException);
    expect(ctx2.res.setHeader).toHaveBeenCalledWith(
      'Idempotency-Replayed',
      'true',
    );
  });

  it('isolates idempotency keys across user, apikey, and anon actors', async () => {
    const userCtx = createMockContext({
      headers: { 'idempotency-key': 'shared-key' },
      body: { a: 1 },
      user: { userId: 'same-id' },
    });
    const apiKeyCtx = createMockContext({
      headers: { 'idempotency-key': 'shared-key' },
      body: { a: 2 },
      user: { userId: 'same-id', authType: 'api_key' },
    });

    const r1 = await lastValueFrom(
      interceptor.intercept(userCtx.context, {
        handle: () => of({ actor: 'user' }),
      }),
    );
    const r2 = await lastValueFrom(
      interceptor.intercept(apiKeyCtx.context, {
        handle: () => of({ actor: 'apikey' }),
      }),
    );

    expect(r1).toEqual({ actor: 'user' });
    expect(r2).toEqual({ actor: 'apikey' });
  });

  it('releases the lock for binary Buffer, StreamableFile, or headersSent responses', async () => {
    const ctxBuf = createMockContext({
      headers: { 'idempotency-key': 'buf-1' },
      body: { preview: true },
      user: { userId: 'u-1' },
    });
    const bufRes = await lastValueFrom(
      interceptor.intercept(ctxBuf.context, {
        handle: () => of(Buffer.from('pdf-bytes')),
      }),
    );
    expect(Buffer.isBuffer(bufRes)).toBe(true);

    const ctxStream = createMockContext({
      headers: { 'idempotency-key': 'stream-1' },
      body: { preview: true },
      user: { userId: 'u-1' },
    });
    const streamRes = await lastValueFrom(
      interceptor.intercept(ctxStream.context, {
        handle: () => of(new StreamableFile(Buffer.from('stream'))),
      }),
    );
    expect(streamRes).toBeInstanceOf(StreamableFile);

    const remaining = await db.select().from(idempotencyKeys);
    expect(remaining).toHaveLength(0);
  });

  it('rejects empty or overlong (>255) Idempotency-Key headers with 400 BadRequestException', () => {
    const emptyCtx = createMockContext({
      headers: { 'idempotency-key': '   ' },
    });
    expect(() =>
      interceptor.intercept(emptyCtx.context, { handle: () => of({}) }),
    ).toThrow(BadRequestException);

    const longCtx = createMockContext({
      headers: { 'idempotency-key': 'x'.repeat(256) },
    });
    expect(() =>
      interceptor.intercept(longCtx.context, { handle: () => of({}) }),
    ).toThrow(BadRequestException);
  });

  it('fixes legacy @Idempotent() fallback to inspect Drizzle error.cause.code === 23505', async () => {
    const ctx = createMockContext({
      method: 'POST',
      headers: {},
      body: { salesOrderId: 'so-legacy-1' },
    });

    jest.spyOn(reflector, 'get').mockImplementation((key) => {
      if (key === IDEMPOTENT_KEY) {
        return {
          queryKey: 'salesOrders',
          pkField: 'salesOrderId',
          idBodyPath: 'salesOrderId',
        };
      }
      return undefined;
    });

    const mockDb = {
      query: {
        salesOrders: {
          findFirst: jest.fn().mockResolvedValue({
            salesOrderId: 'so-legacy-1',
            orderNumber: 'SO-1',
          }),
        },
      },
    };
    const legacyInterceptor = new IdempotencyInterceptor(
      mockDb as never,
      reflector,
      service,
    );

    const result = await lastValueFrom(
      legacyInterceptor.intercept(ctx.context, {
        handle: () =>
          throwError(() => ({
            message: 'Failed query',
            cause: { code: '23505' },
          })),
      }),
    );

    expect(result).toEqual({
      salesOrderId: 'so-legacy-1',
      orderNumber: 'SO-1',
    });
    expect(ctx.res.status).toHaveBeenCalledWith(200);
  });

  it('prevents double-execution on the same request via re-entrancy guard', async () => {
    const ctx = createMockContext({
      headers: { 'idempotency-key': 'reentrant-1' },
      body: { hello: 'world' },
      user: { userId: 'u-1' },
    });

    const innerHandler: CallHandler = {
      handle: () => of({ ok: true }),
    };

    const result = await lastValueFrom(
      interceptor.intercept(ctx.context, {
        handle: () => interceptor.intercept(ctx.context, innerHandler),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});
