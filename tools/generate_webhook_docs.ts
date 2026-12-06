import * as fs from 'fs';
import * as path from 'path';

const projectRoot = path.resolve(__dirname, '..');
const sourceFile = path.join(projectRoot, 'packages/shared/src/event-types.ts');
const devDocFile = path.join(projectRoot, 'docs/developers/webhooks.md');

function extractOutboxEvents(source: string): string[] {
  const regex = /OUTBOX_EVENT_TYPES:\s*ReadonlySet<string>\s*=\s*new\s*Set\(\[([\s\S]*?)\]\);/;
  const match = source.match(regex);
  if (!match) {
    throw new Error('Could not find OUTBOX_EVENT_TYPES in ' + sourceFile);
  }

  const arrayContent = match[1];
  const events: string[] = [];
  const eventRegex = /'([^']+)'/g;
  let m;
  while ((m = eventRegex.exec(arrayContent)) !== null) {
    events.push(m[1]);
  }
  return events;
}

function extractCanonicalAliases(source: string): Array<{ canonical: string; legacy: string }> {
  const regex = /WEBHOOK_CANONICAL_TO_LEGACY:\s*Readonly<Record<string,\s*string>>\s*=\s*\{([\s\S]*?)\}\s*as const;/;
  const match = source.match(regex);
  if (!match) {
    throw new Error('Could not find WEBHOOK_CANONICAL_TO_LEGACY in ' + sourceFile);
  }

  const pairs: Array<{ canonical: string; legacy: string }> = [];
  const pairRegex = /'([^']+)'\s*:\s*'([^']+)'/g;
  let m;
  while ((m = pairRegex.exec(match[1])) !== null) {
    pairs.push({ canonical: m[1], legacy: m[2] });
  }
  return pairs;
}

function generateMarkdown(
  events: string[],
  aliases: Array<{ canonical: string; legacy: string }>,
): string {
  // Group by entity
  const entityMap: Record<string, string[]> = {};
  for (const evt of events) {
    const [entity, action] = evt.split('.');
    if (!entity || !action) continue;
    if (!entityMap[entity]) {
      entityMap[entity] = [];
    }
    entityMap[entity].push(action);
  }

  // Sort entities alphabetically
  const sortedEntities = Object.keys(entityMap).sort();

  const tableRows = sortedEntities.map((entity) => {
    const actions = entityMap[entity].sort().map((a) => `\`${a}\``).join(', ');
    return `| \`${entity}\` | ${actions} |`;
  }).join('\n');

  const aliasRows = aliases
    .slice()
    .sort((a, b) => a.canonical.localeCompare(b.canonical))
    .map(
      ({ canonical, legacy }) =>
        `| \`${canonical}\` | \`${legacy}\` *(deprecated)* | Bidirectional match; prefer canonical name for new integrations. |`,
    )
    .join('\n');

  return `---
id: webhooks-api
title: "Webhooks API Reference"
description: "Real-time event subscriptions, payload schemas, event matrix, signature verification, and delivery retry policies."
category: "Developer"
order: 3
resource: "webhooks"
action: "read"
routes:
  - "/admin/developers"
tags: ["webhooks", "api", "events", "integration", "outbox", "developers", "hmac"]
---

# Webhooks API Reference

Webhooks allow external applications to receive real-time HTTP POST notifications when state changes or operational events occur in HeroBM.

---

## Configuration & Subscription

To create and manage webhook endpoints:
1. Navigate to **Technical** → **Developers** (\`/admin/developers\`).
2. Scroll to the **Webhooks** section.
3. Click **+ Add Webhook**.
4. Enter your destination **Target URL** (e.g. \`https://api.yourdomain.com/webhooks/herobm\`).
5. Select the event types to subscribe to (e.g. \`sales_order.*\`, \`payment.allocated\`, \`goods_received.*\`, \`external.*\`, or \`*\` for all events).
6. Copy and store the generated **Secret Key** (\`whsec_...\`) for HMAC signature validation.

### Supported Subscription Patterns & Discovery

Webhook subscriptions (\`POST /api/webhooks\`, \`PATCH /api/webhooks/:id\`) strictly validate every entry in \`eventTypes\`:
- \`*\` — Global wildcard (all outbox and custom external events)
- \`<entity>.*\` — Entity wildcard matching all events for a registered entity prefix (e.g. \`sales_order.*\`, \`payment.*\`, \`goods_received.*\`)
- Exact canonical or legacy event name from \`GET /api/webhooks/events\` / \`WEBHOOK_EVENT_ALIASES\` (e.g. \`payment.allocated\` or legacy \`payment.payment_allocated\`)
- \`external.*\` or \`external.<name>\` (matching \`/^external\\.[a-z0-9_.-]{1,100}$/i\`)

Canonical and legacy event names match **bidirectionally** across subscription validation, worker outbox routing, and \`WebhookReceiver\` handlers (for example, subscribing to \`goods_received.*\` or \`goods_received.created\` matches \`warehouse.receipt_created\`, and vice versa).

Invalid or unregistered event patterns are rejected with \`400 Bad Request\`.

### Webhook Lifecycle, Testing, Secret Rotation & Replay API

| Endpoint | Description |
| :--- | :--- |
| \`GET /api/webhooks/:id\` | Retrieve a single webhook subscription (masked secret + rotation expiry). |
| \`PATCH /api/webhooks/:id\` | Partially update \`targetUrl\`, \`eventTypes\`, \`isActive\`, or \`description\` (\`PUT /api/webhooks/:id\` is deprecated). |
| \`POST /api/webhooks/:id/test\` | Send a synchronous signed \`webhook.test\` ping (SSRF-checked, 10s timeout) and record delivery latency/status. |
| \`POST /api/webhooks/:id/rotate-secret\` | Generate a new \`whsec_...\` secret while keeping the previous secret valid for \`graceHours\` (0–168h, default 24h). |
| \`GET /api/webhooks/:id/deliveries\` | List cursor-paginated delivery attempts (\`status\`, \`httpStatus\`, \`latencyMs\`, \`responseSnippet\`, \`lastError\`). |
| \`POST /api/webhooks/:id/deliveries/:deliveryId/replay\` | Enqueue an isolated replay delivery exclusively for the target webhook. |
| \`POST /api/settings/external-sync/events/:outboxId/retry\` | Reset an outbox event (\`processedAt = null\`, \`lockedUntil = null\`, \`lastError = null\`) for worker reprocessing. |

#### Synthetic \`webhook.test\` Ping Payload
\`POST /api/webhooks/:id/test\` delivers a synthetic \`webhook.test\` event (not persisted in \`outbox\`, recorded directly in \`webhook_deliveries\` with \`outboxId: null\`):

\`\`\`json
{
  "eventId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "eventType": "webhook.test",
  "entityId": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
  "entityType": "webhook",
  "entityDisplayName": "Production ERP order sync listener",
  "timestamp": "2026-11-29T12:00:00.000Z",
  "payload": {
    "webhookId": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
    "message": "HeroBM webhook test event",
    "triggeredBy": "admin"
  }
}
\`\`\`

### Publishing Custom External Events

Authenticated callers with \`events:write\` permission can publish custom external events via \`POST /api/events/publish\`:
- \`type\` **must** match \`external.<name>\` (\`/^external\\.[a-z0-9_.-]{1,100}$/i\`, e.g. \`external.crm_lead_captured\`). Core domain event names are rejected with \`400 Bad Request\`.
- \`entityDisplayName\` (optional, max 200 chars) populates the webhook envelope's \`entityDisplayName\`.
- \`payload\` is delivered cleanly without internal actor injection (actor attribution is recorded separately in the integration audit log).

---

## Payload Format & Envelope

Every webhook notification is delivered as an HTTP \`POST\` request with a JSON envelope:

\`\`\`json
{
  "eventId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "eventType": "sales_order.status_changed",
  "entityId": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
  "entityType": "sales_order",
  "entityDisplayName": "SO-2026-00124",
  "timestamp": "2026-08-19T12:00:00.000Z",
  "payload": {
    "orderNumber": "SO-2026-00124",
    "previousState": "draft",
    "newState": "confirmed",
    "customerId": "f8586ef0-bbc3-4af8-9c00-7b40dc25bbae",
    "totalAmount": 12450.00,
    "currencyCode": "AUD"
  }
}
\`\`\`

### Payload Envelope Fields

| Field | Type | Description |
| :--- | :--- | :--- |
| **\`eventId\`** | UUID v4 | Unique identifier for the specific event occurrence (for deduplication). |
| **\`eventType\`** | String | Event identifier in \`entity.action\` format (e.g. \`sales_order.created\`). |
| **\`entityId\`** | UUID v4 | Primary key ID of the affected domain object. |
| **\`entityType\`** | String | Domain object classification (e.g. \`sales_order\`, \`payment\`). |
| **\`entityDisplayName\`** | String | Human-readable identifier or title of the domain entity (e.g. \`SO-2026-00124\`, \`Acme Corp\`). |
| **\`timestamp\`** | ISO 8601 | UTC timestamp when the event was recorded. |
| **\`payload\`** | Object | Structured business data relevant to the event. |

---

## Security, Standard Webhooks & Replay Protection

HeroBM signs every outbound webhook delivery using **Standard Webhooks** headers alongside the legacy \`x-herobm-signature\` header:

| Header | Format | Description |
| :--- | :--- | :--- |
| **\`webhook-id\`** | UUID v4 | Unique delivery identifier (\`deliveryId\`) for idempotent receiver deduplication. |
| **\`webhook-timestamp\`** | Unix seconds | UTC epoch timestamp used to enforce a \`±300s\` replay protection window. |
| **\`webhook-signature\`** | \`v1,<base64>\` (space-delimited) | HMAC-SHA256 base64 signature of \`\${webhook-id}.\${webhook-timestamp}.\${rawBody}\`. During secret rotation grace windows, both \`v1,<newSig> v1,<oldSig>\` are included. |
| **\`x-herobm-signature\`** | Hex SHA-256 | Legacy HMAC-SHA256 hex digest of \`rawBody\` using the active secret. |
| **\`x-herobm-event-type\`** | String | Event type identifier (e.g. \`sales_order.created\`, \`webhook.test\`). |

### Verifying with \`@herobm/sdk/server\` (Recommended)

\`WebhookReceiver\` validates Standard Webhooks signatures, enforces the \`±300s\` replay window (\`toleranceSeconds\`), supports dual-secret rotation (\`previousSecret\`), provides typed \`on('sales_order.created', ...)\` handlers via \`HeroEventPayloadMap\`, and falls back to \`x-herobm-signature\` unless \`requireTimestamp: true\` is set:

\`\`\`typescript
import { WebhookReceiver } from '@herobm/sdk/server';

const receiver = new WebhookReceiver({
  secret: process.env.HEROBM_WEBHOOK_SECRET!,
  previousSecret: process.env.HEROBM_WEBHOOK_PREVIOUS_SECRET,
  toleranceSeconds: 300,
  requireTimestamp: true,
});

receiver.on('sales_order.created', async (event) => {
  console.log(event.payload.orderNumber);
});
\`\`\`

### Manual Verification (Standard Webhooks)

\`\`\`typescript
import * as crypto from 'crypto';

function verifyStandardWebhook(
  rawBody: string,
  webhookId: string,
  webhookTimestamp: string,
  signatureHeader: string,
  secretKey: string,
  toleranceSeconds = 300
): boolean {
  const ts = Number.parseInt(webhookTimestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSeconds) {
    return false;
  }

  const expected = \`v1,\${crypto
    .createHmac('sha256', secretKey)
    .update(\`\${webhookId}.\${webhookTimestamp}.\${rawBody}\`, 'utf-8')
    .digest('base64')}\`;
  const expectedBuf = Buffer.from(expected, 'utf8');

  return signatureHeader
    .trim()
    .split(/\\s+/)
    .some((token) => {
      const tokenBuf = Buffer.from(token, 'utf8');
      return tokenBuf.length === expectedBuf.length && crypto.timingSafeEqual(tokenBuf, expectedBuf);
    });
}
\`\`\`

---

## Supported Events Matrix

The following ${events.length} outbox event types are actively supported across ${sortedEntities.length} domain entity types:

| Entity Type | Supported Event Actions |
|-------------|--------------------------|
${tableRows}

### Canonical Event Aliases & Legacy Deprecation

To eliminate historical entity-stutter, inverted verb-noun, and split-namespace names without breaking existing subscribers, HeroBM maintains bidirectional aliases in \`WEBHOOK_EVENT_ALIASES\` (\`@herobm/shared\`). Legacy names below are **deprecated** for new integrations and will continue matching canonical subscriptions during the compatibility window:

| Canonical Event (Preferred) | Legacy Event (Deprecated) | Compatibility Behavior |
|-----------------------------|---------------------------|------------------------|
${aliasRows}

---

## CRM Domain Events & Webhook Schemas

HeroBM provides real-time webhook events across CRM commercial pipelines, stakeholder contacts, and human interactions.

### 1. Opportunity Events (\`opportunity.*\`)

Commercial opportunities trigger lifecycle events across deal stages, value adjustments, and stakeholder changes.

| Event Type | Trigger Description | Key Payload Attributes |
| :--- | :--- | :--- |
| **\`opportunity.created\`** | New commercial deal created via UI or API. | \`opportunityId\`, \`opportunityName\`, \`action: "opportunity_created"\` |
| **\`opportunity.updated\`** | Pipeline stage changed, estimated/actual value updated, win probability modified, or deal notes/contacts linked. | \`opportunityId\`, \`opportunityName\`, \`action: "opportunity_updated"\` (or \`"opportunity_contact_linked"\`, \`"opportunity_contact_unlinked"\`, \`"opportunity_archived"\`, \`"opportunity_unarchived"\`) |
| **\`opportunity.deleted\`** | Opportunity record deleted. | \`opportunityId\`, \`opportunityName\`, \`action: "opportunity_deleted"\` |

#### Sample Payload: \`opportunity.created\`
\`\`\`json
{
  "eventId": "a7b3c2d1-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
  "eventType": "opportunity.created",
  "entityId": "e1f2a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
  "entityType": "opportunity",
  "entityDisplayName": "Opportunity",
  "timestamp": "2026-09-04T10:30:00.000Z",
  "payload": {
    "action": "opportunity_created",
    "opportunityId": "e1f2a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "opportunityName": "Sydney Metro HVAC Modernization"
  }
}
\`\`\`

---

### 2. CRM Activity & Task Events (\`crm_activity.*\`)

CRM activities track human customer interactions (phone calls, emails, meetings, notes) and scheduled follow-up tasks.

| Event Type | Trigger Description | Key Payload Attributes |
| :--- | :--- | :--- |
| **\`crm_activity.created\`** | New interaction or task recorded. | \`activityId\`, \`activityType\`, \`subject\`, \`status\`, \`priority\`, \`organizationId\`, \`contactIds\` (array of attendee UUIDs), \`opportunityId\`, \`dueDate\`, \`assignedToUserId\` |
| **\`crm_activity.updated\`** | Activity details, subject, description, priority, or attendee contacts modified. | \`activityId\`, \`changes\` |
| **\`crm_activity.status_changed\`** | Follow-up task marked as completed or reopened. | \`activityId\`, \`previousStatus\`, \`newStatus\`, \`action\` (\`"crm_activity_completed"\` or \`"crm_activity_reopened"\`) |
| **\`crm_activity.deleted\`** | Activity or task deleted. | \`activityId\`, \`type\`, \`subject\`, \`action: "crm_activity_deleted"\` |

#### Multi-Contact Attendee Association (\`contactIds\`)
Activities support associating multiple contacts simultaneously via \`crm_activity_contacts\`. The \`contactIds\` array in the \`crm_activity.created\` payload catalogs all participating attendees (e.g. multi-stakeholder client meetings or team discovery calls).

#### Automatic Opportunity Contact Linking
When an activity linked to an Opportunity (\`opportunityId\`) includes contacts, those contacts are automatically registered into the Opportunity's stakeholder contact directory (\`opportunity_contacts\`) without duplicate entry.

#### Cross-Entity Audit Trails
When an activity is logged:
1. The primary event is emitted under \`crm_activity.created\`.
2. If linked to an Organization, an update audit event (\`organization.updated\`) is emitted against the Organization with activity summary metadata.
3. If contacts are linked (\`contactIds\`), an update audit event (\`contact.updated\`) is emitted against each participating Contact.
4. If linked to an Opportunity (\`opportunityId\`), an update audit event (\`opportunity.updated\`) is emitted against the Opportunity.

#### Sample Payload: \`crm_activity.created\` (Meeting with Multiple Attendees)
\`\`\`json
{
  "eventId": "2b3c4d5e-6f7a-8b9c-0d1e-2f3a4b5c6d7e",
  "eventType": "crm_activity.created",
  "entityId": "8f14e45f-da98-4cf2-8356-9a2d3c4e5b6a",
  "entityType": "crm_activity",
  "entityDisplayName": "MEETING: Discovery & Scope Review",
  "timestamp": "2026-09-04T11:00:00.000Z",
  "payload": {
    "action": "crm_activity_logged",
    "activityId": "8f14e45f-da98-4cf2-8356-9a2d3c4e5b6a",
    "activityType": "meeting",
    "subject": "Discovery & Scope Review",
    "status": "scheduled",
    "priority": "high",
    "organizationId": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
    "contactIds": [
      "c1d2e3f4-5a6b-7c8d-9e0f-1a2b3c4d5e6f",
      "d2e3f4a5-6b7c-8d9e-0f1a-2b3c4d5e6f7a"
    ],
    "opportunityId": "e1f2a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b",
    "dueDate": "2026-09-10T09:00:00.000Z",
    "assignedToUserId": "u1a2b3c4-d5e6-7f8a-9b0c-1d2e3f4a5b6c"
  }
}
\`\`\`

#### Sample Payload: \`crm_activity.status_changed\` (Task Completed)
\`\`\`json
{
  "eventId": "7a8b9c0d-1e2f-3a4b-5c6d-7e8f9a0b1c2d",
  "eventType": "crm_activity.status_changed",
  "entityId": "8f14e45f-da98-4cf2-8356-9a2d3c4e5b6a",
  "entityType": "crm_activity",
  "entityDisplayName": "TASK: Follow up on contract signature",
  "timestamp": "2026-09-04T11:15:00.000Z",
  "payload": {
    "action": "crm_activity_completed",
    "activityId": "8f14e45f-da98-4cf2-8356-9a2d3c4e5b6a",
    "previousStatus": "open",
    "newStatus": "completed"
  }
}
\`\`\`

---

### 3. Organization & Contact Events (\`organization.*\`, \`contact.*\`)

- **\`organization.*\`: Unified Business Entity Lifecycle**
  - \`organization.created\`, \`organization.updated\`, \`organization.deleted\`
  - Emitted when business account details, account ownership (\`owner_id\`), corporate hierarchy links (\`parent_company\`, \`subsidiary\`, \`partner\`), or trading accounts (Customer/Supplier) are configured.
- **\`contact.*\`: Contacts & Affiliations**
  - \`contact.created\`, \`contact.updated\`, \`contact.deleted\`
  - Emitted when contact personnel profiles, multi-company affiliations, or document dispatch routing tags (\`primary_for\`: \`billing\`, \`shipping\`, \`purchasing\`, \`sales\`, \`general\`) are modified.

---

## Delivery Isolation, Retries & Resilience

1. **Per-Subscriber Isolation**: Outbox events fan out into per-subscriber \`webhook-delivery\` jobs tracked in \`webhook_deliveries\`. A failure on one subscriber never causes duplicate retries for healthy subscribers.
2. **Success Expectation**: Your endpoint must respond with an HTTP \`2xx\` status code within 10 seconds.
3. **Exponential Backoff & Dead-Lettering**: Failed attempts retry with exponential backoff (up to 5 attempts) before transitioning to \`dead_letter\`.
4. **Delivery Inspection & Replay**: Inspect HTTP statuses, latencies, and response snippets via \`GET /api/webhooks/:id/deliveries\`, replay individual deliveries via \`POST /api/webhooks/:id/deliveries/:deliveryId/replay\`, or inspect the queue under **Technical** → **System Health** → **Event Queue** (\`/admin/event-queue\`).
`;
}

function run() {
  console.log('Generating Webhook Documentation from event-types.ts...');
  const source = fs.readFileSync(sourceFile, 'utf-8');
  const events = extractOutboxEvents(source);
  const aliases = extractCanonicalAliases(source);
  const markdown = generateMarkdown(events, aliases);

  fs.writeFileSync(devDocFile, markdown, 'utf-8');
  console.log(`✅ Generated ${devDocFile} (${events.length} events, ${aliases.length} aliases)`);
}

run();
