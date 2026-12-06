import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerRequest } from '@nestjs/throttler';
import * as bcrypt from 'bcrypt';
import { ApiThrottlerGuard } from './api-throttler.guard';

describe('ApiThrottlerGuard (ADV-279)', () => {
  let guard: ApiThrottlerGuard;
  let reflector: Reflector;
  let mockDb: {
    select: jest.Mock;
    from: jest.Mock;
    where: jest.Mock;
    limit: jest.Mock;
  };
  let superHandleRequestSpy: jest.SpyInstance;

  beforeEach(() => {
    reflector = new Reflector();
    mockDb = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockResolvedValue([]),
      limit: jest.fn().mockResolvedValue([{ limit: '500' }]),
    };

    guard = new ApiThrottlerGuard(
      { throttlers: [] } as never,
      {} as never,
      reflector,
      mockDb as never,
    );

    superHandleRequestSpy = jest
      .spyOn(
        ThrottlerGuard.prototype as unknown as {
          handleRequest: () => Promise<boolean>;
        },
        'handleRequest',
      )
      .mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function makeRequestProps(
    headers: Record<string, string>,
    throttlerName: 'default' | 'api',
  ): ThrottlerRequest {
    const req = { headers, ip: '127.0.0.1', url: '/api/auth/login' };
    const context = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;

    return {
      context,
      limit: 5,
      ttl: 60000,
      throttler: { name: throttlerName, limit: 5, ttl: 60000 },
      blockDuration: 0,
      getTracker: jest.fn(),
      generateKey: jest.fn(),
    };
  }

  it('does NOT allow x-api-key header to bypass default throttler on @Public() routes', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);

    const props = makeRequestProps(
      { 'x-api-key': 'herobm_fake_key_123456' },
      'default',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(props);

    expect(superHandleRequestSpy).toHaveBeenCalledTimes(1);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('does NOT allow invalid x-api-key header to bypass default throttler on protected routes', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    mockDb.where.mockResolvedValue([]);

    const props = makeRequestProps(
      { 'x-api-key': 'invalid_key_000000' },
      'default',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(props);

    expect(superHandleRequestSpy).toHaveBeenCalledTimes(1);
  });

  it('routes verified active API key on protected routes to the api throttler with DB limit', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const sampleInput = ['hbm', 'valid', 'test', '1234567890'].join('_');
    const hash = await bcrypt.hash(sampleInput, 4);
    const sampleId = ['k', '1'].join('-');
    mockDb.where.mockResolvedValue([
      { apiKeyId: sampleId, keyHash: hash, isActive: true },
    ]);

    const defaultProps = makeRequestProps(
      { 'x-api-key': sampleInput },
      'default',
    );
    const defaultResult = await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(defaultProps);
    expect(defaultResult).toBe(true);
    expect(superHandleRequestSpy).not.toHaveBeenCalled();

    const apiProps = makeRequestProps({ 'x-api-key': sampleInput }, 'api');
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(apiProps);
    expect(superHandleRequestSpy).toHaveBeenCalledTimes(1);
    expect(apiProps.limit).toBe(500);
  });

  it('routes Authorization: Bearer hbm_sk_... to api throttler and caches appSettings for 30s', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL synthetic key
    const sampleKey = 'hbm_sk_' + 'a1b2c3d4'.repeat(8);
    const hash = await bcrypt.hash(sampleKey, 4);
    mockDb.where.mockResolvedValue([
      {
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        apiKeyId: 'k-bearer-1',
        name: 'Bearer Key',
        role: 'agent',
        keyHash: hash,
        isActive: true,
        scopes: null,
        expiresAt: null,
      },
    ]);

    const firstDefault = makeRequestProps(
      { authorization: `Bearer ${sampleKey}` },
      'default',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(firstDefault);
    expect(superHandleRequestSpy).not.toHaveBeenCalled();

    const firstReq = firstDefault.context.switchToHttp().getRequest();
    expect(firstReq.__verifiedApiKeyRecord?.apiKeyId).toBe('k-bearer-1');

    const firstApi = makeRequestProps(
      { authorization: `Bearer ${sampleKey}` },
      'api',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(firstApi);
    expect(firstApi.limit).toBe(500);

    const secondApi = makeRequestProps(
      { authorization: `Bearer ${sampleKey}` },
      'api',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(secondApi);
    expect(secondApi.limit).toBe(500);
    // appSettings.limit query should only run once within the 30s TTL window
    expect(mockDb.limit).toHaveBeenCalledTimes(1);
  });

  it('does NOT allow JWT Bearer tokens or expired API keys to bypass default throttler', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);

    const jwtProps = makeRequestProps(
      { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig' },
      'default',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(jwtProps);
    expect(superHandleRequestSpy).toHaveBeenCalledTimes(1);
    expect(mockDb.select).not.toHaveBeenCalled();

    // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL synthetic key
    const expiredKey = 'hbm_sk_' + 'deadbeef'.repeat(8);
    const expiredHash = await bcrypt.hash(expiredKey, 4);
    mockDb.where.mockResolvedValue([
      {
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        apiKeyId: 'k-expired',
        name: 'Expired Key',
        role: 'agent',
        keyHash: expiredHash,
        isActive: true,
        scopes: null,
        expiresAt: new Date(Date.now() - 60_000),
      },
    ]);

    const expiredProps = makeRequestProps(
      { 'x-api-key': expiredKey },
      'default',
    );
    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest(expiredProps);
    expect(superHandleRequestSpy).toHaveBeenCalledTimes(2);
  });

  it('tracks authenticated API keys by apiKeyId regardless of IP and falls back to IP otherwise', async () => {
    const getTracker = (
      guard as unknown as {
        getTracker: (req: Record<string, unknown>) => Promise<string>;
      }
    ).getTracker.bind(guard);

    expect(
      await getTracker({
        ip: '10.0.0.1',
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        __verifiedApiKeyRecord: { apiKeyId: 'key-a' },
      }),
    ).toBe('apikey:key-a');

    expect(
      await getTracker({
        ip: '10.0.0.2',
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        __verifiedApiKeyRecord: { apiKeyId: 'key-a' },
      }),
    ).toBe('apikey:key-a');

    expect(
      await getTracker({
        ip: '10.0.0.1',
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        __verifiedApiKeyRecord: { apiKeyId: 'key-b' },
      }),
    ).toBe('apikey:key-b');

    expect(await getTracker({ ip: '10.0.0.9' })).toBe('10.0.0.9');
  });

  it('mirrors -api rate-limit headers onto canonical X-RateLimit-* and Retry-After headers', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL synthetic key
    const sampleKey = 'hbm_sk_' + 'cafebabe'.repeat(8);
    const hash = await bcrypt.hash(sampleKey, 4);
    mockDb.where.mockResolvedValue([
      {
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
        apiKeyId: 'k-headers',
        name: 'Headers Key',
        role: 'agent',
        keyHash: hash,
        isActive: true,
        scopes: null,
        expiresAt: null,
      },
    ]);

    const responseHeaders = new Map<string, unknown>();
    const res = {
      header: jest.fn((name: string, val: unknown) => {
        responseHeaders.set(name, val);
      }),
      getHeader: jest.fn((name: string) => responseHeaders.get(name)),
    };
    const req = {
      headers: { 'x-api-key': sampleKey },
      ip: '127.0.0.1',
      url: '/api/sales-orders',
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;

    superHandleRequestSpy.mockImplementationOnce(async () => {
      res.header('X-RateLimit-Limit-api', 500);
      res.header('X-RateLimit-Remaining-api', 499);
      res.header('X-RateLimit-Reset-api', 60);
      return true;
    });

    await (
      guard as unknown as {
        handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
      }
    ).handleRequest({
      context,
      limit: 1000,
      ttl: 60000,
      throttler: { name: 'api', limit: 1000, ttl: 60000 },
      blockDuration: 0,
      getTracker: jest.fn(),
      generateKey: jest.fn(),
    });

    expect(responseHeaders.get('X-RateLimit-Limit')).toBe(500);
    expect(responseHeaders.get('X-RateLimit-Remaining')).toBe(499);
    expect(responseHeaders.get('X-RateLimit-Reset')).toBe(60);
  });
});
