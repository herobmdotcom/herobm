import {
  CallHandler,
  ExecutionContext,
  PreconditionFailedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import {
  computeWeakEtag,
  ETAG_ENTITY_KEY,
  EtagInterceptor,
} from './etag.interceptor';

function createEtagContext(opts: {
  method: string;
  id?: string;
  headers?: Record<string, string>;
}) {
  const responseHeaders: Record<string, string> = {};
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({
        method: opts.method,
        params: opts.id ? { id: opts.id } : {},
        headers: opts.headers ?? {},
      }),
      getResponse: () => ({
        headersSent: false,
        setHeader: jest.fn((k: string, v: string) => {
          responseHeaders[k] = v;
        }),
      }),
    }),
    getHandler: () => function handler() {},
    getClass: () => class Dummy {},
  } as unknown as ExecutionContext;

  return { context, responseHeaders };
}

describe('EtagInterceptor', () => {
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key) =>
        key === ETAG_ENTITY_KEY ? 'sales_order' : undefined,
      );
  });

  it('emits weak ETag header on GET /:id', async () => {
    const modifiedOn = new Date('2026-11-29T12:00:00.000Z');
    const id = '11111111-1111-4111-8111-111111111111';
    const interceptor = new EtagInterceptor(reflector);
    const { context, responseHeaders } = createEtagContext({
      method: 'GET',
      id,
    });

    const result = await lastValueFrom(
      interceptor.intercept(context, {
        handle: () => of({ salesOrderId: id, modifiedOn }),
      } as CallHandler),
    );

    expect(result).toEqual({ salesOrderId: id, modifiedOn });
    expect(responseHeaders['ETag']).toBe(computeWeakEtag(modifiedOn, id));
    expect(responseHeaders['ETag']).toMatch(/^W\/"[0-9a-f]{16}"$/);
  });

  it('passes through PATCH /:id when If-Match header is omitted', async () => {
    const interceptor = new EtagInterceptor(reflector);
    const { context } = createEtagContext({
      method: 'PATCH',
      id: '11111111-1111-4111-8111-111111111111',
    });

    const result = await lastValueFrom(
      interceptor.intercept(context, {
        handle: () => of({ updated: true }),
      } as CallHandler),
    );
    expect(result).toEqual({ updated: true });
  });

  it('allows PATCH /:id when If-Match matches current ETag and sets updated ETag', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const oldTs = new Date('2026-11-29T12:00:00.000Z');
    const newTs = new Date('2026-11-29T12:05:00.000Z');
    const mockDb = {
      select: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockResolvedValue([{ id, modifiedOn: oldTs }]),
          }),
        }),
      }),
    };

    const interceptor = new EtagInterceptor(reflector, mockDb as never);
    const { context, responseHeaders } = createEtagContext({
      method: 'PATCH',
      id,
      headers: { 'if-match': computeWeakEtag(oldTs, id) },
    });

    const result = await lastValueFrom(
      interceptor.intercept(context, {
        handle: () => of({ salesOrderId: id, modifiedOn: newTs }),
      } as CallHandler),
    );

    expect(result).toEqual({ salesOrderId: id, modifiedOn: newTs });
    expect(responseHeaders['ETag']).toBe(computeWeakEtag(newTs, id));
  });

  it('throws 412 PreconditionFailedException (ETAG_MISMATCH) when If-Match is stale', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const currentTs = new Date('2026-11-29T12:10:00.000Z');
    const mockDb = {
      select: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockResolvedValue([{ id, modifiedOn: currentTs }]),
          }),
        }),
      }),
    };

    const interceptor = new EtagInterceptor(reflector, mockDb as never);
    const { context } = createEtagContext({
      method: 'PATCH',
      id,
      headers: { 'if-match': 'W/"0000000000000000"' },
    });

    try {
      await lastValueFrom(
        interceptor.intercept(context, {
          handle: () => of({ shouldNotRun: true }),
        } as CallHandler),
      );
      fail('Expected PreconditionFailedException');
    } catch (err) {
      expect(err).toBeInstanceOf(PreconditionFailedException);
      expect((err as PreconditionFailedException).getResponse()).toEqual(
        expect.objectContaining({
          errorCode: 'ETAG_MISMATCH',
          code: 'ETAG_MISMATCH',
          hint: expect.stringContaining('If-Match'),
        }),
      );
    }
  });
});
