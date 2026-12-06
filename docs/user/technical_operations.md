---
id: technical-operations
title: "Developers, Outbox & System Health"
description: "Manage API keys, Webhooks, rate limits, email SMTP outbox, legacy database imports (ABM/Odoo/CSV), and system diagnostics."
category: "Developer"
order: 30
resource: "system_logs"
action: "read"
routes:
  - "/admin/developers"
  - "/admin/email/outbox"
  - "/admin/email/settings"
  - "/admin/import/csv"
  - "/admin/export/csv"
  - "/admin/import/abm"
  - "/admin/import/odoo"
  - "/admin/event-queue"
  - "/admin/system-logs"
  - "/admin/version"
tags: ["developers", "api", "webhooks", "email", "outbox", "import", "health", "logs", "rate-limits", "security"]
fields:
  key_hash:
    title: "API Key Hash"
    summary: "Bcrypt (cost 10) salted cryptographic hash of the access token stored in the database."
  prefix:
    title: "API Key Prefix"
    summary: "Public prefix used to identify tokens without storing cleartext."
  target_url:
    title: "Webhook Endpoint"
    summary: "Destination HTTPS URL receiving real-time JSON event payloads."
  event_types:
    title: "Webhook Event Subscriptions"
    summary: "JSON array of domain event names (e.g. sales_order.status_changed, payment.allocated)."
  job_type:
    title: "Pipeline Job Type"
    summary: "Migration pipeline type: CSV Import, Legacy ABM Database, or Odoo Database."
related:
  - "import-pipelines"
  - "admin-settings"
  - "admin-users"
  - "api-reference"
  - "webhooks-api"
  - "backup-and-recovery"
---

# Developers, Outbox & System Health

The **Technical** section provides enterprise tools for developer API key management, real-time Webhook event streaming, rate limit controls, outbound email delivery queues, database migrations, data import pipelines, and live system diagnostics.

---

## Technical Architecture & Outbox Worker

```mermaid
flowchart LR
    A[Business Action e.g. Order Confirmed] --> B[Atomic Transaction + Outbox Event]
    B --> C[Transactional herobm_core.outbox Table]
    C --> D[Outbox Dispatch Worker]
    D --> E[HTTP Webhook Endpoints]
    D --> F[SMTP Email Delivery Engine]
    D --> G[Audit Event Stream]
```

### 1. API Security & Key Hashing Architecture
* **Prefixed Cryptographic Tokens**: Newly generated API keys use the `hbm_sk_` prefix followed by 32 bytes of cryptographically secure random entropy (`hbm_sk_<64-hex>`).
* **Dual-Header Authentication**: Send API keys via `x-api-key: hbm_sk_...` (recommended; required for legacy unprefixed 64-hex keys) or `Authorization: Bearer hbm_sk_...`.
* **One-Time Secret Presentation**: The plaintext token is presented to the user **exactly once** in the secure Secret Modal.
* **Bcrypt Hash Storage & Lifecycle Controls**: The database stores only a **bcrypt hash (cost 10)** (`key_hash`) and an identification prefix (`prefix`). Keys support optional **resource scopes** (`scopes`, e.g. `sales-orders:read`, `products:*`), optional **expiration timestamps** (`expires_at`), and automatic **`last_used_at`** tracking.

### 2. Rate Limiting & Granular Route Throttling
* **Tiered Default Throughput**: Unauthenticated and JWT requests are limited to **60 requests per minute** per IP address (with stricter auth limits such as 5 req/min on `/auth/login`). Authenticated API keys receive a dedicated per-key bucket of **1,000 requests per minute** by default (configurable in Developer Settings).
* **Sliding Window & Standard Headers**: Tracks request velocity in rolling 60-second windows and emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` response headers.
* **429 Response Guardrail**: When an integration exceeds its quota, the API rejects requests with HTTP `429 Too Many Requests` and supplies a `Retry-After: <seconds>` response header.

### 3. Outbox Dispatch, Per-Endpoint Webhook Delivery & SMTP Queue
* **Transactional Guarantee**: Outbound notifications and emails are written directly to database outbox tables (`herobm_core.outbox`, `herobm_core.email_outbox`) in the same database transaction as business mutations.
* **Two-Stage Webhook Fan-Out**: Background workers claim outbox events and enqueue isolated per-endpoint delivery jobs tracked in `herobm_core.webhook_deliveries` (`pending`, `delivered`, `failed`, `dead_letter`) so one slow or failing subscriber never blocks other endpoints.
* **Standard Webhooks Signing & Secret Rotation**: Every webhook delivery includes Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature` with `v1,<base64>` HMAC-SHA256) alongside the legacy `x-herobm-signature` header. Rotating a webhook's signing secret (`POST /api/webhooks/:id/rotate-secret`) retains the previous secret for a 24-hour dual-signature grace window.
* **Wildcards, Testing & Replay**: Subscriptions support exact event types, `<entity>.*` domain wildcards (e.g. `sales_order.*`), and `*`. Operators can send synthetic test pings (`POST /api/webhooks/:id/test`), inspect per-delivery attempt logs (`GET /api/webhooks/:id/deliveries`), and replay failed or dead-lettered deliveries (`POST /api/webhooks/:id/deliveries/:deliveryId/replay`).

### 4. API Reliability & Discovery Features
* **Global Idempotency (`Idempotency-Key`)**: Mutating requests (`POST`, `PATCH`, `PUT`, `DELETE`) accept an `Idempotency-Key` header (backed by `herobm_core.idempotency_keys`) to safely retry without duplicate side effects.
* **Strict Request Validation & Correlation IDs**: All endpoints enforce strict DTO whitelisting (`UNKNOWN_PROPERTIES` on unrecognized fields) and attach an `X-Request-Id` correlation header to every response and structured error body.
* **Machine-Readable Discovery**: Live OpenAPI JSON is served at `/api/openapi.json`, an AI-friendly index at `/llms.txt`, and live workflow state machines at `GET /api/meta/state-machines`.

### 5. Database-Level Immutability Architecture
HeroBM enforces unconditional PostgreSQL `BEFORE DELETE` triggers (`herobm_core.prevent_financial_deletion`) across three compliance tiers:
* **Tier 1 (Perpetual Inventory & Bank Control)**: `inventory_ledger`, `goods_received`, `sales_order_shipments`, `transfer_order_shipments`, `bank_statement_lines`, `gl_reconciliations`, `gl_match_groups`.
* **Tier 2 (Universal Domain Audit Logs)**: `procurement_events`, `inventory_events`, `warehouse_events`, `master_data_events`, `user_events`, `reconciliation_events`, `group_events`, `email_events`, `business_report_events`, `integration_events`.
* **Tier 3 (Historical Financial Parameters)**: `exchange_rates`, `gl_fiscal_periods`.

---

## Step-by-Step Workflows

### 1. Generating an API Key
1. Go to **Technical** → **Developers** (`/admin/developers`).
2. In the **API Keys** section, click **Generate API Key**.
3. Enter a **Key Name**, select the assigned **Role** (e.g. `agent` or `admin`), and optionally configure **Scopes** and an **Expiration Date**.
4. Click **Create Key**. Copy the generated `hbm_sk_...` secret key immediately from the **Secret Modal** (it cannot be retrieved again).

### 2. Registering & Managing a Webhook Subscription
1. In **Developers** (`/admin/developers`), scroll to the **Webhooks** card.
2. Click **Add Webhook**.
3. Enter the destination **Endpoint URL** (HTTPS in production) and select the subscribed **Event Topics** (exact events, `<entity>.*` wildcards, or `*`).
4. Save the subscription and copy the signing secret (`whsec_...`).
5. Use the test ping, delivery history, replay, and secret-rotation endpoints to verify connectivity and manage secret lifecycles without downtime.

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **API Key Name** | Descriptive label identifying the external application or system. |
| **API Key Prefix** | Public identifier prefix (e.g. `hbm_sk_...`). |
| **Assigned Role** | Casbin RBAC role governing API endpoint authorizations. |
| **Scopes** | Optional fine-grained resource/action allowlist restricting the key within its role. |
| **Expires At** | Optional UTC timestamp after which the API key is automatically rejected. |
| **Last Used At** | Most recent timestamp the API key successfully authenticated a request. |
| **Rate Limit** | Maximum allowed requests per 60-second sliding window (60/min IP default; 1,000/min per API key). |
| **Target URL** | Destination HTTPS endpoint receiving webhook payloads. |
| **Outbox Status** | Event relay state (`Pending`, `Sent`, `Failed`). |
| **Delivery Status** | Per-endpoint webhook delivery state (`pending`, `delivered`, `failed`, `dead_letter`). |
| **System Version** | Active Git commit hash and release deployment timestamp. |
