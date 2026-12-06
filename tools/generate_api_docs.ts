import * as fs from 'fs';
import * as path from 'path';

const projectRoot = path.resolve(__dirname, '..');
const openApiFile = path.join(projectRoot, 'docs/developers/openapi.json');
const userDocFile = path.join(projectRoot, 'docs/user/api_reference.md');

interface OpenApiSpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  paths: Record<string, Record<string, {
    summary?: string;
    description?: string;
    tags?: string[];
    operationId?: string;
  }>>;
  tags?: Array<{ name: string; description?: string }>;
}

const devDocFile = path.join(projectRoot, 'docs/developers/api-overview.md');

function run() {
  console.log('Generating API Reference Documentation from openapi.json...');
  if (!fs.existsSync(openApiFile)) {
    console.error(`❌ ${openApiFile} not found. Run 'make dev-docs-api' first.`);
    process.exit(1);
  }

  const spec: OpenApiSpec = JSON.parse(fs.readFileSync(openApiFile, 'utf-8'));

  // Group endpoints by tag
  const tagMap: Record<string, Array<{ method: string; path: string; summary: string }>> = {};

  for (const [routePath, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (['get', 'post', 'put', 'patch', 'delete'].includes(method.toLowerCase())) {
        const tag = (op.tags && op.tags.length > 0) ? op.tags[0] : 'General';
        if (!tagMap[tag]) {
          tagMap[tag] = [];
        }
        tagMap[tag].push({
          method: method.toUpperCase(),
          path: routePath,
          summary: op.summary || op.description || '',
        });
      }
    }
  }

  const sortedTags = Object.keys(tagMap).sort();

  let tagSections = '';
  for (const tag of sortedTags) {
    const endpoints = tagMap[tag];
    const rows = endpoints.map((ep) => `| \`${ep.method}\` | \`${ep.path}\` | ${ep.summary.replace(/\|/g, '\\|')} |`).join('\n');
    tagSections += `\n### ${tag}\n\n| Method | Endpoint | Description |\n| :--- | :--- | :--- |\n${rows}\n`;
  }

  const totalEndpoints = Object.values(tagMap).reduce((acc, arr) => acc + arr.length, 0);

  const markdown = `---
id: api-reference
title: "REST API Reference & Catalog"
description: "RESTful API documentation, authentication, rate limits, error schemas, and endpoint catalog across ${sortedTags.length} domains."
category: "Developer"
order: 4
resource: "api_keys"
action: "read"
routes:
  - "/admin/developers"
tags: ["api", "rest", "swagger", "openapi", "endpoints", "developers", "integration"]
---

# REST API Reference

The HeroBM REST API provides programmatic access to master data, operational documents (Sales Orders, Invoices, Shipments, Purchase Orders), and financial ledgers.

---

## Authentication & Headers

All API requests (except public auth, health, telemetry, and \`/llms.txt\` endpoints) require an **API Key**, an \`httpOnly\` **Session Cookie** (\`herobm_session\`), or a **Bearer JWT Token**:

\`\`\`http
x-api-key: hbm_sk_<REDACTED>
Content-Type: application/json
Accept: application/json
\`\`\`

- **API Keys (Machine-to-Machine):** Supply via \`x-api-key: hbm_sk_...\` (recommended; required for legacy unprefixed 64-hex keys) or \`Authorization: Bearer hbm_sk_...\` (supported for \`hbm_sk_\`-prefixed keys).
- **Interactive Sessions:** The Ops Portal uses an \`httpOnly\` \`herobm_session\` cookie (8h TTL, CSRF-checked on state-changing requests); programmatic clients may supply \`Authorization: Bearer <JWT_ACCESS_TOKEN>\`.

### Generating API Keys
1. Go to **Technical** → **Developers** (\`/admin/developers\`).
2. In the **API Keys** section, click **+ Add Key**.
3. Select an assigned role (e.g. \`agent\`, \`viewer\`, or \`admin\`) and optionally configure least-privilege \`scopes\` (\`resource\` + \`action\`) and an \`expiresAt\` timestamp.
4. Copy the generated \`hbm_sk_...\` secret key (shown once).

---

## Interactive Swagger Documentation

OpenAPI documentation endpoints on the running API server:
- **OpenAPI 3.0 JSON Specification** (enabled by default via \`ENABLE_OPENAPI_JSON=true\`): [\`/api/openapi.json\`](/api/openapi.json)
- **Interactive Swagger UI** (disabled by default in production; set \`ENABLE_SWAGGER=true\`, auto-enabled by \`make dev-local\` / \`make prod-local\`): [\`/api/docs\`](/api/docs)

---

## Rate Limits & Error Handling

- **Rate Limits**: Unauthenticated and JWT requests are limited to **60 requests per minute** per IP address; authenticated API keys are limited to **1,000 requests per minute** per API key by default (configurable in Developer Settings). Responses include \`X-RateLimit-Limit\`, \`X-RateLimit-Remaining\`, \`X-RateLimit-Reset\`, and (on HTTP 429) \`Retry-After\`.
- **HTTP Status Codes**:
  - \`200 OK\` / \`201 Created\`: Request succeeded.
  - \`400 Bad Request\`: Malformed request body, validation error (\`VALIDATION_ERROR\`), or strict field-mask error (\`INVALID_FIELD_MASK\`).
  - \`401 Unauthorized\`: Missing or invalid API key, session cookie, or JWT token.
  - \`403 Forbidden\`: Insufficient role permissions or read-only mode (\`READ_ONLY_MODE_ACTIVE\`).
  - \`404 Not Found\`: Entity or endpoint not found.
  - \`409 Conflict\`: Duplicate record, state conflict, or idempotency conflict (\`IDEMPOTENCY_KEY_CONFLICT\`, \`IDEMPOTENCY_IN_PROGRESS\`).
  - \`412 Precondition Failed\`: Optimistic concurrency \`If-Match\` ETag mismatch (\`ETAG_MISMATCH\`).
  - \`422 Unprocessable Entity\`: Foreign key or domain rule violation.
  - \`429 Too Many Requests\`: Rate limit exceeded.
  - \`500 Internal Server Error\`: Unhandled server error.

Every error response follows \`ErrorResponseDto\` (\`statusCode\`, \`errorCode\`, \`message\`, \`fieldErrors?\`, \`hint?\`, \`requestId\`, \`timestamp\`, \`path\`) and correlates with the \`X-Request-Id\` response header.

---

## Agent Execution Primitives

- **Global Idempotency (\`Idempotency-Key\`):** Send \`Idempotency-Key: <unique-key>\` (max 255 chars) on \`POST\`, \`PATCH\`, \`PUT\`, or \`DELETE\` requests. Replays with the same payload return the cached response with \`Idempotency-Replayed: true\`; payload mismatches return \`409 IDEMPOTENCY_KEY_CONFLICT\`.
- **Nested Field Masking (\`?fields=\`):** Append \`?fields=id,customer.name,lines.sku\` to any JSON \`GET\` endpoint to project nested fields while preserving pagination envelopes. Unknown top-level fields emit \`X-FieldMask-Unknown-Fields\`, and \`?strictFields=true\` rejects unknown fields with \`400 INVALID_FIELD_MASK\` and an available-fields \`hint\`.
- **State-Machine Discovery (\`/api/meta/state-machines\`):** Query \`GET /api/meta/state-machines\` or \`GET /api/meta/state-machines/:entity/:currentState\` (or pass \`?include=_transitions\` on entity \`GET\` requests) to inspect valid transitions without trial-and-error.
- **Optimistic Concurrency (\`ETag\` / \`If-Match\`):** Core single-entity \`GET /:id\` endpoints emit a weak \`ETag\` header (\`W/"..."\`). Supply \`If-Match: <etag>\` on \`PATCH /:id\` to guard against stale updates (\`412 ETAG_MISMATCH\`).

---

## Core Endpoint Catalog (${totalEndpoints} Endpoints Across ${sortedTags.length} Domains)
${tagSections}
`;

  fs.writeFileSync(devDocFile, markdown, 'utf-8');
  console.log(`✅ Generated ${devDocFile} (${totalEndpoints} endpoints)`);

  // Remove obsolete duplicate in docs/user/ if present (ADV-302)
  if (fs.existsSync(userDocFile)) {
    fs.unlinkSync(userDocFile);
    console.log(`🗑️ Removed duplicate ${userDocFile}`);
  }
}

run();
