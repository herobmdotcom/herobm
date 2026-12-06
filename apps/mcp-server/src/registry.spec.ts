import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOMAIN_MAP,
  OpenApiSpec,
  RESERVED_NATIVE_TOOLS,
  TOOL_NAME_REGEX,
  buildRequestUrl,
  buildToolRegistry,
  getEndpointSchema,
  inferSafetyHints,
  listDomainEndpoints,
  listDomains,
  resolveSchemaRefs,
  sanitizeIdentifier,
  searchEndpoints,
} from './registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadRepoOpenApiSpec(): OpenApiSpec {
  const candidates = [
    path.resolve(__dirname, '../../../docs/developers/openapi.json'),
    path.resolve(__dirname, '../../ops-portal/public/openapi.json'),
  ];
  const specPath = candidates.find((p) => fs.existsSync(p));
  assert.ok(specPath, `Expected OpenAPI spec in ${candidates.join(' or ')}`);
  return JSON.parse(fs.readFileSync(specPath, 'utf8')) as OpenApiSpec;
}

describe('OpenAPI Tool Registry (registry.ts)', () => {
  const realSpec = loadRepoOpenApiSpec();
  const realRegistry = buildToolRegistry(realSpec);

  it('explicitly maps every OpenAPI tag in docs/developers/openapi.json inside DOMAIN_MAP', () => {
    const unmappedTags = new Set<string>();
    for (const pathItem of Object.values(realSpec.paths || {})) {
      for (const op of Object.values(pathItem as Record<string, unknown>)) {
        if (!op || typeof op !== 'object') continue;
        const operation = op as { operationId?: string; tags?: string[] };
        if (!operation.operationId) continue;
        const tag = operation.tags?.[0];
        if (tag && !DOMAIN_MAP[tag]) {
          unmappedTags.add(tag);
        }
      }
    }
    assert.deepStrictEqual(Array.from(unmappedTags), []);
  });

  it('generates unique tool names matching /^[a-z0-9_]+$/ with zero slashes or collisions', () => {
    assert.ok(realRegistry.tools.size > 500, 'Expected full API registry');
    for (const [toolName, meta] of realRegistry.tools.entries()) {
      assert.match(toolName, TOOL_NAME_REGEX, `Invalid tool name: ${toolName}`);
      assert.ok(!toolName.includes('/'), `Tool name must not contain '/': ${toolName}`);
      assert.ok(!RESERVED_NATIVE_TOOLS.has(toolName), `Collides with native tool: ${toolName}`);
      assert.equal(meta.name, toolName);
    }

    const manufacturingEndpoints = listDomainEndpoints(realRegistry, 'manufacturing');
    assert.ok(manufacturingEndpoints, 'manufacturing domain must exist');
    assert.ok(manufacturingEndpoints.total >= 13);
    for (const ep of manufacturingEndpoints.endpoints) {
      assert.match(ep.name, TOOL_NAME_REGEX);
      assert.ok(ep.name.startsWith('manufacturing_'));
    }
  });

  it('throws at startup on duplicate tool name collisions and reserved native tool collisions', () => {
    const duplicateSpec: OpenApiSpec = {
      paths: {
        '/api/orders': {
          get: { operationId: 'OrdersController_findAll', tags: ['Sales Orders'] },
        },
        '/api/orders-dup': {
          get: { operationId: 'OrderController_findAll', tags: ['Sales Orders'] },
        },
      },
    };
    assert.throws(() => buildToolRegistry(duplicateSpec), /Tool name collision detected/);

    const reservedSpec: OpenApiSpec = {
      paths: {
        '/api/domains': {
          get: { operationId: 'ApiController_domains', tags: ['List'] },
        },
      },
    };
    assert.throws(() => buildToolRegistry(reservedSpec), /collision with reserved native MCP tool/);
  });

  it('throws at startup when a derived tool name fails /^[a-z0-9_]+$/', () => {
    const invalidSpec: OpenApiSpec = {
      paths: {
        '/api/bad': {
          get: { operationId: '___', tags: ['!!!'] },
        },
      },
    };
    assert.throws(() => buildToolRegistry(invalidSpec), /Invalid derived domain|Invalid tool name/);
  });

  it('sanitizeIdentifier strips slashes, spaces, and punctuation cleanly', () => {
    assert.equal(sanitizeIdentifier('Manufacturing / Work Orders'), 'manufacturing_work_orders');
    assert.equal(sanitizeIdentifier('  CRM-Activities!! '), 'crm_activities');
  });

  it('infers readOnly, destructive, and idempotent safety hints accurately', () => {
    assert.deepStrictEqual(inferSafetyHints('GET', '/api/sales-orders'), {
      readOnly: true,
      destructive: false,
      idempotent: true,
    });
    assert.deepStrictEqual(inferSafetyHints('POST', '/api/sales-orders'), {
      readOnly: false,
      destructive: false,
      idempotent: false,
    });
    assert.deepStrictEqual(inferSafetyHints('POST', '/api/sales-orders/{id}/cancel'), {
      readOnly: false,
      destructive: true,
      idempotent: false,
    });
    assert.deepStrictEqual(inferSafetyHints('DELETE', '/api/api-keys/{id}'), {
      readOnly: false,
      destructive: true,
      idempotent: true,
    });
    assert.deepStrictEqual(inferSafetyHints('PUT', '/api/settings'), {
      readOnly: false,
      destructive: false,
      idempotent: true,
    });
  });

  it('keeps searchEndpoints and compact get_api_endpoints("system") well under 8 KB', () => {
    const systemPage = listDomainEndpoints(realRegistry, 'system');
    assert.ok(systemPage, 'system domain must exist');
    assert.ok(systemPage.total > 0);
    const compactBytes = Buffer.byteLength(JSON.stringify(systemPage), 'utf8');
    assert.ok(
      compactBytes < 8192,
      `Expected compact system endpoint page < 8192 bytes, got ${compactBytes}`,
    );

    const searchRes = searchEndpoints(realRegistry, {
      query: 'sales order',
      read_only_only: true,
      limit: 25,
    });
    assert.ok(searchRes.returned > 0);
    assert.ok(searchRes.endpoints.every((ep) => ep.readOnly === true));
    assert.ok(Buffer.byteLength(JSON.stringify(searchRes), 'utf8') < 8192);

    const domains = listDomains(realRegistry);
    assert.ok(domains.length >= 38, `Expected at least 38 domains, got ${domains.length}`);
    const domainKeys = new Set(domains.map((d) => d.domain));
    for (const expectedDomain of [
      'auth',
      'api_key',
      'webhooks',
      'users',
      'settings',
      'reporting',
      'email',
      'setup',
      'system',
      'general_ledger',
      'banking',
      'warehouse',
      'fulfillment',
    ]) {
      assert.ok(domainKeys.has(expectedDomain), `Missing expected split domain: ${expectedDomain}`);
    }
  });

  it('clamps limit: 0 and negative limits to 1 in searchEndpoints and listDomainEndpoints', () => {
    const searchZero = searchEndpoints(realRegistry, { query: 'sales', limit: 0 });
    assert.ok(searchZero.total > 1);
    assert.equal(searchZero.returned, 1);
    assert.equal(searchZero.endpoints.length, 1);

    const searchNeg = searchEndpoints(realRegistry, { query: 'sales', limit: -10 });
    assert.equal(searchNeg.returned, 1);

    const listZero = listDomainEndpoints(realRegistry, 'sales_order', { limit: 0 });
    assert.ok(listZero);
    assert.equal(listZero.limit, 1);
    assert.equal(listZero.returned, 1);
    assert.equal(listZero.endpoints.length, 1);

    const listNeg = listDomainEndpoints(realRegistry, 'sales_order', { limit: -5 });
    assert.ok(listNeg);
    assert.equal(listNeg.limit, 1);
    assert.equal(listNeg.returned, 1);
  });

  it('lazily resolves single-endpoint schemas including header params and circular $refs', () => {
    const customerFindOne = getEndpointSchema(realRegistry, 'customer_find_one');
    assert.ok(customerFindOne, 'customer_find_one schema should resolve');
    const serialized = JSON.stringify(customerFindOne);
    assert.ok(serialized.includes('"circular":true'), 'Should break circular CustomerResponseDto ref safely');

    const syntheticSpec: OpenApiSpec = {
      components: {
        schemas: {
          CreateOrderDto: {
            type: 'object',
            required: ['customerId'],
            properties: {
              customerId: { type: 'string' },
            },
          },
          NodeDto: {
            type: 'object',
            properties: {
              parent: { $ref: '#/components/schemas/NodeDto' },
            },
          },
        },
      },
      paths: {
        '/api/orders/{id}': {
          patch: {
            operationId: 'OrdersController_update',
            tags: ['Sales Orders'],
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
              { name: 'includeLines', in: 'query', required: false, schema: { type: 'boolean' } },
              { name: 'If-Match', in: 'header', required: true, schema: { type: 'string' } },
            ],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CreateOrderDto' },
                },
              },
            },
            responses: {
              '200': {
                description: 'Updated',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/NodeDto' },
                  },
                },
              },
            },
          },
        },
      },
    };

    const syntheticRegistry = buildToolRegistry(syntheticSpec);
    const details = getEndpointSchema(syntheticRegistry, 'sales_order_update');
    assert.ok(details);
    assert.equal(details.parameters.path[0].name, 'id');
    assert.equal(details.parameters.query[0].name, 'includeLines');
    assert.equal(details.parameters.header[0].name, 'If-Match');
    assert.equal(details.parameters.header[0].required, true);
    assert.deepStrictEqual(details.body?.schema, {
      type: 'object',
      required: ['customerId'],
      properties: { customerId: { type: 'string' } },
    });

    const resolvedCircular = resolveSchemaRefs(
      { $ref: '#/components/schemas/NodeDto' },
      syntheticSpec,
    ) as { properties: { parent: { circular?: boolean; $ref?: string } } };
    assert.equal(resolvedCircular.properties.parent.circular, true);
    assert.equal(resolvedCircular.properties.parent.$ref, '#/components/schemas/NodeDto');
  });

  it('buildRequestUrl deduplicates /api, routes /llms.txt to root, encodes path/query, and rejects missing path params', () => {
    assert.equal(
      buildRequestUrl('http://127.0.0.1:3001/api', '/api/sales-orders/{id}', { id: 'SO/100' }, { fields: 'id,status' }),
      'http://127.0.0.1:3001/api/sales-orders/SO%2F100?fields=id%2Cstatus',
    );
    assert.equal(
      buildRequestUrl('http://127.0.0.1:3001', '/api/sales-orders', undefined, { limit: 10 }),
      'http://127.0.0.1:3001/api/sales-orders?limit=10',
    );
    assert.equal(
      buildRequestUrl('http://127.0.0.1:3001/api', '/llms.txt'),
      'http://127.0.0.1:3001/llms.txt',
    );
    assert.throws(
      () => buildRequestUrl('http://127.0.0.1:3001/api', '/api/sales-orders/{id}'),
      /Missing required path parameter/,
    );
  });
});
