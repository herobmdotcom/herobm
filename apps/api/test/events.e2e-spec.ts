import { apiKeys, outbox, webhooks } from '@herobm/db-schema';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { WebhookReceiver } from '../../../packages/sdk/src/server/WebhookReceiver';
import { processEvent } from '../../worker/src/relay.service';
import { AppModule } from '../src/app.module';
import { DRIZZLE, DrizzleDB } from '../src/drizzle/drizzle.module';

describe('Events (e2e)', () => {
  let app: INestApplication;
  let db: DrizzleDB;
  let server: any;
  const rawKey = 'super-secret-events-key-' + Date.now();
  let webhookSecret: string;
  let expressApp: any;
  let expressServer: any;
  let receivedPayload: any = null;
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
        name: 'Events Test Key',
        keyHash,
        prefix: rawKey.substring(0, 4),
        role: 'admin',
        isActive: true,
        createdBy: 'test',
      })
      .returning({ apiKeyId: apiKeys.apiKeyId });
    createdApiKeyId = insertedKey?.apiKeyId;

    // Create a webhook subscription for testing
    const res = await request(server)
      .post('/api/webhooks')
      .set('x-api-key', rawKey)
      .send({
        targetUrl: 'http://127.0.0.1:4005/webhook', // Dummy test server
        eventTypes: ['external.test_event'],
      });

    webhookSecret = res.body.secretKey;
    createdWebhookId = res.body.webhookId;

    // Start a mock Express server to receive the webhook using the new SDK
    expressApp = express();
    const receiver = new WebhookReceiver({ secret: webhookSecret });

    receiver.on('external.test_event', (payload) => {
      receivedPayload = payload;
    });

    expressApp.post(
      '/webhook',
      express.raw({ type: 'application/json' }),
      receiver.expressMiddleware(),
    );
    expressServer = expressApp.listen(4005);
  });

  afterAll(async () => {
    expressServer?.close();
    if (db) {
      if (createdWebhookId) {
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

  it('should publish an event and dispatch it to WebhookReceiver', async () => {
    // 1. Publish Event via API
    const res = await request(server)
      .post('/api/events/publish')
      .set('x-api-key', rawKey)
      .send({
        type: 'external.test_event',
        payload: { message: 'hello world' },
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.outboxId).toBeDefined();
    createdOutboxId = res.body.outboxId;

    // 2. Read from Outbox
    const events = await db
      .select()
      .from(outbox)
      .where(eq(outbox.outboxId, res.body.outboxId));
    expect(events.length).toBe(1);

    const mockJob = {
      data: {
        eventId: events[0].outboxId,
        type: events[0].eventType,
        entityId: events[0].entityId,
        entityType: events[0].entityType,
        createdOn: events[0].createdOn,
        payload: events[0].payload,
      },
    };

    await processEvent(mockJob as any, db);

    // Give the async fetch inside processEvent a tiny moment to complete and hit our Express server
    await new Promise((resolve) => setTimeout(resolve, 500));

    // 4. Verify WebhookReceiver successfully handled it
    expect(receivedPayload).toBeDefined();
    expect(receivedPayload.payload.message).toBe('hello world');
  });
});
