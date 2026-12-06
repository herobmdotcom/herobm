#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  CallToolResult,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import * as shared from '@herobm/shared';
import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import dotenv from 'dotenv';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  OpenApiSpec,
  ToolRegistry,
  buildRequestUrl,
  buildToolRegistry,
  getEndpointSchema,
  joinMcpApiUrl,
  listDomainEndpoints,
  listDomains,
  sanitizeIdentifier,
  searchEndpoints,
} from './registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_HTTP_HOST = '127.0.0.1';
export const DEFAULT_HTTP_PORT = 3100;
export const DEFAULT_API_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RESPONSE_CHARS = 32_768;

export interface RequestAuthContext {
  authorization?: string;
  apiKey?: string;
}

export const authContextStorage = new AsyncLocalStorage<RequestAuthContext>();

export interface RuntimeConfig {
  readOnly: boolean;
  transport: 'stdio' | 'http';
  host: string;
  port: number;
  apiUrl: string;
  agentKey?: string;
  openApiUrl?: string;
  openApiPath?: string;
  timeoutMs: number;
  maxResponseChars: number;
}

function loadEnvFiles(): void {
  const rootDir = path.resolve(__dirname, '../../../');
  let activeProfile = '';
  const profileFileCandidates = [
    path.resolve(process.cwd(), '.active_profile'),
    path.resolve(rootDir, '.active_profile'),
  ];
  for (const p of profileFileCandidates) {
    if (fs.existsSync(p)) {
      activeProfile = fs.readFileSync(p, 'utf8').trim();
      if (activeProfile) break;
    }
  }

  const envPaths = [
    ...(process.env.ENV_FILE ? [process.env.ENV_FILE] : []),
    ...(activeProfile
      ? [
          path.resolve(process.cwd(), `.env.${activeProfile}`),
          path.resolve(rootDir, `.env.${activeProfile}`),
        ]
      : []),
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '.env'),
    path.resolve(rootDir, '.env'),
  ];

  for (const p of envPaths) {
    if (p && fs.existsSync(p)) {
      dotenv.config({ path: p });
    }
  }
}

export function parseRuntimeConfig(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): RuntimeConfig {
  let readOnly = env.HEROBM_MCP_READ_ONLY === 'true';
  let transport: 'stdio' | 'http' =
    env.MCP_TRANSPORT?.toLowerCase() === 'http' ? 'http' : 'stdio';
  let host = env.MCP_HOST || env.MCP_HTTP_HOST || DEFAULT_HTTP_HOST;
  let port = Number(env.MCP_PORT || DEFAULT_HTTP_PORT);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--read-only') {
      readOnly = true;
    } else if (arg === '--transport' && argv[i + 1]) {
      const value = argv[i + 1].toLowerCase();
      if (value !== 'stdio' && value !== 'http') {
        throw new Error(`Invalid --transport value "${argv[i + 1]}". Expected "stdio" or "http".`);
      }
      transport = value;
      i += 1;
    } else if (arg.startsWith('--transport=')) {
      const value = arg.slice('--transport='.length).toLowerCase();
      if (value !== 'stdio' && value !== 'http') {
        throw new Error(`Invalid --transport value "${value}". Expected "stdio" or "http".`);
      }
      transport = value;
    } else if (arg === '--port' && argv[i + 1]) {
      port = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--port=')) {
      port = Number(arg.slice('--port='.length));
    } else if (arg === '--host' && argv[i + 1]) {
      host = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length);
    }
  }

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid HTTP port "${port}". Must be an integer between 0 and 65535.`);
  }

  const apiPort = env.PORT || env.API_PORT || '3001';
  const apiUrl = env.API_URL || `http://127.0.0.1:${apiPort}/api`;
  const timeoutMsRaw = Number(env.HEROBM_API_TIMEOUT_MS || DEFAULT_API_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeoutMsRaw) && timeoutMsRaw > 0 ? timeoutMsRaw : DEFAULT_API_TIMEOUT_MS;
  const maxCharsRaw = Number(env.HEROBM_MCP_MAX_RESPONSE_CHARS || DEFAULT_MAX_RESPONSE_CHARS);
  const maxResponseChars =
    Number.isFinite(maxCharsRaw) && maxCharsRaw > 0 ? maxCharsRaw : DEFAULT_MAX_RESPONSE_CHARS;

  return {
    readOnly,
    transport,
    host,
    port,
    apiUrl,
    agentKey: env.HEROBM_AGENT_KEY,
    openApiUrl: env.HEROBM_OPENAPI_URL,
    openApiPath: env.HEROBM_OPENAPI_PATH || env.OPENAPI_SPEC_PATH,
    timeoutMs,
    maxResponseChars,
  };
}

export type HttpFetcher = (config: AxiosRequestConfig) => Promise<AxiosResponse<ArrayBuffer>>;

const defaultHttpFetcher: HttpFetcher = (config) =>
  axios.request<ArrayBuffer>({
    ...config,
    responseType: 'arraybuffer',
    validateStatus: () => true,
  });

export function resolveOutgoingAuthHeaders(
  config: Pick<RuntimeConfig, 'agentKey'>,
  explicitHeaders?: Record<string, string>,
): Record<string, string> {
  const ctx = authContextStorage.getStore();
  const headers: Record<string, string> = {};

  if (ctx?.authorization) {
    headers['Authorization'] = ctx.authorization;
  }
  if (ctx?.apiKey) {
    headers['x-api-key'] = ctx.apiKey;
  } else if (!ctx?.authorization && config.agentKey) {
    headers['x-api-key'] = config.agentKey;
  }

  if (explicitHeaders) {
    for (const [k, v] of Object.entries(explicitHeaders)) {
      if (v !== undefined && v !== null) {
        const lowerKey = k.toLowerCase();
        for (const existingKey of Object.keys(headers)) {
          if (existingKey.toLowerCase() === lowerKey) {
            delete headers[existingKey];
          }
        }
        headers[k] = String(v);
      }
    }
  }

  return headers;
}

export async function loadOpenApiSpec(
  config: Pick<RuntimeConfig, 'apiUrl' | 'agentKey' | 'openApiUrl' | 'openApiPath'>,
  fetcher: HttpFetcher = defaultHttpFetcher,
): Promise<{ spec: OpenApiSpec; source: string }> {
  const targetUrl = config.openApiUrl || joinMcpApiUrl(config.apiUrl, '/api/openapi.json');
  const errors: string[] = [];

  // 1. Live HTTP OpenAPI URL (5s timeout, x-api-key if set)
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (config.agentKey) {
      headers['x-api-key'] = config.agentKey;
    }
    const response = await fetcher({
      method: 'GET',
      url: targetUrl,
      headers,
      timeout: 5000,
    });
    if (response.status >= 200 && response.status < 300) {
      const text = Buffer.from(response.data).toString('utf8');
      const parsed = JSON.parse(text) as OpenApiSpec;
      if (parsed && typeof parsed === 'object' && parsed.paths) {
        return { spec: parsed, source: targetUrl };
      }
      errors.push(`HTTP ${targetUrl} returned invalid OpenAPI JSON (missing paths)`);
    } else {
      errors.push(`HTTP ${targetUrl} returned status ${response.status}`);
    }
  } catch (err) {
    errors.push(
      `HTTP ${targetUrl} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 2. Fallback to explicit file path or bundled/monorepo OpenAPI paths
  const candidatePaths = [
    ...(config.openApiPath ? [path.resolve(config.openApiPath)] : []),
    path.resolve(__dirname, '../../../docs/developers/openapi.json'),
    path.resolve(__dirname, '../../ops-portal/public/openapi.json'),
    path.resolve(process.cwd(), 'docs/developers/openapi.json'),
    path.resolve(process.cwd(), 'apps/ops-portal/public/openapi.json'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as OpenApiSpec;
        if (parsed && typeof parsed === 'object' && parsed.paths) {
          return { spec: parsed, source: candidate };
        }
        errors.push(`File ${candidate} missing paths object`);
      } catch (err) {
        errors.push(
          `File ${candidate} failed to parse: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  throw new Error(
    `Unable to load HeroBM OpenAPI specification from HTTP or fallback paths:\n- ${errors.join('\n- ')}`,
  );
}

export function truncateResponseText(
  text: string,
  maxChars: number = DEFAULT_MAX_RESPONSE_CHARS,
): { text: string; truncated: boolean; originalLength: number } {
  if (maxChars <= 0) {
    return {
      text: '',
      truncated: text.length > 0,
      originalLength: text.length,
    };
  }
  if (text.length <= maxChars) {
    return { text, truncated: false, originalLength: text.length };
  }

  const notice =
    `\n\n--- [RESPONSE TRUNCATED] ---\n` +
    `Returned ${maxChars} of ${text.length} characters (limit: HEROBM_MCP_MAX_RESPONSE_CHARS=${maxChars}).\n` +
    `Guidance: Narrow your query using \`?fields=id,name,status\` (nested field selection) or reduce \`limit\` / use cursor pagination.`;

  if (maxChars <= notice.length) {
    return {
      text: notice.slice(0, maxChars),
      truncated: true,
      originalLength: text.length,
    };
  }

  const sliceBudget = maxChars - notice.length;
  return {
    text: text.slice(0, sliceBudget) + notice,
    truncated: true,
    originalLength: text.length,
  };
}

function isBinaryContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase().split(';')[0].trim();
  if (!lower) return false;
  if (
    lower.startsWith('text/') ||
    lower === 'application/json' ||
    lower.endsWith('+json') ||
    lower === 'application/xml' ||
    lower.endsWith('+xml') ||
    lower === 'application/javascript'
  ) {
    return false;
  }
  return (
    lower === 'application/pdf' ||
    lower === 'application/octet-stream' ||
    lower === 'application/zip' ||
    lower.startsWith('image/') ||
    lower.startsWith('audio/') ||
    lower.startsWith('video/') ||
    lower.startsWith('application/vnd.')
  );
}

function extractFilenameFromDisposition(disposition?: string): string | undefined {
  if (!disposition) return undefined;
  const match = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  return match?.[1];
}

export type ExecuteApiCallResult = CallToolResult;

export async function executeApiCall(
  registry: ToolRegistry,
  rawArgs: Record<string, unknown>,
  config: Pick<RuntimeConfig, 'readOnly' | 'apiUrl' | 'agentKey' | 'timeoutMs' | 'maxResponseChars'>,
  fetcher: HttpFetcher = defaultHttpFetcher,
): Promise<CallToolResult> {
  const endpointName = typeof rawArgs.endpoint_name === 'string' ? rawArgs.endpoint_name : '';
  if (!endpointName) {
    return {
      isError: true,
      content: [{ type: 'text', text: 'endpoint_name is required' }],
    };
  }

  const meta = registry.tools.get(endpointName);
  if (!meta) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Unknown endpoint_name "${endpointName}". Use search_api_endpoints or get_api_endpoints to discover valid endpoint names.`,
        },
      ],
    };
  }

  // Enforce --read-only BEFORE any HTTP dispatch
  if (config.readOnly && meta.method !== 'get' && meta.method !== 'head') {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Blocked by --read-only mode: "${endpointName}" uses ${meta.method.toUpperCase()} ${meta.path}. Only GET/HEAD operations are permitted when HEROBM_MCP_READ_ONLY=true or --read-only is active.`,
        },
      ],
    };
  }

  const endpointArgs =
    rawArgs.arguments && typeof rawArgs.arguments === 'object' && !Array.isArray(rawArgs.arguments)
      ? (rawArgs.arguments as Record<string, unknown>)
      : {};

  const pathParams: Record<string, unknown> =
    endpointArgs.path && typeof endpointArgs.path === 'object' && !Array.isArray(endpointArgs.path)
      ? { ...(endpointArgs.path as Record<string, unknown>) }
      : {};
  const queryParams: Record<string, unknown> =
    endpointArgs.query && typeof endpointArgs.query === 'object' && !Array.isArray(endpointArgs.query)
      ? { ...(endpointArgs.query as Record<string, unknown>) }
      : {};
  const explicitHeaders: Record<string, string> = {};
  if (endpointArgs.header && typeof endpointArgs.header === 'object' && !Array.isArray(endpointArgs.header)) {
    for (const [k, v] of Object.entries(endpointArgs.header as Record<string, unknown>)) {
      if (v !== undefined && v !== null) explicitHeaders[k] = String(v);
    }
  }

  // Also support flat arguments matching declared OpenAPI parameters
  for (const param of meta.parameters) {
    const val = endpointArgs[param.name];
    if (val === undefined) continue;
    if (param.in === 'path' && pathParams[param.name] === undefined) {
      pathParams[param.name] = val;
    } else if (param.in === 'query' && queryParams[param.name] === undefined) {
      queryParams[param.name] = val;
    } else if (param.in === 'header' && explicitHeaders[param.name] === undefined) {
      explicitHeaders[param.name] = String(val);
    }
  }

  // Allow common non-declared query params like `fields` if passed under structured query or top-level
  if (endpointArgs.fields !== undefined && queryParams.fields === undefined) {
    queryParams.fields = endpointArgs.fields;
  }

  let url: string;
  try {
    url = buildRequestUrl(config.apiUrl, meta.path, pathParams, queryParams);
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
    };
  }

  const body = endpointArgs.body;
  const authHeaders = resolveOutgoingAuthHeaders(config, explicitHeaders);
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
    ...authHeaders,
  };
  if (body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const response = await fetcher({
      method: meta.method,
      url,
      headers,
      ...(body !== undefined ? { data: body } : {}),
      timeout: config.timeoutMs,
    });

    const rawHeaders = response.headers || {};
    const contentType = String(rawHeaders['content-type'] || rawHeaders['Content-Type'] || '');
    const contentDisposition = String(
      rawHeaders['content-disposition'] || rawHeaders['Content-Disposition'] || '',
    );
    const buffer = Buffer.isBuffer(response.data)
      ? response.data
      : Buffer.from(response.data ?? new ArrayBuffer(0));

    if (response.status >= 400) {
      const errorText = buffer.toString('utf8');
      let formattedError = errorText;
      try {
        formattedError = JSON.stringify(JSON.parse(errorText), null, 2);
      } catch {
        // Keep raw error text
      }
      const truncated = truncateResponseText(
        `API Error (${response.status}): ${formattedError}`,
        config.maxResponseChars,
      );
      return {
        isError: true,
        content: [{ type: 'text', text: truncated.text }],
      };
    }

    if (isBinaryContentType(contentType)) {
      const filename = extractFilenameFromDisposition(contentDisposition);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                binary: true,
                status: response.status,
                contentType: contentType.split(';')[0].trim(),
                byteLength: buffer.byteLength,
                ...(filename ? { filename } : {}),
                note: 'Binary response body omitted to prevent text corruption.',
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    const decoded = buffer.toString('utf8');
    let formattedText = decoded;
    if (decoded.trim().length > 0 && (contentType.includes('json') || decoded.trim().startsWith('{') || decoded.trim().startsWith('['))) {
      try {
        formattedText = JSON.stringify(JSON.parse(decoded), null, 2);
      } catch {
        // Not valid JSON; keep raw UTF-8 text
      }
    } else if (decoded.length === 0) {
      formattedText = JSON.stringify({ status: response.status, ok: true }, null, 2);
    }

    const truncated = truncateResponseText(formattedText, config.maxResponseChars);
    return {
      content: [{ type: 'text', text: truncated.text }],
    };
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `API Request Failed (${meta.method.toUpperCase()} ${url}): ${
            err instanceof Error ? err.message : String(err)
          }`,
        },
      ],
    };
  }
}

export function buildWebhookSchemaPayload(eventTopic: string): {
  eventTopic: string;
  recognizedEvent: boolean;
  envelopeSchema: Record<string, unknown>;
  payloadSchema: Record<string, unknown>;
  envelopeFields: string[];
  source: string;
} {
  const recognizedEvent =
    shared.OUTBOX_EVENT_TYPES.has(eventTopic) ||
    Object.prototype.hasOwnProperty.call(shared.WEBHOOK_EVENT_ALIASES, eventTopic) ||
    eventTopic === 'webhook.test' ||
    shared.EXTERNAL_EVENT_PATTERN.test(eventTopic);

  return {
    eventTopic,
    recognizedEvent,
    envelopeSchema: shared.getWebhookEnvelopeJsonSchema(),
    payloadSchema: shared.getEventPayloadJsonSchema(eventTopic),
    envelopeFields: [
      'eventId',
      'eventType',
      'entityId',
      'entityType',
      'entityDisplayName',
      'timestamp',
      'payload',
    ],
    source: '@herobm/shared/event-schemas',
  };
}

export function buildSharedStateMachinesPayload(entityFilter?: string): {
  source: string;
  entities: Record<
    string,
    {
      states?: Record<string, string>;
      transitions: Record<string, string[]>;
      lifecycle?: Record<string, number>;
    }
  >;
} {
  const sharedRecord = shared as Record<string, unknown>;
  const entities: Record<
    string,
    {
      states?: Record<string, string>;
      transitions: Record<string, string[]>;
      lifecycle?: Record<string, number>;
    }
  > = {};

  for (const [exportName, exportVal] of Object.entries(sharedRecord)) {
    if (!exportName.endsWith('_TRANSITIONS') || !exportVal || typeof exportVal !== 'object') {
      continue;
    }
    const entityKey = sanitizeIdentifier(exportName.slice(0, -'_TRANSITIONS'.length));
    const upperPrefix = exportName.slice(0, -'_TRANSITIONS'.length);
    const statesObj = sharedRecord[`${upperPrefix}_STATE`];
    const lifecycleObj = sharedRecord[`${upperPrefix}_LIFECYCLE`];

    entities[entityKey] = {
      ...(statesObj && typeof statesObj === 'object'
        ? { states: statesObj as Record<string, string> }
        : {}),
      transitions: exportVal as Record<string, string[]>,
      ...(lifecycleObj && typeof lifecycleObj === 'object'
        ? { lifecycle: lifecycleObj as Record<string, number> }
        : {}),
    };
  }

  if (entityFilter && entityFilter.trim()) {
    const normalized = sanitizeIdentifier(entityFilter);
    if (entities[normalized]) {
      return {
        source: '@herobm/shared/state-machines',
        entities: { [normalized]: entities[normalized] },
      };
    }
    const filtered: typeof entities = {};
    for (const [key, value] of Object.entries(entities)) {
      if (key.includes(normalized) || normalized.includes(key)) {
        filtered[key] = value;
      }
    }
    return {
      source: '@herobm/shared/state-machines',
      entities: filtered,
    };
  }

  return {
    source: '@herobm/shared/state-machines',
    entities,
  };
}

export function buildMcpToolDefinitions(
  registry: ToolRegistry,
  config: Pick<RuntimeConfig, 'readOnly'>,
): Tool[] {
  const domainNames = listDomains(registry)
    .map((d) => d.domain)
    .join(', ');

  return [
    {
      name: 'list_api_domains',
      description:
        'Lists all available HeroBM API domains with endpoint counts, read-only counts, and brief descriptions.',
      inputSchema: { type: 'object', properties: {} },
      annotations: {
        title: 'List API Domains',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'search_api_endpoints',
      description:
        'Stage 1 progressive discovery: search HeroBM API endpoints by keyword, domain, HTTP method, or read-only status. Returns compact summaries (~40 tokens/endpoint). Follow up with get_endpoint_schema before calling call_herobm_api.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Space-separated search keywords matched against tool name, path, summary, and tag',
          },
          domain: {
            type: 'string',
            description: `Optional domain filter (${domainNames})`,
          },
          method: {
            type: 'string',
            description: 'Optional HTTP method filter (GET, POST, PATCH, PUT, DELETE)',
          },
          read_only_only: {
            type: 'boolean',
            description: 'If true, return only GET/HEAD endpoints',
          },
          limit: {
            type: 'number',
            description: 'Maximum results to return (default: 25, max: 100)',
          },
        },
      },
      annotations: {
        title: 'Search API Endpoints',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'get_api_endpoints',
      description:
        'Lists compact endpoint summaries for a specific domain with pagination (default limit: 40). Use get_endpoint_schema to inspect full parameters/body for a single endpoint.',
      inputSchema: {
        type: 'object',
        properties: {
          domain: {
            type: 'string',
            description: `API domain (${domainNames})`,
          },
          limit: {
            type: 'number',
            description: 'Page size (default: 40, max: 100)',
          },
          offset: {
            type: 'number',
            description: 'Pagination offset (default: 0)',
          },
        },
        required: ['domain'],
      },
      annotations: {
        title: 'Get Domain Endpoints (Compact)',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'get_endpoint_schema',
      description:
        'Stage 2 progressive discovery: returns the resolved parameters (path, query, header, cookie), request body schema, response schemas, security requirements, and safety hints for a single endpoint_name.',
      inputSchema: {
        type: 'object',
        properties: {
          endpoint_name: {
            type: 'string',
            description: 'Canonical endpoint name from search_api_endpoints or get_api_endpoints',
          },
        },
        required: ['endpoint_name'],
      },
      annotations: {
        title: 'Get Endpoint Schema',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'call_herobm_api',
      description: config.readOnly
        ? 'Invoke a HeroBM API endpoint by canonical endpoint_name (READ-ONLY MODE ACTIVE: only GET/HEAD requests permitted).'
        : 'Invoke a HeroBM API endpoint by canonical endpoint_name. Supports structured { path, query, header, body } or flat parameter keys.',
      inputSchema: {
        type: 'object',
        properties: {
          endpoint_name: {
            type: 'string',
            description: 'Exact endpoint name returned by search_api_endpoints or get_api_endpoints',
          },
          arguments: {
            type: 'object',
            description:
              'Arguments object containing optional path, query, header (e.g. Idempotency-Key, If-Match), and body keys, or flat parameter names matching the endpoint schema.',
            properties: {
              path: { type: 'object', description: 'Path parameter values keyed by name' },
              query: { type: 'object', description: 'Query parameter values keyed by name' },
              header: { type: 'object', description: 'HTTP header parameter values (e.g. Idempotency-Key, If-Match)' },
              body: { description: 'JSON request body payload' },
            },
          },
        },
        required: ['endpoint_name'],
      },
      annotations: {
        title: 'Call HeroBM API',
        readOnlyHint: config.readOnly,
        destructiveHint: !config.readOnly,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    {
      name: 'list_webhook_events',
      description:
        'Lists all supported HeroBM webhook event topics (fetches GET /api/webhooks/events with @herobm/shared fallback).',
      inputSchema: { type: 'object', properties: {} },
      annotations: {
        title: 'List Webhook Events',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    {
      name: 'get_webhook_payload_schema',
      description:
        'Returns the canonical WebhookEnvelope JSON Schema and typed event payload JSON Schema from @herobm/shared for a given webhook event topic.',
      inputSchema: {
        type: 'object',
        properties: {
          event_topic: {
            type: 'string',
            description: 'The webhook event topic (e.g., sales_order.created, webhook.test)',
          },
        },
        required: ['event_topic'],
      },
      annotations: {
        title: 'Get Webhook Payload Schema',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'get_state_machines',
      description:
        'Returns entity state machines (states, allowed transitions, lifecycle ordinals) from GET /api/meta/state-machines with @herobm/shared fallback.',
      inputSchema: {
        type: 'object',
        properties: {
          entity: {
            type: 'string',
            description: 'Optional entity filter (e.g., sales_order, purchase_order, work_order)',
          },
        },
      },
      annotations: {
        title: 'Get State Machines',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
  ];
}

export interface RuntimeServerContext {
  registry: ToolRegistry;
  config: RuntimeConfig;
  fetcher?: HttpFetcher;
}

export function createRuntimeServer(context: RuntimeServerContext): {
  server: Server;
  tools: Tool[];
} {
  const { registry, config, fetcher = defaultHttpFetcher } = context;
  const tools = buildMcpToolDefinitions(registry, config);

  const server = new Server(
    { name: 'herobm-mcp-server', version: '1.2.6' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const toolName = request.params.name;
    const args = (request.params.arguments || {}) as Record<string, unknown>;

    if (toolName === 'list_api_domains') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(listDomains(registry), null, 2),
          },
        ],
      };
    }

    if (toolName === 'search_api_endpoints') {
      const result = searchEndpoints(registry, {
        query: typeof args.query === 'string' ? args.query : undefined,
        domain: typeof args.domain === 'string' ? args.domain : undefined,
        method: typeof args.method === 'string' ? args.method : undefined,
        read_only_only: args.read_only_only === true,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    }

    if (toolName === 'get_api_endpoints') {
      const domain = typeof args.domain === 'string' ? args.domain : '';
      if (!domain) {
        return { isError: true, content: [{ type: 'text', text: 'domain is required' }] };
      }
      const result = listDomainEndpoints(registry, domain, {
        limit: typeof args.limit === 'number' ? args.limit : undefined,
        offset: typeof args.offset === 'number' ? args.offset : undefined,
      });
      if (!result) {
        return { isError: true, content: [{ type: 'text', text: `Unknown domain: ${domain}` }] };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    }

    if (toolName === 'get_endpoint_schema') {
      const endpointName = typeof args.endpoint_name === 'string' ? args.endpoint_name : '';
      if (!endpointName) {
        return { isError: true, content: [{ type: 'text', text: 'endpoint_name is required' }] };
      }
      const schema = getEndpointSchema(registry, endpointName);
      if (!schema) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown endpoint_name: ${endpointName}` }],
        };
      }
      const truncated = truncateResponseText(
        JSON.stringify(schema, null, 2),
        config.maxResponseChars,
      );
      return {
        content: [{ type: 'text', text: truncated.text }],
      };
    }

    if (toolName === 'call_herobm_api') {
      return executeApiCall(registry, args, config, fetcher);
    }

    if (toolName === 'list_webhook_events') {
      const url = joinMcpApiUrl(config.apiUrl, '/api/webhooks/events');
      const headers = resolveOutgoingAuthHeaders(config);
      try {
        const response = await fetcher({
          method: 'GET',
          url,
          headers: { Accept: 'application/json', ...headers },
          timeout: config.timeoutMs,
        });
        if (response.status >= 200 && response.status < 300) {
          const text = Buffer.from(response.data).toString('utf8');
          return {
            content: [{ type: 'text', text: JSON.stringify(JSON.parse(text), null, 2) }],
          };
        }
      } catch {
        // Fall back to @herobm/shared event registry when API is offline
      }

      const fallbackEvents = Array.from(shared.OUTBOX_EVENT_TYPES).sort();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                source: '@herobm/shared/event-types',
                events: fallbackEvents,
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    if (toolName === 'get_webhook_payload_schema') {
      const eventTopic = typeof args.event_topic === 'string' ? args.event_topic.trim() : '';
      if (!eventTopic) {
        return { isError: true, content: [{ type: 'text', text: 'event_topic is required' }] };
      }
      const payload = buildWebhookSchemaPayload(eventTopic);
      return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
      };
    }

    if (toolName === 'get_state_machines') {
      const entity = typeof args.entity === 'string' ? args.entity.trim() : undefined;
      const url = buildRequestUrl(
        config.apiUrl,
        '/api/meta/state-machines',
        undefined,
        entity ? { entity } : undefined,
      );
      const headers = resolveOutgoingAuthHeaders(config);

      try {
        const response = await fetcher({
          method: 'GET',
          url,
          headers: { Accept: 'application/json', ...headers },
          timeout: config.timeoutMs,
        });
        if (response.status >= 200 && response.status < 300) {
          const parsed = JSON.parse(Buffer.from(response.data).toString('utf8'));
          const truncated = truncateResponseText(
            JSON.stringify(parsed, null, 2),
            config.maxResponseChars,
          );
          return {
            content: [{ type: 'text', text: truncated.text }],
          };
        }
      } catch {
        // Fall back to @herobm/shared state machines when API or route is unavailable
      }

      const fallback = buildSharedStateMachinesPayload(entity);
      const truncated = truncateResponseText(
        JSON.stringify(fallback, null, 2),
        config.maxResponseChars,
      );
      return {
        content: [{ type: 'text', text: truncated.text }],
      };
    }

    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool name: ${toolName}` }],
    };
  });

  return { server, tools };
}

export function createMcpHttpHandler(
  context: RuntimeServerContext,
): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> {
  const { config, registry } = context;
  const toolCount = buildMcpToolDefinitions(registry, config).length;

  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    if (reqUrl.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          transport: 'streamable-http',
          readOnly: config.readOnly,
          tools: toolCount,
          endpoints: registry.tools.size,
        }),
      );
      return;
    }

    if (reqUrl.pathname === '/mcp') {
      const authorizationHeader =
        typeof req.headers['authorization'] === 'string'
          ? req.headers['authorization']
          : undefined;
      const apiKeyHeader =
        typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined;

      await authContextStorage.run(
        { authorization: authorizationHeader, apiKey: apiKeyHeader },
        async () => {
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            enableJsonResponse: true,
          });
          const { server } = createRuntimeServer(context);
          res.on('close', () => {
            transport.close().catch(() => {});
            server.close().catch(() => {});
          });

          try {
            await server.connect(transport);
            await transport.handleRequest(req, res);
          } catch (err) {
            console.error(
              `Streamable HTTP error: ${err instanceof Error ? err.message : String(err)}`,
            );
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Internal MCP transport error' }));
            }
          }
        },
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  };
}

export async function startHttpServer(
  context: RuntimeServerContext,
): Promise<{
  httpServer: http.Server;
  port: number;
  host: string;
  close: () => Promise<void>;
}> {
  const { config } = context;
  const handler = createMcpHttpHandler(context);
  const httpServer = http.createServer(handler);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(config.port, config.host, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const boundPort =
    address && typeof address === 'object' ? address.port : config.port;

  return {
    httpServer,
    port: boundPort,
    host: config.host,
    close: () =>
      new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export async function main(): Promise<void> {
  loadEnvFiles();
  const config = parseRuntimeConfig();
  const { spec, source } = await loadOpenApiSpec(config);
  const registry = buildToolRegistry(spec);

  console.error(
    `HeroBM MCP Registry loaded ${registry.tools.size} endpoints across ${registry.domains.size} domains from ${source}`,
  );

  if (config.transport === 'http') {
    const running = await startHttpServer({ registry, config });
    console.error(
      `HeroBM MCP Server running on Streamable HTTP at http://${running.host}:${running.port}/mcp (readOnly=${config.readOnly})`,
    );
    return;
  }

  const { server } = createRuntimeServer({ registry, config });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`HeroBM MCP Server running on stdio (readOnly=${config.readOnly})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
    process.exit(1);
  });
}
