import * as crypto from 'crypto';
import { getSdkConfig, setSdkConfig } from '../config';
import { HeroBM } from './HeroBM';
import { WebhookReceiver } from './WebhookReceiver';

describe('HeroBM Server SDK (ADV-291 & ADV-297)', () => {
  const originalFetch = global.fetch;
  const TEST_API_KEY = 'hbm_sk_test_1234567890'; // TEST_CREDENTIAL
  const TEST_LEGACY_KEY = 'legacy_hex_key_1234567890'; // TEST_CREDENTIAL
  const TEST_TENANT_A_KEY = 'hbm_sk_tenant_a'; // TEST_CREDENTIAL
  const TEST_TENANT_B_KEY = 'hbm_sk_tenant_b'; // TEST_CREDENTIAL
  const TEST_RESOURCE_KEY = 'hbm_sk_resource_test'; // TEST_CREDENTIAL
  const TEST_COMPAT_KEY = 'hbm_sk_compat'; // TEST_CREDENTIAL
  const TEST_WEBHOOK_SECRET = 'whsec_compat_test'; // TEST_CREDENTIAL

  beforeEach(() => {
    setSdkConfig({
      baseUrl: 'https://portal-global.example.com',
      getToken: () => 'portal_jwt_token',
      getApiKey: () => 'hbm_sk_global_portal',
      onUnauthorized: () => {},
      onError: () => {},
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('throws if apiKey is not configured when calling events.publish', async () => {
    const client = new HeroBM({ baseUrl: 'http://localhost:3001' });

    await expect(
      client.events.publish('external.ping', { ok: true }),
    ).rejects.toThrow('API Key is required to publish events.');
  });

  it('sends x-api-key header (not Authorization) to /api/events/publish', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'queued' }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new HeroBM({
      apiKey: TEST_API_KEY,
      baseUrl: 'http://localhost:3001/',
    });

    const result = await client.events.publish('external.sync', { id: 42 });

    expect(result).toEqual({ status: 'queued' });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:3001/api/events/publish',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': TEST_API_KEY,
        },
        body: JSON.stringify({
          type: 'external.sync',
          payload: { id: 42 },
        }),
      }),
    );

    const headers = mockFetch.mock.calls[0][1].headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('does not duplicate /api when baseUrl already ends with /api', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'queued' }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new HeroBM({
      apiKey: TEST_LEGACY_KEY,
      baseUrl: 'https://api.example.com/api/',
    });

    await client.events.publish('external.ping', {});

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.example.com/api/events/publish',
      expect.any(Object),
    );
  });

  it('throws descriptive error when publish returns non-OK HTTP status', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      json: async () => ({ message: 'Insufficient scope' }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new HeroBM({
      apiKey: TEST_API_KEY,
    });

    await expect(
      client.events.publish('external.sync', {}),
    ).rejects.toThrow('Failed to publish event: 403 Insufficient scope');
  });

  it('operates two concurrent HeroBM instances independently without mutating global getSdkConfig()', async () => {
    const mockFetch = jest.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = init?.headers as Headers;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            echoUrl: url,
            apiKey: headers.get('x-api-key'),
            auth: headers.get('Authorization'),
          }),
      };
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const tenantA = new HeroBM({
      baseUrl: 'https://tenant-a.example.com',
      apiKey: TEST_TENANT_A_KEY,
    });
    const tenantB = new HeroBM({
      baseUrl: 'https://tenant-b.example.com/api',
      apiKey: TEST_TENANT_B_KEY,
    });

    const [resA, resB] = await Promise.all([
      tenantA.customers.list({ limit: 5 }),
      tenantB.customers.list({ limit: 10 }),
    ]);

    expect(resA.data).toEqual({
      echoUrl: 'https://tenant-a.example.com/api/customers?limit=5',
      apiKey: TEST_TENANT_A_KEY,
      auth: null,
    });
    expect(resB.data).toEqual({
      echoUrl: 'https://tenant-b.example.com/api/customers?limit=10',
      apiKey: TEST_TENANT_B_KEY,
      auth: null,
    });

    // Global config remains untouched
    expect(getSdkConfig().baseUrl).toBe('https://portal-global.example.com');
    expect(getSdkConfig().getToken()).toBe('portal_jwt_token');
    expect(getSdkConfig().getApiKey?.()).toBe('hbm_sk_global_portal');
  });

  it('routes all typed resource clients with instance-bound baseUrl and x-api-key', async () => {
    const calls: Array<{ url: string; method: string; apiKey: string | null; auth: string | null }> = [];
    const mockFetch = jest.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const headers = init?.headers as Headers;
      calls.push({
        url,
        method: init?.method || 'GET',
        apiKey: headers.get('x-api-key'),
        auth: headers.get('Authorization'),
      });
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ ok: true }),
      };
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new HeroBM({
      baseUrl: 'https://erp.example.com',
      apiKey: TEST_RESOURCE_KEY,
    });

    await client.customers.get('cust_1');
    await client.salesOrders.list({ limit: 1 });
    await client.purchaseOrders.list({ limit: 1 });
    await client.invoices.listSales({ limit: 1 });
    await client.invoices.listPurchase({ limit: 1 });
    await client.products.list({ limit: 1 });
    await client.inventory.list({ limit: 1 });
    await client.apiKeys.list();
    await client.webhooks.list();
    await client.webhooks.get('wh_1');
    await client.webhooks.create({ targetUrl: 'https://hooks.example.com/cb', eventTypes: ['sales_order.created'] });
    await client.webhooks.update('wh_1', { isActive: false });
    await client.webhooks.test('wh_1');
    await client.webhooks.rotateSecret('wh_1', { graceHours: 12 });
    await client.webhooks.listDeliveries('wh_1');
    await client.webhooks.replayDelivery('wh_1', 'del_1');
    await client.webhooks.listEvents();
    await client.webhooks.delete('wh_1');

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://erp.example.com/api/customers/cust_1',
      'GET https://erp.example.com/api/sales-orders?limit=1',
      'GET https://erp.example.com/api/purchase-orders?limit=1',
      'GET https://erp.example.com/api/sales-invoices?limit=1',
      'GET https://erp.example.com/api/purchase-invoices?limit=1',
      'GET https://erp.example.com/api/products?limit=1',
      'GET https://erp.example.com/api/inventory?limit=1',
      'GET https://erp.example.com/api/api-keys',
      'GET https://erp.example.com/api/webhooks',
      'GET https://erp.example.com/api/webhooks/wh_1',
      'POST https://erp.example.com/api/webhooks',
      'PATCH https://erp.example.com/api/webhooks/wh_1',
      'POST https://erp.example.com/api/webhooks/wh_1/test',
      'POST https://erp.example.com/api/webhooks/wh_1/rotate-secret',
      'GET https://erp.example.com/api/webhooks/wh_1/deliveries',
      'POST https://erp.example.com/api/webhooks/wh_1/deliveries/del_1/replay',
      'GET https://erp.example.com/api/webhooks/events',
      'DELETE https://erp.example.com/api/webhooks/wh_1',
    ]);

    for (const call of calls) {
      expect(call.apiKey).toBe(TEST_RESOURCE_KEY);
      expect(call.auth).toBeNull();
    }
  });

  it('preserves all WebhookReceiver methods on client.webhooks alongside API CRUD methods', async () => {
    const client = new HeroBM({
      baseUrl: 'https://erp.example.com',
      apiKey: TEST_COMPAT_KEY,
      webhookSecret: TEST_WEBHOOK_SECRET,
    });

    expect(client.webhooks).toBeInstanceOf(WebhookReceiver);

    const received: unknown[] = [];
    client.webhooks.on('payment.allocated', (evt) => {
      received.push(evt.payload);
    });

    const rawBody = JSON.stringify({
      eventId: 'evt_1',
      eventType: 'payment.payment_allocated',
      entityId: 'pay_1',
      entityType: 'payment',
      timestamp: new Date().toISOString(),
      payload: { paymentId: 'pay_1', amount: '50.00' },
    });
    const sig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawBody).digest('hex');

    expect(client.webhooks.verifySignature(rawBody, sig)).toBe(true);
    await client.webhooks.handleRaw({ rawBody, signature: sig });
    expect(received).toEqual([{ paymentId: 'pay_1', amount: '50.00' }]);
  });
});
