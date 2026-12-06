import { integrationEvents, outbox } from '@herobm/db-schema';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { EventsController } from './events.controller';

describe('EventsController', () => {
  let controller: EventsController;
  let mockDb: any;
  let insertCalls: Array<{ table: unknown; values: any }>;

  beforeEach(async () => {
    insertCalls = [];
    mockDb = {
      transaction: jest.fn(async (cb) => cb(mockDb)),
      insert: jest.fn((table: unknown) => ({
        values: jest.fn((values: unknown) => {
          insertCalls.push({ table, values });
          return {
            returning: jest
              .fn()
              .mockResolvedValue([{ outboxId: 'outbox-uuid-1' }]),
          };
        }),
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventsController],
      providers: [{ provide: DRIZZLE, useValue: mockDb }],
    }).compile();

    controller = module.get<EventsController>(EventsController);
  });

  it('rejects core domain events and non-external event types with BadRequestException', async () => {
    const actor = { sub: 'u-1', username: 'api_user', role: 'admin' } as any;

    await expect(
      controller.publish(
        { type: 'general_ledger.entry_posted', payload: { amount: 100 } },
        actor,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.publish(
        { type: 'payment.payment_allocated', payload: {} },
        actor,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.publish({ type: 'order.created', payload: {} }, actor),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.publish({ type: 'external.', payload: {} }, actor),
    ).rejects.toThrow(BadRequestException);

    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  it('publishes external.* events with entityDisplayName and clean payload, auditing actor separately', async () => {
    const actor = { sub: 'u-1', username: 'crm_bot', role: 'admin' } as any;

    const result = await controller.publish(
      {
        type: 'external.crm_lead_captured',
        entityDisplayName: 'Lead #1042 (Acme Corp)',
        payload: { leadId: 'L-1042', source: 'web' },
      },
      actor,
    );

    expect(result).toEqual({ success: true, outboxId: 'outbox-uuid-1' });
    expect(mockDb.transaction).toHaveBeenCalledTimes(1);
    expect(insertCalls).toHaveLength(2);

    expect(insertCalls[0].table).toBe(outbox);
    expect(insertCalls[0].values).toMatchObject({
      entityType: 'external_event',
      eventType: 'external.crm_lead_captured',
      entityDisplayName: 'Lead #1042 (Acme Corp)',
      payload: { leadId: 'L-1042', source: 'web' },
    });
    expect(insertCalls[0].values.payload).not.toHaveProperty('_actor');

    expect(insertCalls[1].table).toBe(integrationEvents);
    expect(insertCalls[1].values).toMatchObject({
      entityType: 'integration',
      entityId: insertCalls[0].values.entityId,
      eventType: 'created',
      entityDisplayName: 'Lead #1042 (Acme Corp)',
      actor: 'crm_bot',
      payload: {
        eventType: 'external.crm_lead_captured',
        action: 'external_event_published',
      },
    });
  });

  it('falls back to event type for entityDisplayName when omitted or blank', async () => {
    const actor = { sub: 'u-1', username: 'crm_bot', role: 'admin' } as any;

    await controller.publish(
      {
        type: 'external.sync_completed',
        entityDisplayName: '   ',
        payload: { ok: true },
      },
      actor,
    );

    expect(insertCalls[0].values.entityDisplayName).toBe(
      'external.sync_completed',
    );
  });
});
