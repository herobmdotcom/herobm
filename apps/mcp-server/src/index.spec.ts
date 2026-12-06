import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AxiosRequestConfig, AxiosResponse } from 'axios';
import {
  DEFAULT_HTTP_HOST,
  DEFAULT_MAX_RESPONSE_CHARS,
  HttpFetcher,
  authContextStorage,
  buildSharedStateMachinesPayload,
  buildWebhookSchemaPayload,
  createMcpHttpHandler,
  createRuntimeServer,
  executeApiCall,
  loadOpenApiSpec,
  parseRuntimeConfig,
  resolveOutgoingAuthHeaders,
  startHttpServer,
  truncateResponseText,
} from './index.js';
import { collectDocumentationTopics, readDocumentationFile } from './dev-index.js';
import { OpenApiSpec, buildToolRegistry } from './registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function firstText(res: { content: Array<{ type: string; text?: string }> }): string {
  const block = res.content[0];
  assert.equal(block.type, 'text');
  assert.equal(typeof block.text, 'string');
  return block.text!;
}

function makeFakeResponse(
  data: Buffer | string | object,
  status = 200,
  headers: Record<string, string> = { 'content-type': 'application/json' },
): AxiosResponse<ArrayBuffer> {
  const buf = Buffer.isBuffer(data)
    ? data
    : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  return {
    data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    status,
    statusText: String(status),
    headers,
    config: {} as AxiosRequestConfig,
  } as AxiosResponse<ArrayBuffer>;
}

async function invokeHttpHandler(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>,
  options: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<{ statusCode: number; headers: http.OutgoingHttpHeaders; body: string }> {
  const socket = new PassThrough();
  const req = new http.IncomingMessage(socket as never);
  req.method = options.method;
  req.url = options.url;
  const mergedHeaders: Record<string, string> = {
    host: '127.0.0.1:3100',
    ...(options.headers || {}),
  };
  req.headers = mergedHeaders;
  req.rawHeaders = Object.entries(mergedHeaders).flatMap(([k, v]) => [k, v]);

  const toBuffer = (chunk: unknown): Buffer =>
    Buffer.isBuffer(chunk)
      ? chunk
      : chunk instanceof Uint8Array
        ? Buffer.from(chunk)
        : Buffer.from(String(chunk));

  const res = new http.ServerResponse(req);
  const chunks: Buffer[] = [];
  res.write = ((chunk: unknown) => {
    chunks.push(toBuffer(chunk));
    return true;
  }) as typeof res.write;

  const done = new Promise<{ statusCode: number; headers: http.OutgoingHttpHeaders; body: string }>(
    (resolve) => {
      const origEnd = res.end.bind(res);
      res.end = ((chunk?: unknown) => {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(toBuffer(chunk));
        }
        origEnd();
        resolve({
          statusCode: res.statusCode,
          headers: res.getHeaders(),
          body: Buffer.concat(chunks).toString('utf8'),
        });
        return res;
      }) as typeof res.end;
    },
  );

  if (options.body !== undefined) {
    req.push(options.body);
  }
  req.push(null);

  await handler(req, res);
  return done;
}

const sampleSpec: OpenApiSpec = {
  openapi: '3.0.0',
  info: { title: 'HeroBM Test', version: '1.2.5' },
  paths: {
    '/api/sales-orders': {
      get: {
        operationId: 'OrdersController_findAll',
        tags: ['Sales Orders'],
        summary: 'List sales orders',
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'number' } }],
      },
      post: {
        operationId: 'OrdersController_create',
        tags: ['Sales Orders'],
        summary: 'Create sales order',
        parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { customerId: { type: 'string' } } },
            },
          },
        },
      },
    },
    '/api/sales-orders/{id}': {
      patch: {
        operationId: 'OrdersController_update',
        tags: ['Sales Orders'],
        summary: 'Update sales order',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'If-Match', in: 'header', schema: { type: 'string' } },
        ],
      },
      delete: {
        operationId: 'OrdersController_remove',
        tags: ['Sales Orders'],
        summary: 'Delete sales order',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      },
    },
    '/api/sales-orders/{id}/pdf': {
      get: {
        operationId: 'OrdersController_getPdf',
        tags: ['Sales Orders'],
        summary: 'Download order PDF',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      },
    },
  },
};

describe('Runtime MCP Server (index.ts)', () => {
  const registry = buildToolRegistry(sampleSpec);

  it('defaults HTTP host strictly to 127.0.0.1 and parses --read-only / --transport flags', () => {
    const defaults = parseRuntimeConfig([], {});
    assert.equal(defaults.host, '127.0.0.1');
    assert.equal(DEFAULT_HTTP_HOST, '127.0.0.1');
    assert.equal(defaults.port, 3100);
    assert.equal(defaults.transport, 'stdio');
    assert.equal(defaults.readOnly, false);

    const parsed = parseRuntimeConfig(
      ['--read-only', '--transport', 'http', '--port', '3200'],
      {},
    );
    assert.equal(parsed.readOnly, true);
    assert.equal(parsed.transport, 'http');
    assert.equal(parsed.port, 3200);
    assert.equal(parsed.host, '127.0.0.1');

    const envReadOnly = parseRuntimeConfig([], { HEROBM_MCP_READ_ONLY: 'true' });
    assert.equal(envReadOnly.readOnly, true);
  });

  it('loads OpenAPI spec from live HTTP endpoint first and falls back to file when HTTP fails', async () => {
    let seenHeaders: Record<string, unknown> | undefined;
    const okFetcher: HttpFetcher = async (req) => {
      seenHeaders = req.headers as Record<string, unknown>;
      assert.equal(req.timeout, 5000);
      return makeFakeResponse(sampleSpec, 200);
    };

    const liveLoaded = await loadOpenApiSpec(
      { apiUrl: 'http://127.0.0.1:3001/api', agentKey: 'hbm_sk_test' },
      okFetcher,
    );
    assert.equal(liveLoaded.source, 'http://127.0.0.1:3001/api/openapi.json');
    assert.equal(seenHeaders?.['x-api-key'], 'hbm_sk_test');

    const failingFetcher: HttpFetcher = async () => {
      throw new Error('ECONNREFUSED');
    };
    const fallbackLoaded = await loadOpenApiSpec(
      {
        apiUrl: 'http://127.0.0.1:3001/api',
        openApiPath: path.resolve(__dirname, '../../../docs/developers/openapi.json'),
      },
      failingFetcher,
    );
    assert.ok(fallbackLoaded.source.endsWith('openapi.json'));
    assert.ok(fallbackLoaded.spec.paths);
  });

  it('blocks POST, PATCH, and DELETE calls in --read-only mode before dispatching HTTP', async () => {
    let httpCalled = false;
    const spyFetcher: HttpFetcher = async () => {
      httpCalled = true;
      return makeFakeResponse({ ok: true });
    };

    const readOnlyConfig = {
      readOnly: true,
      apiUrl: 'http://127.0.0.1:3001/api',
      agentKey: 'hbm_sk_key',
      timeoutMs: 30_000,
      maxResponseChars: DEFAULT_MAX_RESPONSE_CHARS,
    };

    for (const [endpoint_name, args] of [
      ['sales_order_create', { body: { customerId: 'c1' } }],
      ['sales_order_update', { path: { id: 'so-1' } }],
      ['sales_order_remove', { path: { id: 'so-1' } }],
    ] as const) {
      const res = await executeApiCall(
        registry,
        { endpoint_name, arguments: args },
        readOnlyConfig,
        spyFetcher,
      );
      assert.equal(res.isError, true);
      assert.match(firstText(res), /Blocked by --read-only mode/);
      assert.equal(httpCalled, false, `${endpoint_name} must not call HTTP in --read-only mode`);
    }

    const getRes = await executeApiCall(
      registry,
      { endpoint_name: 'sales_order_find_all', arguments: { query: { limit: 5 } } },
      readOnlyConfig,
      spyFetcher,
    );
    assert.equal(getRes.isError, undefined);
    assert.equal(httpCalled, true);
  });

  it('forwards header parameters, AsyncLocalStorage auth headers, timeout, and handles binary PDFs safely', async () => {
    const capturedRequests: AxiosRequestConfig[] = [];
    const mockFetcher: HttpFetcher = async (req) => {
      capturedRequests.push(req);
      if (String(req.url).includes('/pdf')) {
        return makeFakeResponse(Buffer.from('%PDF-1.4\x00\xffbinary', 'latin1'), 200, {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="SO-100.pdf"',
        });
      }
      return makeFakeResponse({ id: 'so-1' }, 201);
    };

    const writeConfig = {
      readOnly: false,
      apiUrl: 'http://127.0.0.1:3001/api',
      agentKey: 'hbm_sk_fallback',
      timeoutMs: 12_345,
      maxResponseChars: DEFAULT_MAX_RESPONSE_CHARS,
    };

    await authContextStorage.run({ authorization: 'Bearer user-jwt' }, async () => {
      const res = await executeApiCall(
        registry,
        {
          endpoint_name: 'sales_order_create',
          arguments: {
            header: { 'Idempotency-Key': 'idem-123' },
            body: { customerId: 'cust-1' },
          },
        },
        writeConfig,
        mockFetcher,
      );
      assert.equal(res.isError, undefined);
    });

    assert.equal(capturedRequests[0].timeout, 12_345);
    assert.equal(
      (capturedRequests[0].headers as Record<string, string>)['Authorization'],
      'Bearer user-jwt',
    );
    assert.equal(
      (capturedRequests[0].headers as Record<string, string>)['Idempotency-Key'],
      'idem-123',
    );

    const pdfRes = await executeApiCall(
      registry,
      { endpoint_name: 'sales_order_get_pdf', arguments: { path: { id: 'so-1' } } },
      writeConfig,
      mockFetcher,
    );
    const pdfPayload = JSON.parse(firstText(pdfRes));
    assert.equal(pdfPayload.binary, true);
    assert.equal(pdfPayload.contentType, 'application/pdf');
    assert.equal(pdfPayload.filename, 'SO-100.pdf');
    assert.ok(pdfPayload.byteLength > 0);
  });

  it('truncates responses exceeding 32 KB with structured ?fields= and limit guidance', async () => {
    const hugeBody = { data: 'x'.repeat(40_000) };
    const hugeFetcher: HttpFetcher = async () => makeFakeResponse(hugeBody, 200);
    const res = await executeApiCall(
      registry,
      { endpoint_name: 'sales_order_find_all', arguments: {} },
      {
        readOnly: true,
        apiUrl: 'http://127.0.0.1:3001/api',
        timeoutMs: 30_000,
        maxResponseChars: DEFAULT_MAX_RESPONSE_CHARS,
      },
      hugeFetcher,
    );
    const truncatedText = firstText(res);
    assert.ok(truncatedText.length <= DEFAULT_MAX_RESPONSE_CHARS);
    assert.match(truncatedText, /RESPONSE TRUNCATED/);
    assert.match(truncatedText, /\?fields=/);

    const direct = truncateResponseText('a'.repeat(500), 300);
    assert.equal(direct.truncated, true);
    assert.ok(direct.text.length <= 300);

    const tinyClamp = truncateResponseText('a'.repeat(500), 25);
    assert.equal(tinyClamp.truncated, true);
    assert.equal(tinyClamp.text.length, 25);

    const zeroClamp = truncateResponseText('a'.repeat(500), 0);
    assert.equal(zeroClamp.truncated, true);
    assert.equal(zeroClamp.text, '');
  });

  it('deduplicates outgoing auth headers case-insensitively when explicit headers override context/config', async () => {
    await authContextStorage.run(
      { authorization: 'Bearer ctx-jwt', apiKey: 'hbm_sk_ctx' }, // TEST_CREDENTIAL
      async () => {
        const resolved = resolveOutgoingAuthHeaders(
          { agentKey: 'hbm_sk_cfg' },
          {
            authorization: 'Bearer explicit-jwt',
            'X-Api-Key': 'hbm_sk_explicit',
          },
        );
        assert.deepStrictEqual(resolved, {
          authorization: 'Bearer explicit-jwt',
          'X-Api-Key': 'hbm_sk_explicit',
        });
        assert.equal(
          Object.keys(resolved).filter((k) => k.toLowerCase() === 'authorization').length,
          1,
        );
        assert.equal(
          Object.keys(resolved).filter((k) => k.toLowerCase() === 'x-api-key').length,
          1,
        );
      },
    );
  });

  it('get_webhook_payload_schema returns canonical camelCase WebhookEnvelope and typed payload schema without Postgres', () => {
    const schemaInfo = buildWebhookSchemaPayload('sales_order.created');
    assert.equal(schemaInfo.recognizedEvent, true);
    assert.equal(schemaInfo.source, '@herobm/shared/event-schemas');
    assert.deepStrictEqual(schemaInfo.envelopeFields, [
      'eventId',
      'eventType',
      'entityId',
      'entityType',
      'entityDisplayName',
      'timestamp',
      'payload',
    ]);
    const envProps = (schemaInfo.envelopeSchema.properties || {}) as Record<string, unknown>;
    for (const key of schemaInfo.envelopeFields) {
      assert.ok(key in envProps, `Envelope JSON schema missing ${key}`);
    }
    const payloadProps = (schemaInfo.payloadSchema.properties || {}) as Record<string, unknown>;
    assert.ok('orderNumber' in payloadProps);

    const canonicalAliasInfo = buildWebhookSchemaPayload('payment.allocated');
    assert.equal(canonicalAliasInfo.recognizedEvent, true);
    const goodsAliasInfo = buildWebhookSchemaPayload('goods_received.created');
    assert.equal(goodsAliasInfo.recognizedEvent, true);
  });

  it('get_state_machines fallback returns shared state transitions cleanly', () => {
    const all = buildSharedStateMachinesPayload();
    assert.ok(all.entities['sales_order']);
    assert.ok(all.entities['purchase_order']);
    assert.ok(all.entities['work_order']);

    const filtered = buildSharedStateMachinesPayload('sales_order');
    assert.deepStrictEqual(Object.keys(filtered.entities), ['sales_order']);
  });

  it('exposes all 8 progressive tools with MCP annotations and compact system output over MCP protocol', async () => {
    const realSpecPath = path.resolve(__dirname, '../../../docs/developers/openapi.json');
    const realSpec = JSON.parse(fs.readFileSync(realSpecPath, 'utf8')) as OpenApiSpec;
    const realRegistry = buildToolRegistry(realSpec);

    const { server } = createRuntimeServer({
      registry: realRegistry,
      config: {
        readOnly: true,
        transport: 'stdio',
        host: '127.0.0.1',
        port: 3100,
        apiUrl: 'http://127.0.0.1:3001/api',
        timeoutMs: 30_000,
        maxResponseChars: DEFAULT_MAX_RESPONSE_CHARS,
      },
      fetcher: async (req) => {
        if (String(req.url).includes('/api/meta/state-machines')) {
          return makeFakeResponse({ error: 'Not implemented' }, 404);
        }
        return makeFakeResponse({ ok: true }, 200);
      },
    });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'mcp-unit-test', version: '1.0.0' }, { capabilities: {} });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const listed = await client.listTools();
      assert.equal(listed.tools.length, 8);
      const searchTool = listed.tools.find((t) => t.name === 'search_api_endpoints');
      assert.equal(searchTool?.annotations?.readOnlyHint, true);

      const sysEndpoints = await client.callTool({
        name: 'get_api_endpoints',
        arguments: { domain: 'system' },
      });
      const textBlock = (sysEndpoints.content as Array<{ type: string; text: string }>)[0].text;
      assert.ok(Buffer.byteLength(textBlock, 'utf8') < 8192);

      const webhookSchema = await client.callTool({
        name: 'get_webhook_payload_schema',
        arguments: { event_topic: 'sales_order.created' },
      });
      const webhookText = (webhookSchema.content as Array<{ type: string; text: string }>)[0].text;
      assert.match(webhookText, /entityDisplayName/);

      const smRes = await client.callTool({
        name: 'get_state_machines',
        arguments: { entity: 'sales_order' },
      });
      const smText = (smRes.content as Array<{ type: string; text: string }>)[0].text;
      assert.match(smText, /sales_order/);
      assert.match(smText, /@herobm\/shared/);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('serves /health, /mcp Streamable HTTP JSON-RPC, auth header forwarding, and binds strictly to 127.0.0.1', async () => {
    const capturedAuth: Array<Record<string, unknown>> = [];
    const context = {
      registry,
      config: {
        readOnly: false,
        transport: 'http' as const,
        host: '127.0.0.1',
        port: 0,
        apiUrl: 'http://127.0.0.1:3001/api',
        timeoutMs: 30_000,
        maxResponseChars: DEFAULT_MAX_RESPONSE_CHARS,
      },
      fetcher: async (req: AxiosRequestConfig) => {
        capturedAuth.push((req.headers || {}) as Record<string, unknown>);
        return makeFakeResponse({ items: [] }, 200);
      },
    };

    const handler = createMcpHttpHandler(context);

    const healthRes = await invokeHttpHandler(handler, { method: 'GET', url: '/health' });
    assert.equal(healthRes.statusCode, 200);
    const healthJson = JSON.parse(healthRes.body) as {
      status: string;
      transport: string;
      tools: number;
    };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.transport, 'streamable-http');
    assert.equal(healthJson.tools, 8);

    const notFound = await invokeHttpHandler(handler, { method: 'GET', url: '/unknown' });
    assert.equal(notFound.statusCode, 404);

    const mcpCallRes = await invokeHttpHandler(handler, {
      method: 'POST',
      url: '/mcp',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer forwarded-token',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'call_herobm_api',
          arguments: {
            endpoint_name: 'sales_order_find_all',
            arguments: { query: { limit: 2 } },
          },
        },
      }),
    });
    assert.equal(mcpCallRes.statusCode, 200);
    const rpcPayload = JSON.parse(mcpCallRes.body) as { result?: { content?: Array<{ text: string }> } };
    assert.ok(rpcPayload.result?.content?.[0]?.text.includes('"items": []'));
    assert.equal(capturedAuth[0]['Authorization'], 'Bearer forwarded-token');

    const running = await startHttpServer(context);
    try {
      assert.equal(running.host, '127.0.0.1');
      assert.ok(running.port > 0);
    } finally {
      await running.close();
    }
  });
});

describe('Dev MCP Server Doc Safeguards (dev-index.ts)', () => {
  it('excludes continuous_improvement, archive, dotfiles, non-md files, symlinks outside root, and caps at 65,536 chars', () => {
    const tmpDocs = fs.mkdtempSync(path.resolve(__dirname, '../.tmp-dev-docs-'));
    const outsideDir = fs.mkdtempSync(path.resolve(__dirname, '../.tmp-dev-outside-'));
    try {
      fs.mkdirSync(path.join(tmpDocs, 'developers'), { recursive: true });
      fs.mkdirSync(path.join(tmpDocs, 'continuous_improvement'), { recursive: true });
      fs.mkdirSync(path.join(tmpDocs, 'archive'), { recursive: true });
      fs.mkdirSync(path.join(tmpDocs, '.hidden'), { recursive: true });

      fs.writeFileSync(path.join(tmpDocs, 'developers', 'guide.md'), '# Guide\nHello', 'utf8');
      fs.writeFileSync(path.join(tmpDocs, 'developers', 'huge.md'), 'Z'.repeat(70_000), 'utf8');
      fs.writeFileSync(path.join(tmpDocs, 'developers', 'openapi.json'), '{}', 'utf8');
      fs.writeFileSync(path.join(tmpDocs, 'continuous_improvement', 'secret.md'), 'nope', 'utf8');
      fs.writeFileSync(path.join(tmpDocs, 'archive', 'old.md'), 'old', 'utf8');
      fs.writeFileSync(path.join(tmpDocs, '.hidden', 'dot.md'), 'dot', 'utf8');

      const outsideTarget = path.join(outsideDir, 'outside.md');
      fs.writeFileSync(outsideTarget, '# Secret Outside Doc', 'utf8');
      fs.symlinkSync(outsideTarget, path.join(tmpDocs, 'developers', 'escape.md'));

      const topics = collectDocumentationTopics(tmpDocs);
      assert.deepStrictEqual(topics, ['developers/guide.md', 'developers/huge.md']);

      const blockedSymlink = readDocumentationFile(tmpDocs, 'developers/escape.md');
      assert.equal(blockedSymlink.ok, false);
      if (!blockedSymlink.ok) {
        assert.match(blockedSymlink.error, /symlink escapes docs root/i);
      }

      const blocked = readDocumentationFile(tmpDocs, 'continuous_improvement/secret.md');
      assert.equal(blocked.ok, false);

      const nonMd = readDocumentationFile(tmpDocs, 'developers/openapi.json');
      assert.equal(nonMd.ok, false);

      const huge = readDocumentationFile(tmpDocs, 'developers/huge.md');
      assert.equal(huge.ok, true);
      if (huge.ok) {
        assert.equal(huge.truncated, true);
        assert.ok(huge.content.length <= 65_536);
      }
    } finally {
      fs.rmSync(tmpDocs, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});
