import { getSdkConfig, setSdkConfig } from './config';
import { customFetch, joinApiUrl, type SdkRequestInit } from './mutator';

describe('SDK mutator & URL normalization', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    setSdkConfig({
      baseUrl: '',
      getToken: () => null,
      getApiKey: () => null,
      onUnauthorized: () => {},
      onError: () => {},
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('joinApiUrl', () => {
    it('joins empty baseUrl with /api paths cleanly', () => {
      expect(joinApiUrl('', '/api/customers')).toBe('/api/customers');
      expect(joinApiUrl('', 'api/customers')).toBe('/api/customers');
    });

    it('collapses duplicate /api when baseUrl is /api', () => {
      expect(joinApiUrl('/api', '/api/customers')).toBe('/api/customers');
      expect(joinApiUrl('/api/', '/api/customers')).toBe('/api/customers');
    });

    it('preserves /api when baseUrl is an origin without /api', () => {
      expect(joinApiUrl('http://localhost:3001', '/api/customers')).toBe(
        'http://localhost:3001/api/customers',
      );
      expect(joinApiUrl('http://localhost:3001/', '/api/customers')).toBe(
        'http://localhost:3001/api/customers',
      );
    });

    it('collapses duplicate /api when baseUrl ends with /api', () => {
      expect(joinApiUrl('http://localhost:3001/api', '/api/customers')).toBe(
        'http://localhost:3001/api/customers',
      );
      expect(joinApiUrl('http://localhost:3001/api/', '/api/customers')).toBe(
        'http://localhost:3001/api/customers',
      );
      expect(joinApiUrl('http://localhost:3001/api', '/api?foo=1')).toBe(
        'http://localhost:3001/api?foo=1',
      );
    });

    it('does not strip /api-keys or non-prefixed paths', () => {
      expect(joinApiUrl('http://localhost:3001/api', '/api-keys')).toBe(
        'http://localhost:3001/api/api-keys',
      );
      expect(joinApiUrl('http://localhost:3001/api', '/customers')).toBe(
        'http://localhost:3001/api/customers',
      );
    });

    it('strips /api from baseUrl for prefix-excluded root routes (/llms.txt, /internal/setup/webhook)', () => {
      expect(joinApiUrl('http://localhost:3001/api', '/llms.txt')).toBe(
        'http://localhost:3001/llms.txt',
      );
      expect(joinApiUrl('http://localhost:3001/api/', '/llms.txt')).toBe(
        'http://localhost:3001/llms.txt',
      );
      expect(joinApiUrl('/api', '/llms.txt')).toBe('/llms.txt');
      expect(joinApiUrl('http://localhost:3001/api', '/llms.txt?v=1')).toBe(
        'http://localhost:3001/llms.txt?v=1',
      );
      expect(joinApiUrl('http://localhost:3001/api', '/llms.txt#intro')).toBe(
        'http://localhost:3001/llms.txt#intro',
      );
      expect(joinApiUrl('http://localhost:3001/api', '/llms.txt/sub')).toBe(
        'http://localhost:3001/llms.txt/sub',
      );
      expect(
        joinApiUrl('http://localhost:3001/api', '/internal/setup/webhook'),
      ).toBe('http://localhost:3001/internal/setup/webhook');
      expect(
        joinApiUrl(
          'http://localhost:3001/api',
          '/internal/setup/webhook?token=abc',
        ),
      ).toBe('http://localhost:3001/internal/setup/webhook?token=abc');
      expect(joinApiUrl('http://localhost:3001', '/llms.txt')).toBe(
        'http://localhost:3001/llms.txt',
      );
      expect(joinApiUrl('', '/llms.txt')).toBe('/llms.txt');
    });
  });

  describe('customFetch', () => {
    it('deduplicates /api and injects x-api-key header from getApiKey', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ data: [] }),
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      setSdkConfig({
        baseUrl: 'http://localhost:3001/api',
        getToken: () => null,
        getApiKey: () => 'hbm_sk_test123',
      });

      await customFetch('/api/sales-orders', { method: 'GET' });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, init] = fetchMock.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe('http://localhost:3001/api/sales-orders');
      const headers = init.headers as Headers;
      expect(headers.get('x-api-key')).toBe('hbm_sk_test123');
      expect(headers.get('Authorization')).toBeNull();
    });

    it('preserves explicit x-api-key header and injects Bearer token when getToken returns a JWT', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ ok: true }),
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      setSdkConfig({
        baseUrl: '',
        getToken: () => 'jwt_token_abc',
        getApiKey: () => 'hbm_sk_default',
      });

      await customFetch('/api/health', {
        method: 'GET',
        headers: { 'x-api-key': 'hbm_sk_override' },
      });

      const [calledUrl, init] = fetchMock.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe('/api/health');
      const headers = init.headers as Headers;
      expect(headers.get('Authorization')).toBe('Bearer jwt_token_abc');
      expect(headers.get('x-api-key')).toBe('hbm_sk_override');
    });

    it('merges per-call options.sdkConfig and configOverride without mutating global config and strips sdkConfig before fetch()', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ items: [] }),
      });
      global.fetch = fetchMock as unknown as typeof fetch;

      setSdkConfig({
        baseUrl: 'https://global.example.com',
        getToken: () => 'global_jwt',
        getApiKey: () => 'hbm_sk_global',
      });

      const reqInit: SdkRequestInit = {
        method: 'GET',
        sdkConfig: {
          baseUrl: 'https://instance.example.com/api',
          getToken: () => null,
          getApiKey: () => 'hbm_sk_instance',
        },
      };

      await customFetch('/api/customers', reqInit);
      await customFetch('/api/products', reqInit, {
        baseUrl: 'https://override.example.com',
        getApiKey: () => 'hbm_sk_arg_override',
      });

      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [url1, init1] = fetchMock.mock.calls[0] as [string, Record<string, unknown>];
      expect(url1).toBe('https://instance.example.com/api/customers');
      expect('sdkConfig' in init1).toBe(false);
      expect((init1.headers as Headers).get('x-api-key')).toBe('hbm_sk_instance');
      expect((init1.headers as Headers).get('Authorization')).toBeNull();

      const [url2, init2] = fetchMock.mock.calls[1] as [string, Record<string, unknown>];
      expect(url2).toBe('https://override.example.com/api/products');
      expect('sdkConfig' in init2).toBe(false);
      expect((init2.headers as Headers).get('x-api-key')).toBe('hbm_sk_arg_override');

      // Global config remains untouched
      expect(getSdkConfig().baseUrl).toBe('https://global.example.com');
      expect(getSdkConfig().getToken()).toBe('global_jwt');
      expect(getSdkConfig().getApiKey?.()).toBe('hbm_sk_global');
    });
  });
});
