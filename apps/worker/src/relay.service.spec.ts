import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const mockDnsLookup = vi.hoisted(() =>
  vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]),
);

vi.mock('dns/promises', () => ({
  lookup: mockDnsLookup,
  default: { lookup: mockDnsLookup },
}));

import {
  pollOutbox,
  pollPendingDeliveries,
  processEvent,
  deliverWebhook,
  resolveWebhookSecretKey,
  computeStandardWebhookSignatures,
} from './relay.service';
import { relayLogger } from './logger';
import { Job } from 'bullmq';
import { deriveEncryptionKey, encrypt } from '@herobm/shared/node';
import * as crypto from 'crypto';

describe('relay.service', () => {
  describe('resolveWebhookSecretKey (BL-061)', () => {
    const testSecret = 'whsec_mysecretkey1234567890';
    const originalKey = process.env.ENCRYPTION_KEY;

    beforeEach(() => {
      process.env.ENCRYPTION_KEY = 'test-encryption-key-for-worker-suite';
    });

    afterEach(() => {
      process.env.ENCRYPTION_KEY = originalKey;
    });

    it('should decrypt AES-256-GCM encrypted secret key', () => {
      const encKey = deriveEncryptionKey(process.env.ENCRYPTION_KEY!);
      const encryptedSecret = encrypt(testSecret, encKey);

      const decrypted = resolveWebhookSecretKey(encryptedSecret);
      expect(decrypted).toBe(testSecret);
    });

    it('should return raw plaintext secret key if not encrypted (legacy backward compatibility)', () => {
      const plainSecret = 'whsec_plainlegacysecret';
      const result = resolveWebhookSecretKey(plainSecret);
      expect(result).toBe(plainSecret);
    });

    it('should return empty string if secret is empty', () => {
      expect(resolveWebhookSecretKey('')).toBe('');
    });
  });

  describe('pollOutbox', () => {
    let mockDb: any;
    let mockQueue: any;
    let pendingEvents: any[];

    beforeEach(() => {
      pendingEvents = [
        { id: 'evt-1', type: 'sales_invoiced', payload: { foo: 'bar' } },
        { id: 'evt-2', type: 'purchase_invoiced', payload: { baz: 'qux' } },
      ];

      mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(pendingEvents),
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
      };

      mockQueue = {
        add: vi.fn().mockResolvedValue(true),
      };
    });

    it('should poll pending events and enqueue them with retry backoff', async () => {
      await pollOutbox(mockDb, mockQueue);
      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'process-event',
        expect.any(Object),
        expect.objectContaining({
          attempts: 5,
          backoff: { type: 'exponential', delay: 1000 },
        }),
      );
      expect(mockDb.update).toHaveBeenCalledTimes(2);
      expect(mockDb.set).toHaveBeenCalledWith({ lockedUntil: expect.any(Date) });
    });

    it('should handle empty result gracefully', async () => {
      mockDb.limit.mockResolvedValue([]);
      await pollOutbox(mockDb, mockQueue);
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('should log error when database query fails during polling', async () => {
      const errorSpy = vi.spyOn(relayLogger, 'error').mockImplementation(() => {});
      const dbError = new Error('Database connection failed');
      mockDb.limit.mockRejectedValue(dbError);

      await pollOutbox(mockDb, mockQueue);

      expect(errorSpy).toHaveBeenCalledWith(
        { err: dbError },
        'Error polling outbox',
      );
      expect(mockQueue.add).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });
  });

  describe('pollPendingDeliveries', () => {
    it('enqueues outbox-backed and synthetic webhook.test pending replay deliveries', async () => {
      const mockQueue = { add: vi.fn().mockResolvedValue(true) } as any;
      const mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([
          {
            deliveryId: 'del-1',
            webhookId: 'wh-1',
            outboxId: 'out-1',
            eventType: 'sales_order.created',
            createdOn: new Date('2026-11-29T10:00:00Z'),
            entityId: 'so-1',
            entityType: 'sales_order',
            entityDisplayName: 'SO-1',
            outboxCreatedOn: new Date('2026-11-29T09:55:00Z'),
            outboxProcessedAt: new Date('2026-11-29T09:56:00Z'),
            payload: { orderNumber: 'SO-1' },
          },
          {
            deliveryId: 'del-2',
            webhookId: 'wh-2',
            outboxId: null,
            eventType: 'webhook.test',
            createdOn: new Date('2026-11-29T10:01:00Z'),
            entityId: null,
            entityType: null,
            entityDisplayName: null,
            outboxCreatedOn: null,
            outboxProcessedAt: null,
            payload: null,
          },
          {
            deliveryId: 'del-3',
            webhookId: 'wh-3',
            outboxId: 'out-inflight',
            eventType: 'sales_order.created',
            createdOn: new Date('2026-11-29T10:02:00Z'),
            outboxProcessedAt: null,
          },
        ]),
      };

      await pollPendingDeliveries(mockDb, mockQueue);

      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'deliver-webhook',
        expect.objectContaining({
          deliveryId: 'del-1',
          webhookId: 'wh-1',
          outboxId: 'out-1',
        }),
        expect.objectContaining({
          jobId: 'del-1',
          attempts: 5,
          backoff: { type: 'exponential', delay: 1000 },
        }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'deliver-webhook',
        expect.objectContaining({
          deliveryId: 'del-2',
          webhookId: 'wh-2',
          outboxId: null,
          eventType: 'webhook.test',
        }),
        expect.objectContaining({ jobId: 'del-2' }),
      );
    });
  });

  describe('processEvent (Two-Stage Fan-Out & Inline Fallback)', () => {
    let mockDb: any;
    let webhooksList: any[];

    beforeEach(() => {
      webhooksList = [
        {
          webhookId: 'wh-1',
          targetUrl: 'https://webhook.site/1',
          secretKey: 'secret-123',
          isActive: true,
          eventTypes: ['sales_order.created'],
        },
        {
          webhookId: 'wh-2',
          targetUrl: 'https://webhook.site/2',
          secretKey: 'secret-456',
          isActive: true,
          eventTypes: ['*'],
        },
      ];

      mockDb = {
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        limit: vi.fn().mockImplementation(() => Promise.resolve([webhooksList[0]])),
        where: vi.fn().mockImplementation(() => {
          // If chained with .limit(), return mockDb; otherwise resolve webhooksList
          const p: any = Promise.resolve(webhooksList);
          p.limit = vi.fn().mockImplementation(() => {
            const idx = mockDb._nextWebhookIdx ?? 0;
            mockDb._nextWebhookIdx = (idx + 1) % webhooksList.length;
            return Promise.resolve([webhooksList[idx]]);
          });
          return p;
        }),
        _nextWebhookIdx: 0,
      };
    });

    const createJob = (type: string, payload: any): Job => {
      return {
        data: {
          eventId: 'out-1',
          type,
          entityId: 'agg-1',
          entityType: 'sales_order',
          entityDisplayName: 'SO-1',
          createdOn: new Date('2026-06-02T12:00:00Z'),
          payload,
        },
      } as unknown as Job;
    };

    describe('Stage 1 Fan-Out Isolation with deliveryQueue', () => {
      it('creates one webhook_deliveries row and one isolated deliver-webhook job per subscriber', async () => {
        const mockDeliveryQueue = { add: vi.fn().mockResolvedValue(true) } as any;
        const job = createJob('sales_order.created', { orderNumber: 'SO-1' });

        await processEvent(job, mockDb, mockDeliveryQueue);

        expect(mockDb.insert).toHaveBeenCalledTimes(2);
        expect(mockDb.values).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({
            outboxId: 'out-1',
            webhookId: 'wh-1',
            eventType: 'sales_order.created',
            status: 'pending',
            attemptCount: 0,
          }),
        );
        expect(mockDb.values).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({
            outboxId: 'out-1',
            webhookId: 'wh-2',
            eventType: 'sales_order.created',
            status: 'pending',
            attemptCount: 0,
          }),
        );

        expect(mockDeliveryQueue.add).toHaveBeenCalledTimes(2);
        const firstJobId = mockDeliveryQueue.add.mock.calls[0][2].jobId;
        const secondJobId = mockDeliveryQueue.add.mock.calls[1][2].jobId;
        expect(firstJobId).toBeTruthy();
        expect(secondJobId).toBeTruthy();
        expect(firstJobId).not.toBe(secondJobId);

        expect(mockDeliveryQueue.add).toHaveBeenCalledWith(
          'deliver-webhook',
          expect.objectContaining({ webhookId: 'wh-1', outboxId: 'out-1' }),
          expect.objectContaining({
            attempts: 5,
            backoff: { type: 'exponential', delay: 1000 },
          }),
        );

        expect(mockDb.set).toHaveBeenLastCalledWith({
          processedAt: expect.any(Date),
          lockedUntil: null,
          lastError: null,
        });
      });

      it('isolates subscriber B failure from subscriber A (retrying B never re-calls A)', async () => {
        mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
        const fetchSpy = vi
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            text: async () => 'OK-A',
          } as unknown as Response)
          .mockResolvedValueOnce({
            ok: false,
            status: 500,
            text: async () => 'ERR-B',
          } as unknown as Response)
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            text: async () => 'OK-B-RETRY',
          } as unknown as Response);

        const mockDeliveryQueue = { add: vi.fn().mockResolvedValue(true) } as any;
        await processEvent(
          createJob('sales_order.created', { orderNumber: 'SO-ISO' }),
          mockDb,
          mockDeliveryQueue,
        );

        const jobA = {
          data: mockDeliveryQueue.add.mock.calls[0][1],
          attemptsMade: 0,
          opts: { attempts: 5 },
        } as unknown as Job<any>;
        const jobB = {
          data: mockDeliveryQueue.add.mock.calls[1][1],
          attemptsMade: 0,
          opts: { attempts: 5 },
        } as unknown as Job<any>;

        // Deliver A -> succeeds (1st fetch)
        mockDb._nextWebhookIdx = 0;
        await deliverWebhook(jobA, mockDb);

        // Deliver B -> fails 500 (2nd fetch)
        mockDb._nextWebhookIdx = 1;
        await expect(deliverWebhook(jobB, mockDb)).rejects.toThrow(
          'Webhook wh-2 returned status 500',
        );

        // Retry ONLY B -> succeeds (3rd fetch); A is never called again
        mockDb._nextWebhookIdx = 1;
        await deliverWebhook({ ...jobB, attemptsMade: 1 } as unknown as Job<any>, mockDb);

        expect(fetchSpy).toHaveBeenCalledTimes(3);
        expect(fetchSpy.mock.calls[0][0]).toBe('https://webhook.site/1');
        expect(fetchSpy.mock.calls[1][0]).toBe('https://webhook.site/2');
        expect(fetchSpy.mock.calls[2][0]).toBe('https://webhook.site/2');
        fetchSpy.mockRestore();
      });
    });

    describe('Inline fallback & legacy compatibility (when deliveryQueue omitted)', () => {
      let fetchSpy: any;

      beforeEach(() => {
        mockDnsLookup.mockReset();
        mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

        fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
          ok: true,
          status: 200,
          text: async () => 'ok',
        } as unknown as Response);
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it('should dispatch to all active webhooks subscribed to exact event and wildcard', async () => {
        const job = createJob('sales_order.created', { orderId: 'SO-1' });
        await processEvent(job, mockDb);

        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(fetchSpy).toHaveBeenCalledWith(
          'https://webhook.site/1',
          expect.objectContaining({
            method: 'POST',
            headers: expect.objectContaining({
              'Content-Type': 'application/json',
              'Accept-Encoding': 'identity',
              'webhook-id': expect.any(String),
              'webhook-timestamp': expect.any(String),
              'webhook-signature': expect.stringMatching(/^v1,/),
              'x-herobm-signature': expect.any(String),
              'x-herobm-event-type': 'sales_order.created',
              'User-Agent': 'HeroBM-Webhook/1.2.5',
            }),
            body: expect.any(String),
          }),
        );

        expect(fetchSpy).toHaveBeenCalledWith('https://webhook.site/2', expect.any(Object));
        expect(mockDb.set).toHaveBeenLastCalledWith({
          processedAt: expect.any(Date),
          lockedUntil: null,
          lastError: null,
        });
      });

      it('should decrypt encrypted webhook secret and produce valid legacy & Standard Webhooks signatures', async () => {
        const rawSecret = 'whsec_secure_production_secret_999';
        process.env.ENCRYPTION_KEY = 'test-encryption-key-for-worker-suite';
        const encKey = deriveEncryptionKey(process.env.ENCRYPTION_KEY);
        const encryptedSecret = encrypt(rawSecret, encKey);

        webhooksList = [
          {
            webhookId: 'wh-enc',
            targetUrl: 'https://webhook.site/secure',
            secretKey: encryptedSecret,
            isActive: true,
            eventTypes: ['sales_order.created'],
          },
        ];

        const job = createJob('sales_order.created', { orderId: 'SO-1' });
        await processEvent(job, mockDb);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const callArgs = fetchSpy.mock.calls[0];
        const requestBody = callArgs[1].body;
        const headers = callArgs[1].headers;

        const expectedLegacy = crypto
          .createHmac('sha256', rawSecret)
          .update(requestBody)
          .digest('hex');
        expect(headers['x-herobm-signature']).toBe(expectedLegacy);

        const expectedStandard = computeStandardWebhookSignatures(
          headers['webhook-id'],
          headers['webhook-timestamp'],
          requestBody,
          [rawSecret],
        );
        expect(headers['webhook-signature']).toBe(expectedStandard);
      });

      it('should attempt all webhooks and throw on HTTP 500 errors', async () => {
        fetchSpy.mockResolvedValueOnce({
          ok: false,
          status: 500,
          text: async () => 'Server Error',
        } as unknown as Response);
        const job = createJob('sales_order.created', { orderId: 'SO-1' });

        await expect(processEvent(job, mockDb)).rejects.toThrow(
          'Webhook dispatch failed: Webhook dispatch failed: Webhook wh-1 returned status 500',
        );

        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(mockDb.set).toHaveBeenLastCalledWith({
          lastError: expect.stringContaining('Webhook dispatch failed'),
          lockedUntil: null,
        });
      });

      it('should attempt all webhooks and throw on network errors', async () => {
        fetchSpy.mockRejectedValueOnce(new Error('ECONNREFUSED'));
        const job = createJob('sales_order.created', { orderId: 'SO-1' });

        await expect(processEvent(job, mockDb)).rejects.toThrow(
          'Webhook dispatch failed: Webhook dispatch failed: Webhook wh-1 error: ECONNREFUSED',
        );

        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(mockDb.set).toHaveBeenLastCalledWith({
          lastError: expect.stringContaining('Webhook dispatch failed'),
          lockedUntil: null,
        });
      });

      it('should NOT dispatch if no webhooks match the query', async () => {
        webhooksList = [];
        const job = createJob('sales_order.created', { orderId: 'SO-1' });
        await processEvent(job, mockDb);

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(mockDb.update).toHaveBeenCalledTimes(1);
        expect(mockDb.set).toHaveBeenCalledWith({
          processedAt: expect.any(Date),
          lockedUntil: null,
          lastError: null,
        });
      });

      it('should group OR event pattern predicates inside AND(isActive=true, (...)) and include entity wildcard', async () => {
        webhooksList = [];
        const job = createJob('sales_order.status_changed', { orderId: 'SO-2' });
        await processEvent(job, mockDb);

        const whereClause = mockDb.where.mock.calls[0][0];
        const query = new PgDialect().sqlToQuery(whereClause);

        expect(query.sql).toMatch(
          /\((?:"herobm_core"\.)?"webhooks"\."is_active"\s*=\s*\$1\s+and\s+\(.*\bor\b.*\)\)/i,
        );
        expect(query.params).toContain(true);
        expect(query.params).toContain('["*"]');
        expect(query.params).toContain('["sales_order.status_changed"]');
        expect(query.params).toContain('["sales_order.*"]');
        expect(query.params).not.toContain('["purchase_order.*"]');
      });

      it('includes bidirectional canonical and legacy aliases in SQL @> pattern matching', async () => {
        webhooksList = [];
        await processEvent(
          createJob('payment.payment_allocated', { allocationId: 'alloc-1' }),
          mockDb,
        );

        const paymentQuery = new PgDialect().sqlToQuery(mockDb.where.mock.calls[0][0]);
        expect(paymentQuery.params).toContain('["*"]');
        expect(paymentQuery.params).toContain('["payment.payment_allocated"]');
        expect(paymentQuery.params).toContain('["payment.*"]');
        expect(paymentQuery.params).toContain('["payment.allocated"]');

        mockDb.where.mockClear();
        await processEvent(
          createJob('warehouse.receipt_created', { goodsReceivedId: 'gr-1' }),
          mockDb,
        );

        const receiptQuery = new PgDialect().sqlToQuery(mockDb.where.mock.calls[0][0]);
        expect(receiptQuery.params).toContain('["warehouse.receipt_created"]');
        expect(receiptQuery.params).toContain('["warehouse.*"]');
        expect(receiptQuery.params).toContain('["goods_received.created"]');
        expect(receiptQuery.params).toContain('["goods_received.*"]');

        mockDb.where.mockClear();
        await processEvent(
          createJob('goods_received.matched', { goodsReceivedId: 'gr-2' }),
          mockDb,
        );

        const canonicalReceiptQuery = new PgDialect().sqlToQuery(mockDb.where.mock.calls[0][0]);
        expect(canonicalReceiptQuery.params).toContain('["goods_received.matched"]');
        expect(canonicalReceiptQuery.params).toContain('["goods_received.*"]');
        expect(canonicalReceiptQuery.params).toContain('["warehouse.receipt_matched"]');
        expect(canonicalReceiptQuery.params).toContain('["warehouse.*"]');
      });

      it('should reject webhook host resolving to a private IP via DNS lookup (SSRF protection)', async () => {
        mockDnsLookup.mockResolvedValueOnce([
          { address: '169.254.169.254', family: 4 },
        ]);
        webhooksList = [
          {
            webhookId: 'wh-ssrf',
            targetUrl: 'https://metadata.example.com/hook',
            secretKey: 'secret-123',
            isActive: true,
            eventTypes: ['sales_order.*'],
          },
        ];

        const job = createJob('sales_order.created', { orderId: 'SO-ssrf' });
        await expect(processEvent(job, mockDb)).rejects.toThrow(
          'resolved to private IP',
        );
        expect(fetchSpy).not.toHaveBeenCalled();
      });
    });
  });

  describe('deliverWebhook (Stage 2 Standard Webhooks, Rotation & Delivery Tracking)', () => {
    let mockDb: any;
    let webhookRow: any;
    let fetchSpy: any;

    beforeEach(() => {
      mockDnsLookup.mockReset();
      mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
      webhookRow = {
        webhookId: 'wh-rot',
        targetUrl: 'https://webhook.site/rot',
        secretKey: 'whsec_new_secret',
        previousSecretKey: 'whsec_old_secret',
        previousSecretExpiresAt: new Date(Date.now() + 3600_000),
        isActive: true,
      };
      mockDb = {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockImplementation(() => Promise.resolve(webhookRow ? [webhookRow] : [])),
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
      };
      fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 202,
        text: async () => 'x'.repeat(1500),
      } as unknown as Response);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('emits dual v1,<new> v1,<old> signatures during active rotation grace window and persists truncated snippet & latency', async () => {
      const job = {
        data: {
          deliveryId: 'del-rot-1',
          webhookId: 'wh-rot',
          outboxId: 'out-rot-1',
          eventType: 'sales_order.created',
          entityId: 'so-1',
          entityType: 'sales_order',
          entityDisplayName: 'SO-1',
          createdOn: '2026-11-29T12:00:00Z',
          payload: { orderNumber: 'SO-1' },
        },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as unknown as Job<any>;

      await deliverWebhook(job, mockDb);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const callArgs = fetchSpy.mock.calls[0];
      const headers = callArgs[1].headers;
      const body = callArgs[1].body;

      const sigTokens = headers['webhook-signature'].split(' ');
      expect(sigTokens).toHaveLength(2);
      expect(sigTokens[0]).toBe(
        computeStandardWebhookSignatures(
          'del-rot-1',
          headers['webhook-timestamp'],
          body,
          ['whsec_new_secret'],
        ),
      );
      expect(sigTokens[1]).toBe(
        computeStandardWebhookSignatures(
          'del-rot-1',
          headers['webhook-timestamp'],
          body,
          ['whsec_old_secret'],
        ),
      );

      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'succeeded',
          attemptCount: 1,
          httpStatus: 202,
          latencyMs: expect.any(Number),
          responseSnippet: 'x'.repeat(1000),
          deliveredAt: expect.any(Date),
          lastError: null,
        }),
      );
    });

    it('omits previousSecretKey signature once previousSecretExpiresAt has expired', async () => {
      webhookRow.previousSecretExpiresAt = new Date(Date.now() - 60_000);

      const job = {
        data: {
          deliveryId: 'del-exp-1',
          webhookId: 'wh-rot',
          outboxId: 'out-exp-1',
          eventType: 'sales_order.created',
          entityId: 'so-1',
          entityType: 'sales_order',
          createdOn: '2026-11-29T12:00:00Z',
          payload: {},
        },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as unknown as Job<any>;

      await deliverWebhook(job, mockDb);

      const headers = fetchSpy.mock.calls[0][1].headers;
      expect(headers['webhook-signature'].split(' ')).toHaveLength(1);
    });

    it('marks delivery as dead_letter on final failed attempt', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 502,
        text: async () => 'Bad Gateway',
      } as unknown as Response);

      const job = {
        data: {
          deliveryId: 'del-dlq-1',
          webhookId: 'wh-rot',
          outboxId: 'out-dlq-1',
          eventType: 'sales_order.created',
          entityId: 'so-1',
          entityType: 'sales_order',
          createdOn: '2026-11-29T12:00:00Z',
          payload: {},
        },
        attemptsMade: 4,
        opts: { attempts: 5 },
      } as unknown as Job<any>;

      await expect(deliverWebhook(job, mockDb)).rejects.toThrow(
        'Webhook dispatch failed: Webhook wh-rot returned status 502',
      );

      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'dead_letter',
          attemptCount: 5,
          httpStatus: 502,
          responseSnippet: 'Bad Gateway',
          lastError: 'Webhook wh-rot returned status 502',
        }),
      );
    });

    it('aborts gracefully without HTTP fetch when webhook is inactive or deleted', async () => {
      webhookRow.isActive = false;
      const job = {
        data: {
          deliveryId: 'del-inact',
          webhookId: 'wh-rot',
          outboxId: 'out-1',
          eventType: 'sales_order.created',
          entityId: 'so-1',
          entityType: 'sales_order',
          createdOn: '2026-11-29T12:00:00Z',
          payload: {},
        },
        attemptsMade: 0,
        opts: { attempts: 5 },
      } as unknown as Job<any>;

      await deliverWebhook(job, mockDb);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'failed',
          lastError: 'Webhook missing or inactive',
        }),
      );
    });
  });
});
