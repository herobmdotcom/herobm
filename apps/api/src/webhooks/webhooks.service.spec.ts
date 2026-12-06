import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { webhookDeliveries, webhooks } from '@herobm/db-schema';
import { sql } from 'drizzle-orm';

const mockDnsLookup = jest
  .fn()
  .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

jest.mock('dns/promises', () => ({
  lookup: (...args: unknown[]) => mockDnsLookup(...args),
  default: { lookup: (...args: unknown[]) => mockDnsLookup(...args) },
}));

import { createMemoryDb } from '../../test/utils/memory-db';
import { EncryptionService } from '../common/encryption.service';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { ExternalSyncController } from './outbox-admin.controller';
import { WebhooksService } from './webhooks.service';

describe('WebhooksService Security, Lifecycle & Replay (BL-061 / ADV-293)', () => {
  let service: WebhooksService;
  let outboxAdmin: ExternalSyncController;
  let mockDb: any;
  let mockEncryptionService: any;

  beforeEach(async () => {
    mockEncryptionService = {
      encrypt: jest.fn((plain: string) => `encrypted_iv:tag:${plain}`),
      decrypt: jest.fn((payload: string) =>
        payload.replace('encrypted_iv:tag:', ''),
      ),
    };

    mockDb = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn(),
      $dynamic: jest.fn().mockReturnThis(),
      transaction: jest.fn(async (cb) => cb(mockDb)),
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      returning: jest.fn(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      delete: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ExternalSyncController],
      providers: [
        WebhooksService,
        { provide: DRIZZLE, useValue: mockDb },
        { provide: EncryptionService, useValue: mockEncryptionService },
      ],
    }).compile();

    service = module.get<WebhooksService>(WebhooksService);
    outboxAdmin = module.get<ExternalSyncController>(ExternalSyncController);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('create', () => {
    it('should encrypt secretKey before storing in database and return raw secret to caller', async () => {
      const insertedWebhook = {
        webhookId: 'wh-123',
        targetUrl: 'https://example.com/webhook',
        eventTypes: ['sales_order.created'],
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
        secretKey: 'encrypted_iv:tag:whsec_dummy',
        description: 'Order events',
        previousSecretExpiresAt: null,
        isActive: true,
        createdOn: new Date(),
      };
      mockDb.returning.mockResolvedValueOnce([insertedWebhook]);

      const result = await service.create(
        {
          targetUrl: 'https://example.com/webhook',
          eventTypes: ['sales_order.created'],
          description: 'Order events',
        },
        'admin_user',
      );

      expect(mockEncryptionService.encrypt).toHaveBeenCalledWith(
        expect.stringMatching(/^whsec_[0-9a-f]{64}$/),
      );

      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          targetUrl: 'https://example.com/webhook',
          description: 'Order events',
          secretKey: expect.stringMatching(/^encrypted_iv:tag:whsec_/),
        }),
      );

      expect(result.secretKey).toMatch(/^whsec_[0-9a-f]{64}$/);
      expect(result.webhookId).toBe('wh-123');
      expect(result.description).toBe('Order events');
    });

    it('should reject invalid or empty webhook event patterns with BadRequestException', async () => {
      await expect(
        service.create(
          { targetUrl: 'https://example.com/webhook', eventTypes: [] },
          'admin_user',
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(
          {
            targetUrl: 'https://example.com/webhook',
            eventTypes: ['order.created', 'unknown.event', 'unknown.*'],
          },
          'admin_user',
        ),
      ).rejects.toThrow(BadRequestException);

      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('should accept canonical webhook event aliases and new lifecycle events', async () => {
      const aliasPatterns = [
        'payment.allocated',
        'payment.cancelled',
        'shipment.created',
        'goods_received.created',
        'goods_received.*',
        'sales_invoice.created',
        'purchase_invoice.created',
        'email.sent',
        'email.failed',
      ];
      mockDb.returning.mockResolvedValueOnce([
        {
          webhookId: 'wh-aliases',
          targetUrl: 'https://example.com/webhook',
          eventTypes: aliasPatterns,
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_dummy',
          isActive: true,
        },
      ]);

      const result = await service.create(
        {
          targetUrl: 'https://example.com/webhook',
          eventTypes: aliasPatterns,
        },
        'admin_user',
      );

      expect(result.webhookId).toBe('wh-aliases');
      expect(result.eventTypes).toEqual(aliasPatterns);
    });

    it('should accept exact events, entity wildcards, global wildcard, and external.* patterns', async () => {
      mockDb.returning.mockResolvedValueOnce([
        {
          webhookId: 'wh-wild',
          targetUrl: 'https://example.com/webhook',
          eventTypes: [
            '*',
            'sales_order.*',
            'payment.payment_allocated',
            'external.*',
            'external.crm_lead_captured',
          ],
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_dummy',
          isActive: true,
        },
      ]);

      const result = await service.create(
        {
          targetUrl: 'https://example.com/webhook',
          eventTypes: [
            '*',
            'sales_order.*',
            'payment.payment_allocated',
            'external.*',
            'external.crm_lead_captured',
          ],
        },
        'admin_user',
      );

      expect(result.webhookId).toBe('wh-wild');
    });
  });

  describe('list & findOne', () => {
    it('should decrypt encrypted secretKey and return masked prefix without previousSecretKey', async () => {
      mockDb.from.mockResolvedValueOnce([
        {
          webhookId: 'wh-1',
          targetUrl: 'https://example.com/1',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_0123456789abcdef',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          previousSecretKey: 'encrypted_iv:tag:whsec_old',
          previousSecretExpiresAt: new Date('2026-12-01T00:00:00Z'),
          description: 'Primary',
          isActive: true,
        },
        {
          webhookId: 'wh-2',
          targetUrl: 'https://example.com/2',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'whsec_legacyplaintext123',
          isActive: true,
        },
      ]);

      const result = await service.list();

      expect(result[0].secretKey).toBe('whsec_0123...');
      expect(result[0].description).toBe('Primary');
      expect(
        (result[0] as Record<string, unknown>).previousSecretKey,
      ).toBeUndefined();
      expect(result[1].secretKey).toBe('whsec_lega...');
    });

    it('findOne returns masked webhook or throws NotFoundException', async () => {
      mockDb.limit.mockResolvedValueOnce([
        {
          webhookId: 'wh-1',
          targetUrl: 'https://example.com/1',
          eventTypes: ['*'],
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_0123456789abcdef',
          description: 'ERP listener',
          previousSecretExpiresAt: null,
          isActive: true,
          createdOn: new Date('2026-11-29T00:00:00Z'),
        },
      ]);
      const found = await service.findOne('wh-1');
      expect(found.webhookId).toBe('wh-1');
      expect(found.secretKey).toBe('whsec_0123...');
      expect(found.description).toBe('ERP listener');

      mockDb.limit.mockResolvedValueOnce([]);
      await expect(service.findOne('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('should decrypt and mask secretKey on update result including description', async () => {
      const existing = {
        webhookId: 'wh-1',
        targetUrl: 'https://example.com/old',
        eventTypes: ['sales_order.created'],
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
        secretKey: 'encrypted_iv:tag:whsec_0123456789abcdef',
        description: 'Old',
        isActive: true,
      };
      mockDb.limit.mockResolvedValueOnce([existing]);
      mockDb.returning.mockResolvedValueOnce([
        {
          ...existing,
          targetUrl: 'https://example.com/new',
          description: 'New desc',
        },
      ]);

      const result = await service.update(
        'wh-1',
        { targetUrl: 'https://example.com/new', description: 'New desc' },
        'admin_user',
      );

      expect(result.secretKey).toBe('whsec_0123...');
      expect(result.targetUrl).toBe('https://example.com/new');
      expect(result.description).toBe('New desc');
    });

    it('should reject invalid eventTypes on update without touching the database', async () => {
      await expect(
        service.update('wh-1', { eventTypes: ['order.created'] }, 'admin_user'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.update('wh-1', { eventTypes: [] }, 'admin_user'),
      ).rejects.toThrow(BadRequestException);

      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('should accept canonical alias eventTypes on update', async () => {
      const existing = {
        webhookId: 'wh-1',
        targetUrl: 'https://example.com/hook',
        eventTypes: ['payment.payment_allocated'],
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
        secretKey: 'encrypted_iv:tag:whsec_0123456789abcdef',
        isActive: true,
      };
      mockDb.limit.mockResolvedValueOnce([existing]);
      mockDb.returning.mockResolvedValueOnce([
        {
          ...existing,
          eventTypes: ['payment.allocated', 'goods_received.created'],
        },
      ]);

      const result = await service.update(
        'wh-1',
        { eventTypes: ['payment.allocated', 'goods_received.created'] },
        'admin_user',
      );
      expect(result.eventTypes).toEqual([
        'payment.allocated',
        'goods_received.created',
      ]);
    });
  });

  describe('rotateSecret', () => {
    it('rotates secret with default 24h grace period and emits audit event', async () => {
      const existing = {
        webhookId: 'wh-rot',
        targetUrl: 'https://example.com/hook',
        // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
        secretKey: 'encrypted_iv:tag:whsec_old_secret',
      };
      mockDb.limit.mockResolvedValueOnce([existing]);
      mockDb.returning.mockResolvedValueOnce([
        {
          webhookId: 'wh-rot',
          previousSecretExpiresAt: new Date(Date.now() + 24 * 3600_000),
        },
      ]);

      const result = await service.rotateSecret('wh-rot', {}, 'admin_user');

      expect(result.webhookId).toBe('wh-rot');
      expect(result.secretKey).toMatch(/^whsec_[0-9a-f]{64}$/);
      expect(result.previousSecretExpiresAt).toBeInstanceOf(Date);
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          previousSecretKey: 'encrypted_iv:tag:whsec_old_secret',
          previousSecretExpiresAt: expect.any(Date),
        }),
      );
    });

    it('clears previousSecretKey when graceHours is 0 and throws 404 when missing', async () => {
      mockDb.limit.mockResolvedValueOnce([
        {
          webhookId: 'wh-rot',
          targetUrl: 'https://example.com/hook',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_old_secret',
        },
      ]);
      mockDb.returning.mockResolvedValueOnce([
        { webhookId: 'wh-rot', previousSecretExpiresAt: null },
      ]);

      const result = await service.rotateSecret(
        'wh-rot',
        { graceHours: 0 },
        'admin_user',
      );
      expect(result.previousSecretExpiresAt).toBeNull();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          previousSecretKey: null,
          previousSecretExpiresAt: null,
        }),
      );

      mockDb.limit.mockResolvedValueOnce([]);
      await expect(
        service.rotateSecret('missing', {}, 'admin_user'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('testWebhook', () => {
    it('sends signed webhook.test ping and records delivery row with outboxId null', async () => {
      mockDnsLookup.mockResolvedValueOnce([
        { address: '93.184.216.34', family: 4 },
      ]);
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => 'pong',
      } as unknown as Response);

      mockDb.limit.mockResolvedValueOnce([
        {
          webhookId: 'wh-test',
          targetUrl: 'https://example.com/hook',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'encrypted_iv:tag:whsec_active',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          previousSecretKey: 'encrypted_iv:tag:whsec_prev',
          previousSecretExpiresAt: new Date(Date.now() + 60_000),
          description: 'Test endpoint',
        },
      ]);

      const result = await service.testWebhook('wh-test', {}, 'admin_user');

      expect(result.status).toBe('succeeded');
      expect(result.httpStatus).toBe(200);
      expect(result.responseSnippet).toBe('pong');
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://example.com/hook',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'webhook-id': result.deliveryId,
            'webhook-timestamp': expect.any(String),
            'webhook-signature': expect.stringMatching(/^v1,.+ v1,.+$/),
            'x-herobm-event-type': 'webhook.test',
          }),
        }),
      );
      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          deliveryId: result.deliveryId,
          outboxId: null,
          webhookId: 'wh-test',
          eventType: 'webhook.test',
          status: 'succeeded',
          attemptCount: 1,
        }),
      );
    });

    it('blocks SSRF targets resolving to private IPs via DNS lookup', async () => {
      mockDnsLookup.mockResolvedValueOnce([
        { address: '169.254.169.254', family: 4 },
      ]);
      const fetchSpy = jest.spyOn(global, 'fetch');

      mockDb.limit.mockResolvedValueOnce([
        {
          webhookId: 'wh-ssrf',
          targetUrl: 'https://metadata.example.com/hook',
          // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
          secretKey: 'whsec_123',
        },
      ]);

      await expect(
        service.testWebhook('wh-ssrf', {}, 'admin_user'),
      ).rejects.toThrow(BadRequestException);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('listDeliveries & replayDelivery', () => {
    it('returns cursor-paginated deliveries and rejects missing webhook', async () => {
      mockDb.limit
        .mockResolvedValueOnce([{ webhookId: 'wh-1' }])
        .mockResolvedValueOnce([
          {
            deliveryId: 'del-1',
            outboxId: 'out-1',
            webhookId: 'wh-1',
            eventType: 'sales_order.created',
            status: 'succeeded',
            attemptCount: 1,
            httpStatus: 200,
            latencyMs: 42,
            responseSnippet: 'ok',
            lastError: null,
            deliveredAt: new Date('2026-11-29T12:00:00Z'),
            createdOn: new Date('2026-11-29T12:00:00Z'),
          },
        ]);

      const page = await service.listDeliveries('wh-1', { limit: 10 });
      expect(page.data).toHaveLength(1);
      expect(page.data[0].deliveryId).toBe('del-1');

      mockDb.limit.mockResolvedValueOnce([]);
      await expect(service.listDeliveries('missing', {})).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects malformed or incomplete cursor values with BadRequestException', async () => {
      mockDb.limit.mockResolvedValue([{ webhookId: 'wh-1' }]);

      await expect(
        service.listDeliveries('wh-1', { cursor: 'e30=' }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.listDeliveries('wh-1', { cursor: 'not-valid-base64!!!' }),
      ).rejects.toThrow(BadRequestException);

      const invalidDateCursor = Buffer.from(
        JSON.stringify({
          createdOn: 'not-a-date',
          deliveryId: '00000000-0000-0000-0000-000000000001',
        }),
      ).toString('base64');
      await expect(
        service.listDeliveries('wh-1', { cursor: invalidDateCursor }),
      ).rejects.toThrow(BadRequestException);

      const invalidUuidCursor = Buffer.from(
        JSON.stringify({
          createdOn: '2026-11-29T19:00:00.123800Z',
          deliveryId: 'not-a-uuid',
        }),
      ).toString('base64');
      await expect(
        service.listDeliveries('wh-1', { cursor: invalidUuidCursor }),
      ).rejects.toThrow(BadRequestException);

      const rolloverDateCursor = Buffer.from(
        JSON.stringify({
          createdOn: '2026-02-30T00:00:00Z',
          deliveryId: '00000000-0000-0000-0000-000000000001',
        }),
      ).toString('base64');
      await expect(
        service.listDeliveries('wh-1', { cursor: rolloverDateCursor }),
      ).rejects.toThrow(BadRequestException);

      for (const badOffset of [
        '+16:00',
        '-16:00',
        '+23:59',
        '-23:59',
        '+01:60',
      ]) {
        const badTzCursor = Buffer.from(
          JSON.stringify({
            createdOn: `2026-11-29T12:00:00${badOffset}`,
            deliveryId: '00000000-0000-0000-0000-000000000001',
          }),
        ).toString('base64');
        await expect(
          service.listDeliveries('wh-1', { cursor: badTzCursor }),
        ).rejects.toThrow(BadRequestException);
      }

      mockDb.limit
        .mockResolvedValueOnce([{ webhookId: 'wh-1' }])
        .mockResolvedValueOnce([]);
      const valid14Cursor = Buffer.from(
        JSON.stringify({
          createdOn: '2026-11-29T12:00:00+14:00',
          deliveryId: '00000000-0000-0000-0000-000000000001',
        }),
      ).toString('base64');
      await expect(
        service.listDeliveries('wh-1', { cursor: valid14Cursor }),
      ).resolves.toMatchObject({ data: [] });

      mockDb.limit
        .mockResolvedValueOnce([{ webhookId: 'wh-1' }])
        .mockResolvedValueOnce([]);
      const valid15Cursor = Buffer.from(
        JSON.stringify({
          createdOn: '2026-11-29T12:00:00-15:00',
          deliveryId: '00000000-0000-0000-0000-000000000001',
        }),
      ).toString('base64');
      await expect(
        service.listDeliveries('wh-1', { cursor: valid15Cursor }),
      ).resolves.toMatchObject({ data: [] });
    });

    it('replayDelivery inserts pending delivery row, sends pg_notify, and emits audit event', async () => {
      mockDb.limit
        .mockResolvedValueOnce([
          {
            webhookId: 'wh-1',
            targetUrl: 'https://example.com/hook',
          },
        ])
        .mockResolvedValueOnce([
          {
            deliveryId: 'del-old',
            outboxId: 'out-1',
            webhookId: 'wh-1',
            eventType: 'sales_order.created',
          },
        ]);

      const res = await service.replayDelivery(
        'wh-1',
        'del-old',
        { reason: 'Manual retry' },
        'admin_user',
      );

      expect(res.status).toBe('pending');
      expect(res.deliveryId).toBeTruthy();
      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          deliveryId: res.deliveryId,
          outboxId: 'out-1',
          webhookId: 'wh-1',
          eventType: 'sales_order.created',
          status: 'pending',
          attemptCount: 0,
        }),
      );
      expect(mockDb.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('OutboxAdminController (ExternalSyncController)', () => {
    it('retryEvent resets outbox state, notifies worker, and emits audit event', async () => {
      mockDb.limit.mockResolvedValueOnce([
        { outboxId: 'out-retry-1', eventType: 'sales_order.created' },
      ]);

      const res = await outboxAdmin.retryEvent(
        'out-retry-1',
        { reason: 'Recover DLQ' },
        { username: 'admin_user' } as any,
      );

      expect(res).toEqual({ success: true, outboxId: 'out-retry-1' });
      expect(mockDb.set).toHaveBeenCalledWith({
        processedAt: null,
        lockedUntil: null,
        lastError: null,
      });
      expect(mockDb.execute).toHaveBeenCalledTimes(1);

      mockDb.limit.mockResolvedValueOnce([]);
      await expect(
        outboxAdmin.retryEvent('missing-out', {}, { username: 'admin' } as any),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

describe('WebhooksService Sub-Millisecond Cursor Pagination (PGlite)', () => {
  let db: DrizzleDB;
  let client: { close: () => Promise<void> };
  let service: WebhooksService;

  beforeAll(async () => {
    const mem = await createMemoryDb({ skipSeeds: true });
    db = mem.db as unknown as DrizzleDB;
    client = mem.client;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: DRIZZLE, useValue: db },
        {
          provide: EncryptionService,
          useValue: {
            encrypt: (plain: string) => plain,
            decrypt: (payload: string) => payload,
          },
        },
      ],
    }).compile();

    service = module.get<WebhooksService>(WebhooksService);
  }, 30_000);

  afterAll(async () => {
    if (client) {
      await client.close();
    }
  });

  it('preserves microsecond precision across cursor pagination without skipping rows in the same millisecond', async () => {
    const webhookId = '11111111-1111-4111-8111-111111111111';
    const d1 = '22222222-2222-4222-8222-222222222221';
    const d2 = '22222222-2222-4222-8222-222222222222';
    const d3 = '22222222-2222-4222-8222-222222222223';

    await db.insert(webhooks).values({
      webhookId,
      targetUrl: 'https://example.com/hook',
      eventTypes: ['sales_order.created'],
      // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock webhook secret
      secretKey: 'whsec_test_pglite',
      isActive: true,
    });

    await db.execute(sql`
      INSERT INTO "herobm_core"."webhook_deliveries"
        ("delivery_id", "outbox_id", "webhook_id", "event_type", "status", "attempt_count", "created_on")
      VALUES
        (${d1}, NULL, ${webhookId}, 'sales_order.created', 'succeeded', 1, '2026-11-29T19:00:00.123800Z'::timestamptz),
        (${d2}, NULL, ${webhookId}, 'sales_order.created', 'succeeded', 1, '2026-11-29T19:00:00.123400Z'::timestamptz),
        (${d3}, NULL, ${webhookId}, 'sales_order.created', 'succeeded', 1, '2026-11-29T19:00:00.122000Z'::timestamptz)
    `);

    const page1 = await service.listDeliveries(webhookId, { limit: 1 });
    expect(page1.data.map((r) => r.deliveryId)).toEqual([d1]);
    expect(page1.nextCursor).toBeTruthy();
    expect(
      (page1.data[0] as Record<string, unknown>).createdOnCursor,
    ).toBeUndefined();

    const page2 = await service.listDeliveries(webhookId, {
      limit: 2,
      cursor: page1.nextCursor,
    });
    expect(page2.data.map((r) => r.deliveryId)).toEqual([d2, d3]);
    expect(page2.prevCursor).toBeTruthy();

    const prevPage = await service.listDeliveries(webhookId, {
      limit: 1,
      cursor: page2.prevCursor,
      direction: 'prev',
    });
    expect(prevPage.data.map((r) => r.deliveryId)).toEqual([d1]);
  });
});
