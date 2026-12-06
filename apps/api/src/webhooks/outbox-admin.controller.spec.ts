import { EntityType, EventType } from '@herobm/shared';
import { BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { JwtUser } from '../auth/auth-user.decorator';
import { CASBIN_ACTION } from '../auth/casbin.guard';
import { emitEvent } from '../common/emit-event';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { ExternalSyncController } from './outbox-admin.controller';

jest.mock('../common/emit-event', () => ({
  emitEvent: jest.fn().mockResolvedValue(undefined),
}));

describe('ExternalSyncController (OutboxAdminController)', () => {
  const mockedEmitEvent = emitEvent as jest.MockedFunction<typeof emitEvent>;
  const adminUser: JwtUser = {
    userId: 'user-1',
    username: 'alice',
    email: 'alice@example.com',
    role: 'admin',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function createSelectChain(result: unknown) {
    const chain = {
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue(result),
      then: (resolve: (val: unknown) => void) =>
        Promise.resolve(result).then(resolve),
    };
    return chain;
  }

  it('enforces read CasbinAction on GET endpoints and write on POST/DELETE', () => {
    const reflector = new Reflector();
    const getHandler = (method: keyof ExternalSyncController) =>
      Object.getOwnPropertyDescriptor(ExternalSyncController.prototype, method)
        ?.value as (...args: never[]) => unknown;

    expect(
      reflector.get<string>(CASBIN_ACTION, getHandler('getSyncStatus')),
    ).toBe('read');
    expect(
      reflector.get<string>(CASBIN_ACTION, getHandler('getEventsByType')),
    ).toBe('read');
    expect(reflector.get<string>(CASBIN_ACTION, getHandler('retryEvent'))).toBe(
      'write',
    );
    expect(
      reflector.get<string>(CASBIN_ACTION, getHandler('clearEventsByType')),
    ).toBe('write');
  });

  it('clamps invalid or out-of-range limitStr values and returns summary.total in getSyncStatus', async () => {
    const limitSpies: number[] = [];
    const selectResults = [
      [{ count: 3 }], // pending
      [{ count: 10 }], // processed
      [{ count: 2 }], // failed
      [
        {
          eventType: 'sales_order.created',
          total: 15,
          pending: 3,
          processed: 10,
          failed: 2,
        },
      ], // byType
      [], // recentEvents
    ];

    const makeMockDb = () => {
      let idx = 0;
      return {
        select: jest.fn().mockImplementation(() => {
          const res = selectResults[idx % selectResults.length];
          idx += 1;
          const chain = createSelectChain(res);
          const origLimit = chain.limit;
          chain.limit = jest.fn().mockImplementation((n: number) => {
            limitSpies.push(n);
            return origLimit(n);
          });
          return chain;
        }),
      } as unknown as DrizzleDB;
    };

    const controller = new ExternalSyncController(makeMockDb());

    const resAbc = await controller.getSyncStatus('abc');
    expect(resAbc.summary).toEqual({
      pending: 3,
      processed: 10,
      failed: 2,
      total: 15,
    });
    expect(limitSpies[0]).toBe(50);

    await controller.getSyncStatus('-5');
    expect(limitSpies[1]).toBe(50);

    await controller.getSyncStatus('500');
    expect(limitSpies[2]).toBe(200);

    await controller.getSyncStatus('25');
    expect(limitSpies[3]).toBe(25);
  });

  it('requires type query param and returns SQL count total in getEventsByType', async () => {
    const db = {
      select: jest.fn(),
    } as unknown as DrizzleDB;
    const controller = new ExternalSyncController(db);

    await expect(controller.getEventsByType('')).rejects.toThrow(
      BadRequestException,
    );

    const fakeEvents = [{ outboxId: 'id-1' }, { outboxId: 'id-2' }];
    const eventsChain = createSelectChain(fakeEvents);
    const countChain = createSelectChain([{ count: 42 }]);

    (db.select as jest.Mock)
      .mockReturnValueOnce(eventsChain)
      .mockReturnValueOnce(countChain);

    const res = await controller.getEventsByType(
      'sales_order.created',
      'pending',
      '999',
    );
    expect(eventsChain.limit).toHaveBeenCalledWith(200);
    expect(res).toEqual({ events: fakeEvents, total: 42 });
  });

  it('deletes matching outbox rows inside a transaction and emits an audit event', async () => {
    const returningMock = jest
      .fn()
      .mockResolvedValue([{ id: '11111111-1111-4111-8111-111111111111' }]);
    const whereMock = jest.fn().mockReturnValue({ returning: returningMock });
    const deleteMock = jest.fn().mockReturnValue({ where: whereMock });
    const mockTx = { delete: deleteMock };
    const transactionMock = jest
      .fn()
      .mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      );
    const db = {
      transaction: transactionMock,
    } as unknown as DrizzleDB;

    const controller = new ExternalSyncController(db);

    await expect(
      controller.clearEventsByType('   ', adminUser),
    ).rejects.toThrow(BadRequestException);

    const result = await controller.clearEventsByType(
      'sales_order.created',
      adminUser,
      'failed',
    );

    expect(result).toEqual({ deleted: 1, eventType: 'sales_order.created' });
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(mockedEmitEvent).toHaveBeenCalledWith(mockTx, {
      entityType: EntityType.INTEGRATION,
      entityId: '11111111-1111-4111-8111-111111111111',
      eventType: EventType.UPDATED,
      entityDisplayName: 'External Sync Outbox Cleared: sales_order.created',
      payload: {
        eventType: 'sales_order.created',
        status: 'failed',
        deleted: 1,
      },
      actor: 'alice',
    });
  });
});
