export const TOOL_NAME_REGEX = /^[a-z0-9_]+$/;

export const RESERVED_NATIVE_TOOLS = new Set<string>([
  'list_api_domains',
  'search_api_endpoints',
  'get_api_endpoints',
  'get_endpoint_schema',
  'call_herobm_api',
  'list_webhook_events',
  'get_webhook_payload_schema',
  'get_state_machines',
]);

export const DOMAIN_MAP: Record<string, string> = {
  'Sales Orders': 'sales_order',
  'Purchase Orders': 'purchase_order',
  'Sales Invoices': 'sales_invoice',
  'Purchase Invoices': 'purchase_invoice',
  'Sales Returns': 'sales_return',
  'Purchase Returns': 'purchase_return',
  'Unified Returns': 'unified_return',
  'Transfer Orders': 'transfer_order',
  'Manufacturing / Work Orders': 'manufacturing',
  'Stocktakes': 'stocktake',
  'Customers': 'customer',
  'Suppliers': 'supplier',
  'Products': 'product',
  'Warehouse': 'warehouse',
  'Fulfillment & Shipments': 'fulfillment',
  'General Ledger': 'general_ledger',
  'Banking & Reconciliation': 'banking',
  'Auth': 'auth',
  'API Keys': 'api_key',
  'Webhooks & Events': 'webhooks',
  'Users & Roles': 'users',
  'Settings': 'settings',
  'Reporting': 'reporting',
  'Emails': 'email',
  'Setup': 'setup',
  'System': 'system',
  'Meta': 'meta',
  'Payments': 'payment',
  'Contacts': 'contact',
  'Delivery Addresses': 'delivery_address',
  'Tax': 'tax',
  'Organizations': 'organization',
  'Actors': 'organization',
  'Projects': 'project',
  'Opportunities': 'opportunity',
  'CRM Activities': 'crm_activity',
  'CRM Map': 'crm_map',
  'Global Notes': 'global_note',
  'Storage': 'storage',
  'Help': 'help',
};

export const DOMAIN_DESCRIPTIONS: Record<string, string> = {
  sales_order: 'Sales orders, quotes, confirmations, picking, shipments, and order lifecycle',
  purchase_order: 'Purchase orders, supplier ordering, receiving status, and order lifecycle',
  sales_invoice: 'Sales invoices, credit notes, external sync, and AR posting',
  purchase_invoice: 'Purchase invoices, vendor bills, debit notes, and AP posting',
  sales_return: 'Customer returns, return inspections, and credit resolutions',
  purchase_return: 'Supplier returns, return shipments, and debit note resolutions',
  unified_return: 'Unified cross-channel return lookup and management',
  transfer_order: 'Inter-warehouse transfer orders, picking, and transit shipments',
  manufacturing: 'Manufacturing settings, work orders, component allocation, and builds',
  stocktake: 'Physical inventory stocktake counts, variances, and adjustments',
  customer: 'Customer master records, credit holds, and customer groups',
  supplier: 'Supplier master records, terms, and supplier groups',
  product: 'Products, SKUs, BOMs, UoMs, pricing, and images',
  warehouse: 'Warehouses, bins, inventory levels, putaway, and goods received',
  fulfillment: 'Order stock allocations, picking workflows, and outbound shipments',
  general_ledger: 'Chart of accounts, journal entries, fiscal periods, cost centers, exchange rates, and financial reports',
  banking: 'Bank feeds, bank statements, and transaction reconciliation',
  auth: 'Authentication, login, JWT refresh, password resets, and 2FA',
  api_key: 'Service API key creation, scopes, rotation, and revocation',
  webhooks: 'Outbound webhook subscriptions, deliveries, replay, outbox admin, and custom event publishing',
  users: 'User accounts, roles, permissions, and team access management',
  settings: 'Organization configuration, trading terms, UoMs, pricing matrices, licensing, and user preferences',
  reporting: 'Business reports, PDF templates, and report data sources',
  email: 'Outbound email queue, retry, and dismissal management',
  setup: 'Initial system setup, onboarding checks, and CSV import workflows',
  system: 'Platform dashboard, health, telemetry, llms.txt, macros, and metadata',
  meta: 'Platform metadata including entity state machine definitions',
  payment: 'Customer/supplier payments, reconciliations, and allocations',
  contact: 'CRM contacts linked to organizations, customers, and suppliers',
  delivery_address: 'Shipping and delivery addresses',
  tax: 'Tax codes, tax groups, and tax compliance rules',
  organization: 'Organizations, actors, and organization notes',
  project: 'Projects, tasks, resources, billing, and project ledger',
  opportunity: 'Sales pipeline opportunities and stage transitions',
  crm_activity: 'CRM calls, meetings, tasks, and activity logs',
  crm_map: 'CRM geospatial mapping and territory views',
  global_note: 'Cross-entity notes and annotations',
  storage: 'Uploaded files, images, and attachment retrieval',
  help: 'In-app help documentation endpoints',
};

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

export interface OpenApiParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie' | string;
  required?: boolean;
  description?: string;
  schema?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface OpenApiOperation {
  operationId?: string;
  tags?: string[];
  summary?: string;
  description?: string;
  parameters?: OpenApiParameter[];
  requestBody?: {
    required?: boolean;
    description?: string;
    content?: Record<string, { schema?: Record<string, unknown> }>;
  };
  responses?: Record<
    string,
    {
      description?: string;
      content?: Record<string, { schema?: Record<string, unknown> }>;
    }
  >;
  security?: Array<Record<string, string[]>>;
}

export interface OpenApiSpec {
  openapi?: string;
  info?: { title?: string; version?: string };
  servers?: Array<{ url?: string; description?: string }>;
  security?: Array<Record<string, string[]>>;
  paths?: Record<string, Record<string, unknown>>;
  components?: {
    schemas?: Record<string, unknown>;
    parameters?: Record<string, unknown>;
    requestBodies?: Record<string, unknown>;
    responses?: Record<string, unknown>;
    securitySchemes?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export interface SafetyHints {
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
}

export interface ToolEndpointMeta {
  name: string;
  operationId: string;
  method: string;
  path: string;
  domain: string;
  tag: string;
  summary: string;
  description: string;
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
  parameters: OpenApiParameter[];
  requestBody?: OpenApiOperation['requestBody'];
  responses?: OpenApiOperation['responses'];
  security: Array<Record<string, string[]>>;
}

export interface ToolRegistry {
  tools: Map<string, ToolEndpointMeta>;
  domains: Map<string, ToolEndpointMeta[]>;
  spec: OpenApiSpec;
}

export interface CompactEndpointSummary {
  name: string;
  method: string;
  path: string;
  summary: string;
  domain?: string;
  readOnly: boolean;
  destructive?: boolean;
}

export function sanitizeIdentifier(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function inferSafetyHints(method: string, routePath: string): SafetyHints {
  const m = method.toLowerCase();
  const readOnly = m === 'get' || m === 'head';
  const destructive =
    !readOnly &&
    (m === 'delete' || /cancel|void|archive|purge|clear|revoke|disable|post|submit/i.test(routePath));
  const idempotent = m === 'get' || m === 'head' || m === 'put' || m === 'delete';
  return { readOnly, destructive, idempotent };
}

function camelToSnake(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function deriveToolName(operationId: string, domain: string): string {
  const cleanDomain = sanitizeIdentifier(domain);
  const parts = operationId.split('_');
  const methodPart = parts.length > 1 ? parts.slice(1).join('_') : operationId;
  const snakeMethod = sanitizeIdentifier(camelToSnake(methodPart));

  const controllerClass = operationId.includes('_') ? parts[0] : '';
  const controllerPrefix = controllerClass.replace(/Controller$/, '');
  let snakeController = sanitizeIdentifier(camelToSnake(controllerPrefix));

  if (
    snakeController &&
    !snakeController.endsWith('ss') &&
    !snakeController.endsWith('us') &&
    !snakeController.endsWith('is')
  ) {
    if (snakeController.endsWith('ies')) {
      snakeController = `${snakeController.slice(0, -3)}y`;
    } else if (snakeController.endsWith('s')) {
      snakeController = snakeController.slice(0, -1);
    }
  }

  if (cleanDomain.endsWith('order') && snakeController.startsWith('order_')) {
    snakeController = snakeController.slice('order_'.length);
  }

  const isPrimaryController =
    (cleanDomain === 'sales_order' && snakeController === 'order') ||
    (cleanDomain === 'purchase_order' && snakeController === 'purchase_order') ||
    (cleanDomain === 'sales_invoice' && snakeController === 'sales_invoice') ||
    (cleanDomain === 'purchase_invoice' && snakeController === 'purchase_invoice') ||
    (cleanDomain === 'customer' && snakeController === 'customer') ||
    (cleanDomain === 'supplier' && snakeController === 'supplier') ||
    (cleanDomain === 'product' && snakeController === 'product') ||
    (cleanDomain === 'warehouse' && snakeController === 'inventory') ||
    (cleanDomain === 'system' && snakeController === 'system') ||
    (cleanDomain === 'email' && snakeController === 'email') ||
    (cleanDomain === 'general_ledger' && snakeController === 'gl') ||
    snakeController === cleanDomain ||
    snakeController === `${cleanDomain}s`;

  if (isPrimaryController) {
    return sanitizeIdentifier(`${cleanDomain}_${snakeMethod}`);
  }

  if (snakeController.startsWith(`${cleanDomain}_`)) {
    snakeController = snakeController.slice(cleanDomain.length + 1);
  } else {
    const firstWordOfDomain = cleanDomain.split('_')[0];
    if (firstWordOfDomain && snakeController.startsWith(`${firstWordOfDomain}_`)) {
      snakeController = snakeController.slice(firstWordOfDomain.length + 1);
    }
  }

  const combined = snakeController
    ? `${cleanDomain}_${snakeController}_${snakeMethod}`
    : `${cleanDomain}_${snakeMethod}`;
  return sanitizeIdentifier(combined);
}

function mergeParameters(
  pathLevel: unknown,
  opLevel: unknown,
): OpenApiParameter[] {
  const merged = new Map<string, OpenApiParameter>();
  for (const list of [pathLevel, opLevel]) {
    if (!Array.isArray(list)) continue;
    for (const rawParam of list) {
      if (!rawParam || typeof rawParam !== 'object') continue;
      const param = rawParam as OpenApiParameter;
      if (!param.name || !param.in) continue;
      merged.set(`${param.in}:${param.name}`, param);
    }
  }
  return Array.from(merged.values());
}

export function buildToolRegistry(openApiSpec: OpenApiSpec): ToolRegistry {
  if (!openApiSpec || typeof openApiSpec !== 'object' || !openApiSpec.paths) {
    throw new Error('Invalid OpenAPI specification: missing paths object');
  }

  const tools = new Map<string, ToolEndpointMeta>();
  const domains = new Map<string, ToolEndpointMeta[]>();
  const rootSecurity = Array.isArray(openApiSpec.security) ? openApiSpec.security : [];

  for (const [routePath, rawPathItem] of Object.entries(openApiSpec.paths)) {
    if (!rawPathItem || typeof rawPathItem !== 'object') continue;
    const pathItem = rawPathItem as Record<string, unknown>;
    const pathParameters = pathItem['parameters'];

    for (const [rawMethod, rawOp] of Object.entries(pathItem)) {
      const method = rawMethod.toLowerCase();
      if (!HTTP_METHODS.has(method)) continue;
      if (!rawOp || typeof rawOp !== 'object') continue;

      const operation = rawOp as OpenApiOperation;
      if (!operation.operationId) continue;

      const tag = operation.tags?.[0] || 'Misc';
      const domain = DOMAIN_MAP[tag] ?? sanitizeIdentifier(tag);

      if (!domain || !TOOL_NAME_REGEX.test(domain)) {
        throw new Error(
          `Invalid derived domain "${domain}" for tag "${tag}" on ${method.toUpperCase()} ${routePath}`,
        );
      }

      const toolName = deriveToolName(operation.operationId, domain);

      if (!TOOL_NAME_REGEX.test(toolName)) {
        throw new Error(
          `Invalid tool name "${toolName}" derived from operationId "${operation.operationId}" (${method.toUpperCase()} ${routePath}); must match ${TOOL_NAME_REGEX}`,
        );
      }

      if (RESERVED_NATIVE_TOOLS.has(toolName)) {
        throw new Error(
          `Tool name collision with reserved native MCP tool "${toolName}" (operationId "${operation.operationId}")`,
        );
      }

      const existing = tools.get(toolName);
      if (existing) {
        throw new Error(
          `Tool name collision detected for "${toolName}": "${existing.operationId}" (${existing.method.toUpperCase()} ${existing.path}) vs "${operation.operationId}" (${method.toUpperCase()} ${routePath})`,
        );
      }

      const safetyHints = inferSafetyHints(method, routePath);
      const summary = (operation.summary || operation.description || `Call ${operation.operationId}`).trim();
      const description = (operation.description || operation.summary || summary).trim();
      const parameters = mergeParameters(pathParameters, operation.parameters);
      const security =
        operation.security !== undefined ? operation.security : rootSecurity;

      const meta: ToolEndpointMeta = {
        name: toolName,
        operationId: operation.operationId,
        method,
        path: routePath,
        domain,
        tag,
        summary,
        description,
        readOnly: safetyHints.readOnly,
        destructive: safetyHints.destructive,
        idempotent: safetyHints.idempotent,
        parameters,
        requestBody: operation.requestBody,
        responses: operation.responses,
        security,
      };

      tools.set(toolName, meta);
      if (!domains.has(domain)) {
        domains.set(domain, []);
      }
      domains.get(domain)!.push(meta);
    }
  }

  for (const list of domains.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  return { tools, domains, spec: openApiSpec };
}

function lookupJsonPointer(root: unknown, pointer: string): unknown {
  if (!pointer.startsWith('#/')) return undefined;
  const segments = pointer
    .slice(2)
    .split('/')
    .map((s) => decodeURIComponent(s).replace(/~1/g, '/').replace(/~0/g, '~'));

  let current: unknown = root;
  for (const seg of segments) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}

const MAX_SCHEMA_DEPTH = 30;

export function resolveSchemaRefs(
  schema: unknown,
  spec: OpenApiSpec,
  visitedRefs: Set<string> = new Set(),
  depth: number = 0,
): unknown {
  if (schema === null || schema === undefined || typeof schema !== 'object') {
    return schema;
  }

  if (depth >= MAX_SCHEMA_DEPTH) {
    return { truncated: true, reason: 'max_depth_reached' };
  }

  if (Array.isArray(schema)) {
    return schema.map((item) => resolveSchemaRefs(item, spec, visitedRefs, depth + 1));
  }

  const record = schema as Record<string, unknown>;
  const ref = typeof record['$ref'] === 'string' ? record['$ref'] : undefined;

  if (ref) {
    if (visitedRefs.has(ref)) {
      const siblingMeta: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(record)) {
        if (k !== '$ref') siblingMeta[k] = v;
      }
      return {
        ...siblingMeta,
        $ref: ref,
        circular: true,
      };
    }

    const target = lookupJsonPointer(spec, ref);
    if (target === undefined) {
      return { ...record, unresolvedRef: true };
    }

    const nextVisited = new Set(visitedRefs);
    nextVisited.add(ref);
    const resolvedTarget = resolveSchemaRefs(target, spec, nextVisited, depth + 1);

    const siblings: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (k !== '$ref') {
        siblings[k] = resolveSchemaRefs(v, spec, visitedRefs, depth + 1);
      }
    }

    if (resolvedTarget && typeof resolvedTarget === 'object' && !Array.isArray(resolvedTarget)) {
      return {
        ...(resolvedTarget as Record<string, unknown>),
        ...siblings,
      };
    }
    return resolvedTarget;
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const resolvedProps: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        resolvedProps[propName] = resolveSchemaRefs(propSchema, spec, visitedRefs, depth + 1);
      }
      out['properties'] = resolvedProps;
    } else if (key === 'items' || key === 'additionalProperties' || key === 'not') {
      out[key] =
        typeof value === 'boolean'
          ? value
          : resolveSchemaRefs(value, spec, visitedRefs, depth + 1);
    } else if ((key === 'allOf' || key === 'oneOf' || key === 'anyOf' || key === 'prefixItems') && Array.isArray(value)) {
      out[key] = value.map((item) => resolveSchemaRefs(item, spec, visitedRefs, depth + 1));
    } else if (typeof value === 'object' && value !== null) {
      out[key] = resolveSchemaRefs(value, spec, visitedRefs, depth + 1);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface DomainOverview {
  domain: string;
  endpointCount: number;
  readOnlyCount: number;
  tags: string[];
  description: string;
}

export function listDomains(registry: ToolRegistry): DomainOverview[] {
  return Array.from(registry.domains.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, endpoints]) => {
      const tags = Array.from(new Set(endpoints.map((e) => e.tag))).sort();
      const readOnlyCount = endpoints.filter((e) => e.readOnly).length;
      return {
        domain,
        endpointCount: endpoints.length,
        readOnlyCount,
        tags,
        description: DOMAIN_DESCRIPTIONS[domain] || `${tags.join(', ')} API operations`,
      };
    });
}

export interface SearchEndpointsOptions {
  query?: string;
  domain?: string;
  method?: string;
  read_only_only?: boolean;
  limit?: number;
}

export interface SearchEndpointsResult {
  total: number;
  returned: number;
  endpoints: CompactEndpointSummary[];
}

export function searchEndpoints(
  registry: ToolRegistry,
  options: SearchEndpointsOptions = {},
): SearchEndpointsResult {
  const normalizedDomain = options.domain ? sanitizeIdentifier(options.domain) : undefined;
  const normalizedMethod = options.method ? options.method.trim().toLowerCase() : undefined;
  const readOnlyOnly = options.read_only_only === true;
  const rawLimit =
    options.limit !== undefined && Number.isFinite(Number(options.limit))
      ? Number(options.limit)
      : 25;
  const limit = Math.min(Math.max(Math.trunc(rawLimit), 1), 100);
  const tokens = (options.query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const candidates = normalizedDomain
    ? registry.domains.get(normalizedDomain) ?? []
    : Array.from(registry.tools.values());

  const matches: ToolEndpointMeta[] = [];
  for (const ep of candidates) {
    if (normalizedMethod && ep.method !== normalizedMethod) continue;
    if (readOnlyOnly && !ep.readOnly) continue;

    if (tokens.length > 0) {
      const haystack = `${ep.name} ${ep.method} ${ep.path} ${ep.summary} ${ep.description} ${ep.tag} ${ep.operationId}`.toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) continue;
    }
    matches.push(ep);
  }

  matches.sort((a, b) => a.name.localeCompare(b.name));
  const sliced = matches.slice(0, limit);

  return {
    total: matches.length,
    returned: sliced.length,
    endpoints: sliced.map((ep) => ({
      name: ep.name,
      method: ep.method.toUpperCase(),
      path: ep.path,
      summary: ep.summary,
      domain: ep.domain,
      readOnly: ep.readOnly,
      destructive: ep.destructive,
    })),
  };
}

export interface ListDomainEndpointsOptions {
  limit?: number;
  offset?: number;
}

export interface ListDomainEndpointsResult {
  domain: string;
  total: number;
  offset: number;
  limit: number;
  returned: number;
  hasMore: boolean;
  nextOffset: number | null;
  note: string;
  endpoints: CompactEndpointSummary[];
}

export function listDomainEndpoints(
  registry: ToolRegistry,
  domain: string,
  options: ListDomainEndpointsOptions = {},
): ListDomainEndpointsResult | null {
  const normalizedDomain = sanitizeIdentifier(domain);
  const endpoints = registry.domains.get(normalizedDomain) ?? registry.domains.get(domain);
  if (!endpoints) {
    return null;
  }

  const rawLimit =
    options.limit !== undefined && Number.isFinite(Number(options.limit))
      ? Number(options.limit)
      : 40;
  const limit = Math.min(Math.max(Math.trunc(rawLimit), 1), 100);
  const rawOffset =
    options.offset !== undefined && Number.isFinite(Number(options.offset))
      ? Number(options.offset)
      : 0;
  const offset = Math.max(Math.trunc(rawOffset), 0);
  const slice = endpoints.slice(offset, offset + limit);
  const hasMore = offset + slice.length < endpoints.length;

  return {
    domain: normalizedDomain,
    total: endpoints.length,
    offset,
    limit,
    returned: slice.length,
    hasMore,
    nextOffset: hasMore ? offset + slice.length : null,
    note: 'Call get_endpoint_schema({ endpoint_name }) to inspect full parameters and request body before calling call_herobm_api.',
    endpoints: slice.map((ep) => ({
      name: ep.name,
      method: ep.method.toUpperCase(),
      path: ep.path,
      summary: ep.summary,
      readOnly: ep.readOnly,
    })),
  };
}

export interface ResolvedParameterInfo {
  name: string;
  required: boolean;
  description?: string;
  schema: unknown;
}

export interface EndpointSchemaDetails {
  name: string;
  operationId: string;
  domain: string;
  tag: string;
  method: string;
  path: string;
  summary: string;
  description: string;
  safetyHints: SafetyHints;
  security: Array<Record<string, string[]>>;
  parameters: {
    path: ResolvedParameterInfo[];
    query: ResolvedParameterInfo[];
    header: ResolvedParameterInfo[];
    cookie: ResolvedParameterInfo[];
  };
  body: {
    required: boolean;
    contentType: string | null;
    schema: unknown;
  } | null;
  responses: Record<
    string,
    {
      description?: string;
      contentTypes: string[];
      schema?: unknown;
    }
  >;
  usageHint: string;
}

export function getEndpointSchema(
  registry: ToolRegistry,
  endpointName: string,
): EndpointSchemaDetails | null {
  const meta = registry.tools.get(endpointName);
  if (!meta) return null;

  const groupedParams: EndpointSchemaDetails['parameters'] = {
    path: [],
    query: [],
    header: [],
    cookie: [],
  };

  for (const rawParam of meta.parameters) {
    const resolvedParam = resolveSchemaRefs(rawParam, registry.spec) as OpenApiParameter;
    const entry: ResolvedParameterInfo = {
      name: resolvedParam.name,
      required: Boolean(resolvedParam.required),
      ...(resolvedParam.description ? { description: resolvedParam.description } : {}),
      schema: resolvedParam.schema
        ? resolveSchemaRefs(resolvedParam.schema, registry.spec)
        : { type: 'string' },
    };

    if (resolvedParam.in === 'path') groupedParams.path.push(entry);
    else if (resolvedParam.in === 'query') groupedParams.query.push(entry);
    else if (resolvedParam.in === 'header') groupedParams.header.push(entry);
    else if (resolvedParam.in === 'cookie') groupedParams.cookie.push(entry);
  }

  let body: EndpointSchemaDetails['body'] = null;
  if (meta.requestBody) {
    const resolvedBody = resolveSchemaRefs(meta.requestBody, registry.spec) as NonNullable<
      OpenApiOperation['requestBody']
    >;
    const content = resolvedBody.content || {};
    const contentType =
      content['application/json'] !== undefined
        ? 'application/json'
        : Object.keys(content)[0] ?? null;
    const rawBodySchema = contentType ? content[contentType]?.schema : undefined;
    body = {
      required: Boolean(resolvedBody.required),
      contentType,
      schema: rawBodySchema ? resolveSchemaRefs(rawBodySchema, registry.spec) : null,
    };
  }

  const responses: EndpointSchemaDetails['responses'] = {};
  for (const [statusCode, rawResp] of Object.entries(meta.responses || {})) {
    const resolvedResp = resolveSchemaRefs(rawResp, registry.spec) as {
      description?: string;
      content?: Record<string, { schema?: unknown }>;
    };
    const contentTypes = Object.keys(resolvedResp?.content || {});
    const jsonSchema = resolvedResp?.content?.['application/json']?.schema;
    responses[statusCode] = {
      ...(resolvedResp?.description ? { description: resolvedResp.description } : {}),
      contentTypes,
      ...(jsonSchema !== undefined
        ? { schema: resolveSchemaRefs(jsonSchema, registry.spec) }
        : {}),
    };
  }

  return {
    name: meta.name,
    operationId: meta.operationId,
    domain: meta.domain,
    tag: meta.tag,
    method: meta.method.toUpperCase(),
    path: meta.path,
    summary: meta.summary,
    description: meta.description,
    safetyHints: {
      readOnly: meta.readOnly,
      destructive: meta.destructive,
      idempotent: meta.idempotent,
    },
    security: meta.security,
    parameters: groupedParams,
    body,
    responses,
    usageHint: `Call call_herobm_api with endpoint_name="${meta.name}" and arguments containing { path, query, header, body } (or flat parameter keys).`,
  };
}

export function joinMcpApiUrl(baseUrl: string, urlPath: string): string {
  const trimmedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
  if (
    trimmedBase.endsWith('/api') &&
    (normalizedPath === '/api' ||
      normalizedPath.startsWith('/api/') ||
      normalizedPath.startsWith('/api?'))
  ) {
    return `${trimmedBase}${normalizedPath.slice(4)}`;
  }
  if (trimmedBase.endsWith('/api') && normalizedPath === '/llms.txt') {
    return `${trimmedBase.slice(0, -4)}/llms.txt`;
  }
  return `${trimmedBase}${normalizedPath}`;
}

export function buildRequestUrl(
  apiBaseUrl: string,
  routePath: string,
  pathParams?: Record<string, unknown>,
  queryParams?: Record<string, unknown>,
): string {
  let resolvedPath = routePath;

  if (pathParams) {
    for (const [key, value] of Object.entries(pathParams)) {
      if (value === undefined || value === null) continue;
      resolvedPath = resolvedPath.replace(
        new RegExp(`\\{${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`, 'g'),
        encodeURIComponent(String(value)),
      );
    }
  }

  const missingMatch = resolvedPath.match(/\{([^}]+)\}/);
  if (missingMatch) {
    throw new Error(`Missing required path parameter: "${missingMatch[1]}" for route "${routePath}"`);
  }

  const baseTarget = joinMcpApiUrl(apiBaseUrl, resolvedPath);
  const search = new URLSearchParams();
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined && item !== null) {
            search.append(key, String(item));
          }
        }
      } else {
        search.append(key, String(value));
      }
    }
  }

  const queryString = search.toString();
  return queryString ? `${baseTarget}?${queryString}` : baseTarget;
}
