import { SystemResource } from '@herobm/shared';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import type { Enforcer } from 'casbin';
import { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { ApiThrottlerGuard } from '../auth/api-throttler.guard';
import type { JwtUser } from '../auth/auth-user.decorator';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { GlobalReturnsService } from './global-returns.service';
import { UnifiedReturnsController } from './unified-returns.controller';

describe('GlobalReturnsService', () => {
  const dialect = new PgDialect();

  function renderSql(query: SQL): string {
    return dialect.sqlToQuery(query).sql;
  }

  function createService(
    allowMap: Record<string, boolean>,
    rows: unknown[] = [],
  ) {
    const execute = jest.fn().mockImplementation((q: SQL) => {
      const sqlStr = renderSql(q);
      if (sqlStr.includes('SELECT COUNT(*) as count')) {
        return Promise.resolve([{ count: rows.length }]);
      }
      return Promise.resolve(rows);
    });
    const db = { execute } as unknown as DrizzleDB;
    const enforcer = {
      enforce: jest
        .fn()
        .mockImplementation(
          async (_role: string, resource: string, _action: string) =>
            Boolean(allowMap[resource]),
        ),
    } as unknown as Enforcer;

    return {
      service: new GlobalReturnsService(db, enforcer),
      execute,
      enforcer,
    };
  }

  it('queries only sales_order_returns when user has sales-returns:read only', async () => {
    const { service, execute } = createService({
      [SystemResource.SALES_RETURNS]: true,
      [SystemResource.PURCHASE_RETURNS]: false,
    });
    const user: JwtUser = {
      userId: 'u1',
      username: 'sales_rep',
      email: null,
      role: 'sales_rep',
    };

    const res = await service.findGlobalReturns({}, user);
    expect(res.meta.total).toBe(0);
    const executedSql = renderSql(execute.mock.calls[0][0] as SQL);
    expect(executedSql).toContain('sales_order_returns');
    expect(executedSql).not.toContain('purchase_order_returns');
  });

  it('queries only purchase_order_returns when user has purchase-returns:read only', async () => {
    const { service, execute } = createService({
      [SystemResource.SALES_RETURNS]: false,
      [SystemResource.PURCHASE_RETURNS]: true,
    });
    const user: JwtUser = {
      userId: 'u2',
      username: 'buyer',
      email: null,
      role: 'buyer',
    };

    await service.findGlobalReturns({}, user);
    const executedSql = renderSql(execute.mock.calls[0][0] as SQL);
    expect(executedSql).toContain('purchase_order_returns');
    expect(executedSql).not.toContain('sales_order_returns');
  });

  it('unions both branches when user has both sales-returns:read and purchase-returns:read', async () => {
    const { service, execute } = createService({
      [SystemResource.SALES_RETURNS]: true,
      [SystemResource.PURCHASE_RETURNS]: true,
    });
    const user: JwtUser = {
      userId: 'u3',
      username: 'admin',
      email: null,
      role: 'admin',
    };

    await service.findGlobalReturns({}, user);
    const executedSql = renderSql(execute.mock.calls[0][0] as SQL);
    expect(executedSql).toContain('sales_order_returns');
    expect(executedSql).toContain('purchase_order_returns');
    expect(executedSql).toContain('UNION ALL');
  });

  it('throws ForbiddenException when user lacks both return permissions or is missing', async () => {
    const { service, execute } = createService({
      [SystemResource.SALES_RETURNS]: false,
      [SystemResource.PURCHASE_RETURNS]: false,
    });
    const user: JwtUser = {
      userId: 'u4',
      username: 'guest',
      email: null,
      role: 'guest',
    };

    await expect(service.findGlobalReturns({}, user)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.findGlobalReturns({}, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('intersects API key scopes with Casbin role permissions', async () => {
    const { service, execute } = createService({
      [SystemResource.SALES_RETURNS]: true,
      [SystemResource.PURCHASE_RETURNS]: true,
    });

    const scopedUser = {
      userId: 'key-1',
      username: 'api_key_sales',
      email: null,
      role: 'admin',
      scopes: [{ resource: SystemResource.SALES_RETURNS, action: 'read' }],
    };

    await service.findGlobalReturns({}, scopedUser);
    const executedSql = renderSql(execute.mock.calls[0][0] as SQL);
    expect(executedSql).toContain('sales_order_returns');
    expect(executedSql).not.toContain('purchase_order_returns');

    const emptyScopeUser = {
      userId: 'key-2',
      username: 'api_key_empty',
      email: null,
      role: 'admin',
      scopes: [],
    };
    await expect(service.findGlobalReturns({}, emptyScopeUser)).rejects.toThrow(
      ForbiddenException,
    );

    // Role lacks purchase-returns:read even with wildcard scope -> strict intersection
    const restrictedRole = createService({
      [SystemResource.SALES_RETURNS]: true,
      [SystemResource.PURCHASE_RETURNS]: false,
    });
    const wildcardScopeUser = {
      userId: 'key-3',
      username: 'api_key_wildcard',
      email: null,
      role: 'sales_only',
      scopes: [{ resource: '*', action: '*' }],
    };
    await restrictedRole.service.findGlobalReturns({}, wildcardScopeUser);
    const restrictedSql = renderSql(
      restrictedRole.execute.mock.calls[0][0] as SQL,
    );
    expect(restrictedSql).toContain('sales_order_returns');
    expect(restrictedSql).not.toContain('purchase_order_returns');
  });

  it('UnifiedReturnsController omits duplicate @UseGuards(ThrottlerGuard) and delegates throttling to global ApiThrottlerGuard', async () => {
    const findGlobalReturnsHandler = Object.getOwnPropertyDescriptor(
      UnifiedReturnsController.prototype,
      'findGlobalReturns',
    )?.value as object;

    const classGuards =
      (Reflect.getMetadata(GUARDS_METADATA, UnifiedReturnsController) as
        | unknown[]
        | undefined) ?? [];
    const handlerGuards =
      (Reflect.getMetadata(GUARDS_METADATA, findGlobalReturnsHandler) as
        | unknown[]
        | undefined) ?? [];

    expect(classGuards).not.toContain(ThrottlerGuard);
    expect(handlerGuards).not.toContain(ThrottlerGuard);

    // Verify global ApiThrottlerGuard treats UnifiedReturnsController as protected
    // and bypasses IP-based 'default' throttler for a verified API key.
    const reflector = new Reflector();
    const mockDb = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([{ limit: '1000' }]),
    };
    const testKeyId = ['ak', 'unified', '1'].join('-');
    const mockApiKeysService = {
      verifyRawKey: jest.fn().mockResolvedValue({
        apiKeyId: testKeyId,
        userId: 'u-1',
        username: 'svc',
        email: null,
        role: 'admin',
        scopes: [{ resource: SystemResource.SALES_RETURNS, action: 'read' }],
      }),
    };
    const guard = new ApiThrottlerGuard(
      { throttlers: [] } as never,
      {} as never,
      reflector,
      mockDb as never,
      mockApiKeysService as never,
    );
    const superHandleRequestSpy = jest
      .spyOn(
        ThrottlerGuard.prototype as unknown as {
          handleRequest: () => Promise<boolean>;
        },
        'handleRequest',
      )
      .mockResolvedValue(true);

    try {
      const req = {
        headers: { 'x-api-key': 'hbm_sk_valid_unified_key' },
        ip: '10.0.0.1',
        url: '/api/global-returns',
      };
      const context = {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => ({}),
        }),
        getHandler: () => findGlobalReturnsHandler,
        getClass: () => UnifiedReturnsController,
      };
      const handleRequest = (
        guard as unknown as {
          handleRequest: (p: ThrottlerRequest) => Promise<boolean>;
        }
      ).handleRequest.bind(guard);

      const defaultAllowed = await handleRequest({
        context: context as never,
        limit: 60,
        ttl: 60000,
        throttler: { name: 'default', limit: 60, ttl: 60000 },
        blockDuration: 0,
        getTracker: jest.fn(),
        generateKey: jest.fn(),
      });
      expect(defaultAllowed).toBe(true);
      expect(superHandleRequestSpy).not.toHaveBeenCalled();

      const apiAllowed = await handleRequest({
        context: context as never,
        limit: 1000,
        ttl: 60000,
        throttler: { name: 'api', limit: 1000, ttl: 60000 },
        blockDuration: 0,
        getTracker: jest.fn(),
        generateKey: jest.fn(),
      });
      expect(apiAllowed).toBe(true);
      expect(superHandleRequestSpy).toHaveBeenCalledTimes(1);
    } finally {
      superHandleRequestSpy.mockRestore();
    }
  });
});
