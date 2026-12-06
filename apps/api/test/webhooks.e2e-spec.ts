import {
  apiKeys,
  outbox,
  webhookDeliveries,
  webhooks,
} from '@herobm/db-schema';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DRIZZLE, DrizzleDB } from '../src/drizzle/drizzle.module';

describe('Webhooks & API Keys (e2e)', () => {
  let app: INestApplication;
  let db: DrizzleDB;

  let server: any;
  const rawKey = 'super-secret-test-key-' + Date.now();
  let createdApiKeyId: string | undefined;
  let createdWebhookId: string | undefined;
  let createdOutboxId: string | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    db = app.get<DrizzleDB>(DRIZZLE);
    server = app.getHttpServer();

    const keyHash = await bcrypt.hash(rawKey, 10);
    const [insertedKey] = await db
      .insert(apiKeys)
      .values({
        name: 'Test Key',
        keyHash,
        prefix: rawKey.substring(0, 4),
        role: 'admin',
        isActive: true,
        createdBy: 'test',
      })
      .returning({ apiKeyId: apiKeys.apiKeyId });
    createdApiKeyId = insertedKey?.apiKeyId;
  });

  afterAll(async () => {
    if (db) {
      if (createdWebhookId) {
        await db
          .delete(webhookDeliveries)
          .where(eq(webhookDeliveries.webhookId, createdWebhookId));
        await db
          .delete(webhooks)
          .where(eq(webhooks.webhookId, createdWebhookId));
      }
      if (createdOutboxId) {
        await db.delete(outbox).where(eq(outbox.outboxId, createdOutboxId));
      }
      if (createdApiKeyId) {
        await db.delete(apiKeys).where(eq(apiKeys.apiKeyId, createdApiKeyId));
      }
    }
    if (app) {
      await app.close();
    }
  });

  describe('API Keys Auth', () => {
    it('should reject without api key', () => {
      return request(server).get('/api/webhooks').expect(401);
    });

    it('should reject with invalid api key', () => {
      return request(server)
        .get('/api/webhooks')
        .set('x-api-key', 'invalid-api-key-string')
        .expect(401);
    });

    it('should accept with valid api key', () => {
      return request(server)
        .get('/api/webhooks')
        .set('x-api-key', rawKey)
        .expect(200);
    });
  });

  describe('Rate Limiting', () => {
    it('should allow more than 60 requests when using an API Key', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 65; i++) {
        const res = await request(server)
          .get('/api/webhooks')
          .set('x-api-key', rawKey);
        statuses.push(res.status);
      }
      const allPassed = statuses.every((status) => status === 200);
      expect(allPassed).toBe(true);
    });
  });

  describe('Webhooks Lifecycle, Rotation, Test Ping, Deliveries & Replay', () => {
    let webhookId: string;
    let testServer: any;
    let testPort: number;

    beforeAll(async () => {
      const receiverApp = express();
      receiverApp.post('/hook', (_req, res) => {
        res.status(200).json({ ok: true });
      });
      await new Promise<void>((resolve) => {
        testServer = receiverApp.listen(0, '127.0.0.1', () => {
          testPort = testServer.address().port;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) =>
        testServer ? testServer.close(() => resolve()) : resolve(),
      );
    });

    it('should create a webhook with description', async () => {
      const res = await request(server)
        .post('/api/webhooks')
        .set('x-api-key', rawKey)
        .send({
          targetUrl: `http://127.0.0.1:${testPort}/hook`,
          eventTypes: ['sales_order.sales_invoiced'],
          description: 'E2E Webhook',
        })
        .expect(201);

      expect(res.body).toHaveProperty('webhookId');
      expect(res.body).toHaveProperty('secretKey');
      expect(res.body.description).toBe('E2E Webhook');
      webhookId = res.body.webhookId;
      createdWebhookId = webhookId;
    });

    it('should reject invalid webhook event patterns with 400', async () => {
      await request(server)
        .post('/api/webhooks')
        .set('x-api-key', rawKey)
        .send({
          targetUrl: 'https://example.com/hook',
          eventTypes: ['order.created'],
        })
        .expect(400);
    });

    it('should list and get a single webhook with masked secret', async () => {
      const listRes = await request(server)
        .get('/api/webhooks')
        .set('x-api-key', rawKey)
        .expect(200);

      expect(Array.isArray(listRes.body)).toBe(true);
      expect(
        listRes.body.some(
          (w: { webhookId: string }) => w.webhookId === webhookId,
        ),
      ).toBe(true);

      const getRes = await request(server)
        .get(`/api/webhooks/${webhookId}`)
        .set('x-api-key', rawKey)
        .expect(200);

      expect(getRes.body.webhookId).toBe(webhookId);
      expect(getRes.body.secretKey).toMatch(/\.\.\.$/);
      expect(getRes.body.description).toBe('E2E Webhook');
    });

    it('should partially update a webhook via PATCH', async () => {
      const patchRes = await request(server)
        .patch(`/api/webhooks/${webhookId}`)
        .set('x-api-key', rawKey)
        .send({ description: 'Updated E2E Webhook' })
        .expect(200);

      expect(patchRes.body.description).toBe('Updated E2E Webhook');
    });

    it('should rotate webhook secret with grace window and send signed test ping + list/replay deliveries', async () => {
      const rotRes = await request(server)
        .post(`/api/webhooks/${webhookId}/rotate-secret`)
        .set('x-api-key', rawKey)
        .send({ graceHours: 24 })
        .expect(200);

      expect(rotRes.body.webhookId).toBe(webhookId);
      expect(rotRes.body.secretKey).toMatch(/^whsec_/);
      expect(rotRes.body.previousSecretExpiresAt).toBeTruthy();

      const testRes = await request(server)
        .post(`/api/webhooks/${webhookId}/test`)
        .set('x-api-key', rawKey)
        .send({})
        .expect(200);

      expect(testRes.body.status).toBe('succeeded');
      expect(testRes.body.httpStatus).toBe(200);
      expect(testRes.body.deliveryId).toBeTruthy();

      const deliveriesRes = await request(server)
        .get(`/api/webhooks/${webhookId}/deliveries`)
        .set('x-api-key', rawKey)
        .expect(200);

      expect(Array.isArray(deliveriesRes.body.data)).toBe(true);
      expect(
        deliveriesRes.body.data.some(
          (d: { deliveryId: string }) =>
            d.deliveryId === testRes.body.deliveryId,
        ),
      ).toBe(true);

      const replayRes = await request(server)
        .post(
          `/api/webhooks/${webhookId}/deliveries/${testRes.body.deliveryId}/replay`,
        )
        .set('x-api-key', rawKey)
        .send({ reason: 'E2E replay' })
        .expect(200);

      expect(replayRes.body.status).toBe('pending');
      expect(replayRes.body.deliveryId).toBeTruthy();
    });

    it('should delete a webhook', async () => {
      await request(server)
        .delete(`/api/webhooks/${webhookId}`)
        .set('x-api-key', rawKey)
        .expect(200);
      createdWebhookId = undefined;
    });
  });
});
