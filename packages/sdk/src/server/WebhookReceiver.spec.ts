import { WebhookReceiver, WebhookReceiverError, HeroEvent } from './WebhookReceiver';
import * as crypto from 'crypto';

describe('WebhookReceiver', () => {
  const SECRET = 'test_secret_key_123'; // TEST_CREDENTIAL
  let receiver: WebhookReceiver;

  beforeEach(() => {
    receiver = new WebhookReceiver({ secret: SECRET });
  });

  const generateSignature = (payload: string | Buffer) => {
    return crypto
      .createHmac('sha256', SECRET)
      .update(payload)
      .digest('hex');
  };

  describe('verifySignature', () => {
    it('should return true for a valid signature and raw string payload', () => {
      const payload = JSON.stringify({ hello: 'world' });
      const signature = generateSignature(payload);
      expect(receiver.verifySignature(payload, signature)).toBe(true);
    });

    it('should return true for a valid signature and Buffer payload', () => {
      const payload = Buffer.from(JSON.stringify({ hello: 'world' }));
      const signature = generateSignature(payload);
      expect(receiver.verifySignature(payload, signature)).toBe(true);
    });

    it('should return false for an invalid signature of same or different length without throwing RangeError', () => {
      const payload = JSON.stringify({ hello: 'world' });
      const valid = generateSignature(payload);
      const wrongFirstChar = (valid[0] === 'a' ? 'b' : 'a') + valid.slice(1);
      const wrongLastChar = valid.slice(0, -1) + (valid.slice(-1) === 'a' ? 'b' : 'a');

      expect(receiver.verifySignature(payload, 'short')).toBe(false);
      expect(receiver.verifySignature(payload, valid + 'extra')).toBe(false);
      expect(receiver.verifySignature(payload, wrongFirstChar)).toBe(false);
      expect(receiver.verifySignature(payload, wrongLastChar)).toBe(false);
      expect(receiver.verifySignature(payload, 'ü'.repeat(32))).toBe(false);
      expect(receiver.verifySignature(payload, '')).toBe(false);
    });
  });

  describe('expressMiddleware', () => {
    let mockReq: any;
    let mockRes: any;

    beforeEach(() => {
      mockReq = {
        headers: {},
        body: null,
      };
      mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };
    });

    it('should return 401 if x-herobm-signature header is missing', async () => {
      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Missing or invalid signature header' });
    });

    it('should return 500 if req.body is not a Buffer', async () => {
      mockReq.headers['x-herobm-signature'] = 'any_signature';
      mockReq.body = { parsed: 'json' }; // Not a buffer

      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);
      
      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Server misconfiguration. Expected raw buffer body.' });
    });

    it('should return 401 if signature verification fails', async () => {
      mockReq.headers['x-herobm-signature'] = 'wrong_signature';
      mockReq.body = Buffer.from(JSON.stringify({ hello: 'world' }));

      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Signature verification failed' });
    });

    it('should return 400 if the payload is missing eventType', async () => {
      const invalidEvent = { eventId: '123' }; // missing eventType
      const rawPayload = Buffer.from(JSON.stringify(invalidEvent));
      
      mockReq.headers['x-herobm-signature'] = generateSignature(rawPayload);
      mockReq.body = rawPayload;

      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({ error: 'Missing eventType' });
    });

    it('should trigger registered handlers and return 200 on success', async () => {
      const validEvent: HeroEvent = {
        eventId: 'evt_123',
        eventType: 'sales_order.created',
        entityId: 'so_123',
        entityType: 'sales_order',
        timestamp: new Date().toISOString(),
        payload: { test: true }
      };
      
      const rawPayload = Buffer.from(JSON.stringify(validEvent));
      mockReq.headers['x-herobm-signature'] = generateSignature(rawPayload);
      mockReq.body = rawPayload;

      const handlerMock = jest.fn();
      const wildcardMock = jest.fn();
      
      receiver.on('sales_order.created', handlerMock);
      receiver.on('*', wildcardMock);

      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);

      expect(handlerMock).toHaveBeenCalledTimes(1);
      expect(handlerMock).toHaveBeenCalledWith(validEvent);
      
      expect(wildcardMock).toHaveBeenCalledTimes(1);
      expect(wildcardMock).toHaveBeenCalledWith(validEvent);

      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({ received: true });
    });

    it('should match entity wildcard handlers (<entity>.*) and preserve entityDisplayName', async () => {
      const validEvent: HeroEvent = {
        eventId: 'evt_wild_1',
        eventType: 'sales_order.status_changed',
        entityId: 'so_456',
        entityType: 'sales_order',
        entityDisplayName: 'SO-2026-00456',
        timestamp: new Date().toISOString(),
        payload: { newState: 'confirmed' },
      };

      const rawPayload = Buffer.from(JSON.stringify(validEvent));
      mockReq.headers['x-herobm-signature'] = generateSignature(rawPayload);
      mockReq.body = rawPayload;

      const salesWildcardMock = jest.fn();
      const purchaseWildcardMock = jest.fn();

      receiver.on('sales_order.*', salesWildcardMock);
      receiver.on('purchase_order.*', purchaseWildcardMock);

      const middleware = receiver.expressMiddleware();
      await middleware(mockReq, mockRes);

      expect(salesWildcardMock).toHaveBeenCalledTimes(1);
      expect(salesWildcardMock).toHaveBeenCalledWith(
        expect.objectContaining({ entityDisplayName: 'SO-2026-00456' }),
      );
      expect(purchaseWildcardMock).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(200);
    });
  });

  describe('handleRaw and handleWebRequest', () => {
    it('handleRaw verifies signature, parses payload, dispatches wildcard handlers, and returns event', async () => {
      const event: HeroEvent = {
        eventId: 'evt_raw_1',
        eventType: 'external.crm_lead_captured',
        entityId: 'lead_1',
        entityType: 'external_event',
        entityDisplayName: 'Lead #1042',
        timestamp: new Date().toISOString(),
        payload: { leadId: 'lead_1' },
      };
      const rawBody = JSON.stringify(event);
      const signature = generateSignature(rawBody);
      const externalHandler = jest.fn();
      receiver.on('external.*', externalHandler);

      const parsed = await receiver.handleRaw({ rawBody, signature });
      expect(parsed).toEqual(event);
      expect(externalHandler).toHaveBeenCalledWith(event);
    });

    it('handleRaw throws WebhookReceiverError on invalid signature or invalid JSON', async () => {
      await expect(
        receiver.handleRaw({ rawBody: '{}', signature: 'bad' }),
      ).rejects.toThrow(WebhookReceiverError);

      const badJson = '{not-json';
      await expect(
        receiver.handleRaw({
          rawBody: badJson,
          signature: generateSignature(badJson),
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('handleWebRequest handles Web Standard Request and returns 200 or 401 Response', async () => {
      const event: HeroEvent = {
        eventId: 'evt_web_1',
        eventType: 'payment.payment_allocated',
        entityId: 'pay_1',
        entityType: 'payment',
        entityDisplayName: 'PAY-001',
        timestamp: new Date().toISOString(),
        payload: { amount: '100.00' },
      };
      const rawBody = JSON.stringify(event);
      const handler = jest.fn();
      receiver.on('payment.*', handler);

      const validReq = new Request('https://example.com/webhooks', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-herobm-signature': generateSignature(rawBody),
        },
        body: rawBody,
      });

      const okRes = await receiver.handleWebRequest(validReq);
      expect(okRes.status).toBe(200);
      await expect(okRes.json()).resolves.toEqual({ received: true });
      expect(handler).toHaveBeenCalledWith(event);

      const badReq = new Request('https://example.com/webhooks', {
        method: 'POST',
        headers: { 'x-herobm-signature': 'wrong_len' },
        body: rawBody,
      });
      const unauthRes = await receiver.handleWebRequest(badReq);
      expect(unauthRes.status).toBe(401);
      await expect(unauthRes.json()).resolves.toEqual({
        error: 'Signature verification failed',
      });
    });
  });

  describe('Standard Webhooks, Replay Protection & Dual-Secret Rotation', () => {
    const OLD_SECRET = 'whsec_old_rotation_secret';
    const NEW_SECRET = 'whsec_new_rotation_secret';

    const signStandard = (
      webhookId: string,
      timestampSec: number,
      rawBody: string,
      secrets: string[],
    ) => {
      const signedContent = `${webhookId}.${timestampSec}.${rawBody}`;
      return secrets
        .map(
          (s) =>
            `v1,${crypto.createHmac('sha256', s).update(signedContent).digest('base64')}`,
        )
        .join(' ');
    };

    it('verifies Standard Webhooks headers via handleRaw, handleWebRequest, and expressMiddleware', async () => {
      const stdReceiver = new WebhookReceiver({
        secret: NEW_SECRET,
        toleranceSeconds: 300,
        requireTimestamp: true,
      });

      const received: Array<{ orderNumber?: string }> = [];
      stdReceiver.on('sales_order.created', (event) => {
        received.push({ orderNumber: event.payload.orderNumber });
      });

      const event: HeroEvent<{ orderNumber: string }> = {
        eventId: 'evt_std_1',
        eventType: 'sales_order.created',
        entityId: 'so_std_1',
        entityType: 'sales_order',
        timestamp: new Date().toISOString(),
        payload: { orderNumber: 'SO-STD-001' },
      };
      const rawBody = JSON.stringify(event);
      const webhookId = 'del_std_1';
      const ts = Math.floor(Date.now() / 1000);
      const sig = signStandard(webhookId, ts, rawBody, [NEW_SECRET]);

      const parsed = await stdReceiver.handleRaw({
        rawBody,
        headers: {
          'webhook-id': webhookId,
          'webhook-timestamp': String(ts),
          'webhook-signature': sig,
        },
      });
      expect(parsed.eventId).toBe('evt_std_1');
      expect(received[0]).toEqual({ orderNumber: 'SO-STD-001' });

      const webReq = new Request('https://example.com/webhooks', {
        method: 'POST',
        headers: {
          'webhook-id': webhookId,
          'webhook-timestamp': String(ts),
          'webhook-signature': sig,
        },
        body: rawBody,
      });
      const webRes = await stdReceiver.handleWebRequest(webReq);
      expect(webRes.status).toBe(200);

      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };
      await stdReceiver.expressMiddleware()(
        {
          headers: {
            'webhook-id': webhookId,
            'webhook-timestamp': String(ts),
            'webhook-signature': sig,
          },
          body: Buffer.from(rawBody),
        },
        mockRes,
      );
      expect(mockRes.status).toHaveBeenCalledWith(200);
    });

    it('rejects expired or far-future timestamps outside toleranceSeconds (>300s replay protection)', async () => {
      const stdReceiver = new WebhookReceiver({
        secret: NEW_SECRET,
        toleranceSeconds: 300,
      });
      const rawBody = JSON.stringify({ eventType: 'sales_order.created', payload: {} });
      const expiredTs = Math.floor(Date.now() / 1000) - 301;
      const futureTs = Math.floor(Date.now() / 1000) + 301;

      await expect(
        stdReceiver.handleRaw({
          rawBody,
          headers: {
            'webhook-id': 'del_old',
            'webhook-timestamp': String(expiredTs),
            'webhook-signature': signStandard('del_old', expiredTs, rawBody, [NEW_SECRET]),
          },
        }),
      ).rejects.toMatchObject({ statusCode: 401 });

      await expect(
        stdReceiver.handleRaw({
          rawBody,
          headers: {
            'webhook-id': 'del_fut',
            'webhook-timestamp': String(futureTs),
            'webhook-signature': signStandard('del_fut', futureTs, rawBody, [NEW_SECRET]),
          },
        }),
      ).rejects.toMatchObject({ statusCode: 401 });
    });

    it('verifies space-delimited dual signatures during secret rotation', async () => {
      const receiverWithOldSecretOnly = new WebhookReceiver({
        secret: OLD_SECRET,
      });
      const receiverWithBoth = new WebhookReceiver({
        secret: NEW_SECRET,
        previousSecret: OLD_SECRET,
      });

      const rawBody = JSON.stringify({
        eventId: 'evt_rot_1',
        eventType: 'sales_order.created',
        entityId: 'so_1',
        entityType: 'sales_order',
        timestamp: new Date().toISOString(),
        payload: { orderNumber: 'SO-ROT' },
      });
      const ts = Math.floor(Date.now() / 1000);
      const dualSig = signStandard('del_rot', ts, rawBody, [NEW_SECRET, OLD_SECRET]);

      await expect(
        receiverWithOldSecretOnly.handleRaw({
          rawBody,
          headers: {
            'webhook-id': 'del_rot',
            'webhook-timestamp': String(ts),
            'webhook-signature': dualSig,
          },
        }),
      ).resolves.toMatchObject({ eventId: 'evt_rot_1' });

      const singleOldSig = signStandard('del_rot_2', ts, rawBody, [OLD_SECRET]);
      await expect(
        receiverWithBoth.handleRaw({
          rawBody,
          headers: {
            'webhook-id': 'del_rot_2',
            'webhook-timestamp': String(ts),
            'webhook-signature': singleOldSig,
          },
        }),
      ).resolves.toMatchObject({ eventId: 'evt_rot_1' });
    });

    it('rejects legacy x-herobm-signature-only requests when requireTimestamp is true', async () => {
      const strictReceiver = new WebhookReceiver({
        secret: SECRET,
        requireTimestamp: true,
      });
      const rawBody = JSON.stringify({ eventType: 'sales_order.created', payload: {} });

      await expect(
        strictReceiver.handleRaw({
          rawBody,
          signature: generateSignature(rawBody),
        }),
      ).rejects.toMatchObject({ statusCode: 401 });

      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };
      await strictReceiver.expressMiddleware()(
        {
          headers: { 'x-herobm-signature': generateSignature(rawBody) },
          body: Buffer.from(rawBody),
        },
        mockRes,
      );
      expect(mockRes.status).toHaveBeenCalledWith(401);
    });
  });

  describe('Bidirectional canonical <-> legacy webhook event aliases (ADV-297)', () => {
    it('matches payment.allocated <-> payment.payment_allocated in both directions', async () => {
      const canonicalSubHandler = jest.fn();
      const legacySubHandler = jest.fn();

      receiver.on('payment.allocated', canonicalSubHandler);
      receiver.on('payment.payment_allocated', legacySubHandler);

      const legacyPayload: HeroEvent = {
        eventId: 'evt_alias_1',
        eventType: 'payment.payment_allocated',
        entityId: 'pay_1',
        entityType: 'payment',
        timestamp: new Date().toISOString(),
        payload: { amount: '25.00' },
      };
      const rawLegacy = JSON.stringify(legacyPayload);
      await receiver.handleRaw({ rawBody: rawLegacy, signature: generateSignature(rawLegacy) });

      expect(canonicalSubHandler).toHaveBeenCalledTimes(1);
      expect(legacySubHandler).toHaveBeenCalledTimes(1);

      const canonicalPayload: HeroEvent = {
        ...legacyPayload,
        eventId: 'evt_alias_2',
        eventType: 'payment.allocated',
      };
      const rawCanonical = JSON.stringify(canonicalPayload);
      await receiver.handleRaw({ rawBody: rawCanonical, signature: generateSignature(rawCanonical) });

      expect(canonicalSubHandler).toHaveBeenCalledTimes(2);
      expect(legacySubHandler).toHaveBeenCalledTimes(2);
    });

    it('matches goods_received.created <-> warehouse.receipt_created and goods_received.* wildcards without leaking unrelated warehouse events', async () => {
      const exactCanonicalHandler = jest.fn();
      const exactLegacyHandler = jest.fn();
      const goodsWildcardHandler = jest.fn();

      receiver.on('goods_received.created', exactCanonicalHandler);
      receiver.on('warehouse.receipt_created', exactLegacyHandler);
      receiver.on('goods_received.*', goodsWildcardHandler);

      const receiptEvent: HeroEvent = {
        eventId: 'evt_gr_1',
        eventType: 'warehouse.receipt_created',
        entityId: 'gr_1',
        entityType: 'goods_received',
        timestamp: new Date().toISOString(),
        payload: { receiptNumber: 'GRN-001' },
      };
      const rawReceipt = JSON.stringify(receiptEvent);
      await receiver.handleRaw({ rawBody: rawReceipt, signature: generateSignature(rawReceipt) });

      expect(exactCanonicalHandler).toHaveBeenCalledTimes(1);
      expect(exactLegacyHandler).toHaveBeenCalledTimes(1);
      expect(goodsWildcardHandler).toHaveBeenCalledTimes(1);

      const canonicalReceiptEvent: HeroEvent = {
        ...receiptEvent,
        eventId: 'evt_gr_2',
        eventType: 'goods_received.created',
      };
      const rawCanonicalReceipt = JSON.stringify(canonicalReceiptEvent);
      await receiver.handleRaw({
        rawBody: rawCanonicalReceipt,
        signature: generateSignature(rawCanonicalReceipt),
      });

      expect(exactCanonicalHandler).toHaveBeenCalledTimes(2);
      expect(exactLegacyHandler).toHaveBeenCalledTimes(2);
      expect(goodsWildcardHandler).toHaveBeenCalledTimes(2);

      // Unrelated warehouse.* event must NOT match goods_received.*
      const shipmentEvent: HeroEvent = {
        eventId: 'evt_ship_1',
        eventType: 'warehouse.shipment_dispatched',
        entityId: 'ship_1',
        entityType: 'shipment',
        timestamp: new Date().toISOString(),
        payload: {},
      };
      const rawShipment = JSON.stringify(shipmentEvent);
      await receiver.handleRaw({ rawBody: rawShipment, signature: generateSignature(rawShipment) });

      expect(goodsWildcardHandler).toHaveBeenCalledTimes(2);
    });
  });
});
