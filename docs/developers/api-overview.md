---
id: api-reference
title: "REST API Reference & Catalog"
description: "RESTful API documentation, authentication, rate limits, error schemas, and endpoint catalog across 38 domains."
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

All API requests (except public auth, health, telemetry, and `/llms.txt` endpoints) require an **API Key**, an `httpOnly` **Session Cookie** (`herobm_session`), or a **Bearer JWT Token**:

```http
x-api-key: hbm_sk_<REDACTED>
Content-Type: application/json
Accept: application/json
```

- **API Keys (Machine-to-Machine):** Supply via `x-api-key: hbm_sk_...` (recommended; required for legacy unprefixed 64-hex keys) or `Authorization: Bearer hbm_sk_...` (supported for `hbm_sk_`-prefixed keys).
- **Interactive Sessions:** The Ops Portal uses an `httpOnly` `herobm_session` cookie (8h TTL, CSRF-checked on state-changing requests); programmatic clients may supply `Authorization: Bearer <JWT_ACCESS_TOKEN>`.

### Generating API Keys
1. Go to **Technical** → **Developers** (`/admin/developers`).
2. In the **API Keys** section, click **+ Add Key**.
3. Select an assigned role (e.g. `agent`, `viewer`, or `admin`) and optionally configure least-privilege `scopes` (`resource` + `action`) and an `expiresAt` timestamp.
4. Copy the generated `hbm_sk_...` secret key (shown once).

---

## Interactive Swagger Documentation

OpenAPI documentation endpoints on the running API server:
- **OpenAPI 3.0 JSON Specification** (enabled by default via `ENABLE_OPENAPI_JSON=true`): [`/api/openapi.json`](/api/openapi.json)
- **Interactive Swagger UI** (disabled by default in production; set `ENABLE_SWAGGER=true`, auto-enabled by `make dev-local` / `make prod-local`): [`/api/docs`](/api/docs)

---

## Rate Limits & Error Handling

- **Rate Limits**: Unauthenticated and JWT requests are limited to **60 requests per minute** per IP address; authenticated API keys are limited to **1,000 requests per minute** per API key by default (configurable in Developer Settings). Responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and (on HTTP 429) `Retry-After`.
- **HTTP Status Codes**:
  - `200 OK` / `201 Created`: Request succeeded.
  - `400 Bad Request`: Malformed request body, validation error (`VALIDATION_ERROR`), or strict field-mask error (`INVALID_FIELD_MASK`).
  - `401 Unauthorized`: Missing or invalid API key, session cookie, or JWT token.
  - `403 Forbidden`: Insufficient role permissions or read-only mode (`READ_ONLY_MODE_ACTIVE`).
  - `404 Not Found`: Entity or endpoint not found.
  - `409 Conflict`: Duplicate record, state conflict, or idempotency conflict (`IDEMPOTENCY_KEY_CONFLICT`, `IDEMPOTENCY_IN_PROGRESS`).
  - `412 Precondition Failed`: Optimistic concurrency `If-Match` ETag mismatch (`ETAG_MISMATCH`).
  - `422 Unprocessable Entity`: Foreign key or domain rule violation.
  - `429 Too Many Requests`: Rate limit exceeded.
  - `500 Internal Server Error`: Unhandled server error.

Every error response follows `ErrorResponseDto` (`statusCode`, `errorCode`, `message`, `fieldErrors?`, `hint?`, `requestId`, `timestamp`, `path`) and correlates with the `X-Request-Id` response header.

---

## Agent Execution Primitives

- **Global Idempotency (`Idempotency-Key`):** Send `Idempotency-Key: <unique-key>` (max 255 chars) on `POST`, `PATCH`, `PUT`, or `DELETE` requests. Replays with the same payload return the cached response with `Idempotency-Replayed: true`; payload mismatches return `409 IDEMPOTENCY_KEY_CONFLICT`.
- **Nested Field Masking (`?fields=`):** Append `?fields=id,customer.name,lines.sku` to any JSON `GET` endpoint to project nested fields while preserving pagination envelopes. Unknown top-level fields emit `X-FieldMask-Unknown-Fields`, and `?strictFields=true` rejects unknown fields with `400 INVALID_FIELD_MASK` and an available-fields `hint`.
- **State-Machine Discovery (`/api/meta/state-machines`):** Query `GET /api/meta/state-machines` or `GET /api/meta/state-machines/:entity/:currentState` (or pass `?include=_transitions` on entity `GET` requests) to inspect valid transitions without trial-and-error.
- **Optimistic Concurrency (`ETag` / `If-Match`):** Core single-entity `GET /:id` endpoints emit a weak `ETag` header (`W/"..."`). Supply `If-Match: <etag>` on `PATCH /:id` to guard against stale updates (`412 ETAG_MISMATCH`).

---

## Core Endpoint Catalog (599 Endpoints Across 38 Domains)

### API Keys

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/api-keys` | List API Keys |
| `POST` | `/api/api-keys` | Create API Key |
| `GET` | `/api/api-keys/{id}` | Get API Key |
| `PATCH` | `/api/api-keys/{id}` | Update API Key |
| `DELETE` | `/api/api-keys/{id}` | Revoke API Key |

### Auth

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Login User |
| `POST` | `/api/auth/logout` | Logout User |
| `POST` | `/api/auth/2fa/verify-login` | Verify 2FA Login |
| `POST` | `/api/auth/2fa/setup` | Setup 2FA |
| `POST` | `/api/auth/2fa/enable` | Enable 2FA |
| `POST` | `/api/auth/2fa/disable` | Disable 2FA |
| `POST` | `/api/auth/2fa/backup-codes/regenerate` | Regenerate Backup Codes |
| `GET` | `/api/auth/2fa/status` | Get 2FA Status |
| `GET` | `/api/auth/me` | Get Current User |

### Banking & Reconciliation

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/gl/reconciliations` | Get Reconciliations |
| `POST` | `/api/gl/reconciliations` | Create Reconciliation |
| `GET` | `/api/gl/reconciliations/{id}` | Get Reconciliation |
| `DELETE` | `/api/gl/reconciliations/{id}` | Discard Reconciliation |
| `GET` | `/api/gl/reconciliations/{id}/unreconciled` | Get Unreconciled Lines |
| `POST` | `/api/gl/reconciliations/{id}/lines/{lineId}/toggle` | Toggle Line Status |
| `POST` | `/api/gl/reconciliations/{id}/post` | Post Reconciliation |
| `POST` | `/api/gl/reconciliations/{id}/adjustments` | Create Adjustment |
| `POST` | `/api/gl/bank-feeds/parse` | Parse CSV |
| `POST` | `/api/gl/bank-feeds/import` | Import CSV |
| `GET` | `/api/gl/bank-feeds/profiles` | Get Mapping Profiles |
| `POST` | `/api/gl/bank-feeds/profiles` | Create Mapping Profile |
| `PATCH` | `/api/gl/bank-feeds/profiles/{profileId}` | Update Mapping Profile |
| `PUT` | `/api/gl/bank-feeds/profiles/{profileId}` | Update Mapping Profile (Deprecated) |
| `DELETE` | `/api/gl/bank-feeds/profiles/{profileId}` | Delete Mapping Profile |
| `GET` | `/api/gl/bank-feeds/rules` | Get Rules |
| `POST` | `/api/gl/bank-feeds/rules` | Create Rule |
| `PATCH` | `/api/gl/bank-feeds/rules/{ruleId}` | Update Rule |
| `PUT` | `/api/gl/bank-feeds/rules/{ruleId}` | Update Rule (Deprecated) |
| `DELETE` | `/api/gl/bank-feeds/rules/{ruleId}` | Delete Rule |
| `GET` | `/api/gl/bank-statement/lines` | Get bank statement lines |
| `POST` | `/api/gl/bank-statement/lines/{id}/confirm-match` | Confirm a smart match |
| `POST` | `/api/gl/bank-statement/lines/{id}/manual-match` | Manually match a line |
| `POST` | `/api/gl/bank-statement/lines/bulk` | Create bank statement lines in bulk |
| `POST` | `/api/gl/bank-statement/match-bulk` | Bulk match bank statement lines and journal lines |
| `POST` | `/api/gl/bank-statement/auto-match` | Auto match bank statement lines |
| `POST` | `/api/gl/bank-statement/unmatch` | Unmatch items |
| `DELETE` | `/api/gl/bank-statement/lines/{id}` | Delete bank statement line |
| `GET` | `/api/gl/bank-statement/match-group/{matchGroupId}` | Get match group |

### CRM Activities

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/crm-activities` | Create CRM Activity |
| `GET` | `/api/crm-activities` | List CRM Activities |
| `GET` | `/api/crm-activities/{id}` | Get CRM Activity |
| `PATCH` | `/api/crm-activities/{id}` | Update CRM Activity |
| `DELETE` | `/api/crm-activities/{id}` | Delete CRM Activity |
| `PATCH` | `/api/crm-activities/{id}/complete` | Complete Task |
| `PATCH` | `/api/crm-activities/{id}/reopen` | Reopen Task |

### CRM Map

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/crm-map` | Get CRM Graph Map Data |

### Contacts

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/contacts` | List Contacts |
| `POST` | `/api/contacts` | Create Contact |
| `GET` | `/api/contacts/{id}` | Get Contact |
| `PATCH` | `/api/contacts/{id}` | Update Contact |
| `DELETE` | `/api/contacts/{id}` | Delete Contact |
| `POST` | `/api/contacts/{id}/archive` | Archive Contact |
| `POST` | `/api/contacts/{id}/unarchive` | Unarchive Contact |

### Customers

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/customers` | List Customers |
| `POST` | `/api/customers` | Create Customer |
| `GET` | `/api/customers/aged-balances` | Get Aged Balances |
| `GET` | `/api/customers/{id}` | Get Customer |
| `PATCH` | `/api/customers/{id}` | Update Customer |
| `GET` | `/api/customers/{id}/credit-assessment` | Get Credit Assessment |
| `PATCH` | `/api/customers/bulk-update` | Bulk Update Customers |
| `POST` | `/api/customers/{id}/archive` | Archive Customer |
| `POST` | `/api/customers/{id}/unarchive` | Unarchive Customer |
| `POST` | `/api/customers/{id}/email-document` | Email Customer Statement Document |
| `GET` | `/api/customer-groups` | List Customer Groups |
| `POST` | `/api/customer-groups` | Create Customer Group |
| `GET` | `/api/customer-groups/{id}` | Get Customer Group |
| `PATCH` | `/api/customer-groups/{id}` | Update Customer Group |
| `DELETE` | `/api/customer-groups/{id}` | Delete Customer Group |

### Delivery Addresses

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/delivery-addresses` | Create a new delivery address |
| `PATCH` | `/api/delivery-addresses/{id}` | Update an existing delivery address |
| `PUT` | `/api/delivery-addresses/{id}` | Update an existing delivery address (Deprecated) |
| `DELETE` | `/api/delivery-addresses/{id}` | Delete a delivery address |

### Emails

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/emails` | List emails |
| `POST` | `/api/emails/{id}/retry` | Retry a failed email |
| `POST` | `/api/emails/{id}/dismiss` | Dismiss a failed email |
| `GET` | `/api/emails/test-connection` | test-connection |

### Fulfillment & Shipments

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/sales-orders/picking-queue` | Get Picking Queue |
| `GET` | `/api/sales-orders/{id}/picking` | Get Picking Summary |
| `GET` | `/api/sales-orders/{id}/picking/barcodes` | Get Picking Barcodes |
| `POST` | `/api/sales-orders/{id}/picking/lines/{lineId}` | Pick Order Line |
| `DELETE` | `/api/sales-orders/{id}/picking/picks/{pickId}` | Cancel Pick |
| `GET` | `/api/sales-orders/shipping-queue` | Get Shipping Queue |
| `GET` | `/api/sales-orders/{id}/shipping-context` | Get Shipping Context |
| `POST` | `/api/sales-orders/{id}/shipments` | Create Shipment |
| `GET` | `/api/sales-orders/{id}/shipments` | Find Order Shipments |
| `GET` | `/api/sales-orders/{id}/shipments/{shipmentId}` | Find Shipment |
| `PATCH` | `/api/sales-orders/{id}/shipments/{shipmentId}` | Update Shipment |
| `PATCH` | `/api/sales-orders/{id}/shipments/{shipmentId}/state` | Change Shipment State |
| `POST` | `/api/sales-orders/{id}/shipments/{shipmentId}/cancel` | Cancel Shipment |
| `POST` | `/api/sales-orders/{id}/shipments/{shipmentId}/lines` | Add Shipment Line |
| `PATCH` | `/api/sales-orders/{id}/shipments/{shipmentId}/lines/{lineId}` | Update Shipment Line |
| `DELETE` | `/api/sales-orders/{id}/shipments/{shipmentId}/lines/{lineId}` | Remove Shipment Line |
| `GET` | `/api/shipments` | Find All Shipments |
| `GET` | `/api/shipments/{id}` | Find Shipment |
| `POST` | `/api/shipments/{id}/email-document` | Email Shipment Document |
| `GET` | `/api/allocations/open` | Get Open Demands |
| `GET` | `/api/allocations/by-po/{poId}` | Get PO Allocations |
| `GET` | `/api/allocations/available-po-lines` | Get Available PO Lines |
| `POST` | `/api/allocations/link-po` | Link Demand To PO |
| `POST` | `/api/allocations/resolve` | Resolve Open Demands |
| `POST` | `/api/allocations/{id}/unlink` | Unlink Demand |
| `POST` | `/api/allocations/{id}/reallocate` | Reallocate Demand |
| `POST` | `/api/allocations/generate-pos` | Generate POs |
| `POST` | `/api/allocations/generate-transfers` | Generate Transfers |

### General Ledger

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/settings/exchange-rates` | findAll |
| `POST` | `/api/settings/exchange-rates` | create |
| `GET` | `/api/settings/exchange-rates/{id}` | findOne |
| `PATCH` | `/api/settings/exchange-rates/{id}` | update |
| `DELETE` | `/api/settings/exchange-rates/{id}` | remove |
| `GET` | `/api/settings/cost-centers` | List all cost centers |
| `POST` | `/api/settings/cost-centers` | Create a new cost center |
| `PATCH` | `/api/settings/cost-centers/{id}` | Update a cost center |
| `DELETE` | `/api/settings/cost-centers/{id}` | Delete a cost center |
| `POST` | `/api/settings/cost-centers/import` | Bulk import cost centers |
| `GET` | `/api/settings/activities` | List all General Ledger activities |
| `POST` | `/api/settings/activities` | Create a new General Ledger activity |
| `PATCH` | `/api/settings/activities/{id}` | Update a General Ledger activity |
| `DELETE` | `/api/settings/activities/{id}` | Delete a General Ledger activity |
| `POST` | `/api/settings/activities/import` | Bulk import General Ledger activities |
| `GET` | `/api/gl/accounts` | Get Accounts |
| `POST` | `/api/gl/accounts` | Create Account |
| `PATCH` | `/api/gl/accounts/{id}` | Update Account |
| `GET` | `/api/gl/journal-entries` | Get Journal Entries |
| `POST` | `/api/gl/journal-entries` | Create Manual Entry |
| `GET` | `/api/gl/journal-entries/{id}` | Get Journal Entry |
| `GET` | `/api/gl/journal-entries/source/{type}/{id}` | Get Source Entry |
| `GET` | `/api/gl/trial-balance` | Get Trial Balance |
| `GET` | `/api/gl/profit-and-loss` | Get Profit and Loss Statement |
| `GET` | `/api/gl/balance-sheet` | Get Balance Sheet |
| `GET` | `/api/gl/cash-flow` | Get Statement of Cash Flows |
| `GET` | `/api/gl/cash-flow/drilldown` | Get Statement of Cash Flows Line Drilldown |
| `GET` | `/api/gl/general-ledger` | Get General Ledger |
| `GET` | `/api/gl/settings` | Get Settings |
| `PATCH` | `/api/gl/settings` | Update Settings |
| `GET` | `/api/gl/fx-revaluation/candidates` | Get FX Revaluation Candidates |
| `POST` | `/api/gl/fx-revaluation/commit` | Commit Period-End FX Revaluation |
| `POST` | `/api/gl/settings/reload` | Reload Settings |
| `GET` | `/api/gl/charts` | List Charts |
| `POST` | `/api/gl/seed` | Seed Chart of Accounts |
| `GET` | `/api/gl/tax-settings-files` | List Tax Settings |
| `POST` | `/api/gl/seed-tax` | Seed Tax Settings |
| `GET` | `/api/gl/periods` | Get Fiscal Periods |
| `POST` | `/api/gl/periods/generate` | Generate Fiscal Periods |
| `PATCH` | `/api/gl/periods/{id}/status` | Update Fiscal Period Status |
| `GET` | `/api/gl/reconciliation/subledger` | Get Continuous Subledger Reconciliation |
| `GET` | `/api/gl/integrity-audit` | Get Latest Ledger Integrity Audit Report |
| `POST` | `/api/gl/integrity-audit/run` | Run Ledger Integrity Audit On Demand |
| `GET` | `/api/gl/integrity-audit/{eventId}` | Get Specific Ledger Integrity Audit Report by Event ID |

### Global Notes

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/global-notes` | Find All Global Notes |

### Help

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/help/context` | Get contextual help for the active screen route |
| `GET` | `/api/help/topics` | Get all accessible documentation topics |
| `GET` | `/api/help/topics/{id}` | Get full topic content by ID |
| `GET` | `/api/help/search` | Search documentation topics |

### Manufacturing / Work Orders

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/manufacturing/work-orders/settings` | Get Manufacturing Settings |
| `PATCH` | `/api/manufacturing/work-orders/settings` | Update Manufacturing Settings |
| `GET` | `/api/manufacturing/work-orders` | List Work Orders |
| `POST` | `/api/manufacturing/work-orders` | Create Work Order |
| `GET` | `/api/manufacturing/work-orders/{id}` | Get Work Order by ID |
| `PATCH` | `/api/manufacturing/work-orders/{id}` | Update Work Order |
| `PATCH` | `/api/manufacturing/work-orders/{id}/components/{componentId}` | Update Work Order Component |
| `POST` | `/api/manufacturing/work-orders/{id}/release` | Release Work Order |
| `POST` | `/api/manufacturing/work-orders/{id}/complete` | Complete Work Order Production |
| `POST` | `/api/manufacturing/work-orders/{id}/cancel` | Cancel Work Order |
| `GET` | `/api/manufacturing/work-orders/{id}/picking` | Get Work Order Picking Summary |
| `POST` | `/api/manufacturing/work-orders/{id}/picking/lines/{lineId}` | Pick Work Order Component |
| `DELETE` | `/api/manufacturing/work-orders/{id}/picking/picks/{pickId}` | Cancel Component Pick |

### Opportunities

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/opportunities` | Create Opportunity |
| `GET` | `/api/opportunities` | Get all Opportunities |
| `GET` | `/api/opportunities/{id}` | Get Opportunity by ID |
| `PATCH` | `/api/opportunities/{id}` | Update Opportunity |
| `DELETE` | `/api/opportunities/{id}` | Delete Opportunity |
| `POST` | `/api/opportunities/{id}/archive` | Archive Opportunity |
| `POST` | `/api/opportunities/{id}/unarchive` | Unarchive Opportunity |
| `POST` | `/api/opportunities/{id}/notes` | Add Opportunity Note |
| `GET` | `/api/opportunities/{id}/notes` | Get Opportunity Notes |
| `DELETE` | `/api/opportunities/{id}/notes/{noteId}` | Delete Opportunity Note |
| `POST` | `/api/opportunities/{id}/contacts` | Add Opportunity Contact |
| `PATCH` | `/api/opportunities/{id}/contacts/{contactId}` | Update Opportunity Contact Roles |
| `DELETE` | `/api/opportunities/{id}/contacts/{contactId}` | Remove Opportunity Contact |
| `POST` | `/api/opportunities/{id}/organizations` | Add Opportunity Organization |
| `PATCH` | `/api/opportunities/{id}/organizations/{organizationId}` | Update Opportunity Organization Roles |
| `DELETE` | `/api/opportunities/{id}/organizations/{organizationId}` | Remove Opportunity Organization |

### Organizations

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/organizations/settings` | Get CRM Settings |
| `PATCH` | `/api/organizations/settings` | Update CRM Settings |
| `POST` | `/api/organizations` | Create Organization |
| `GET` | `/api/organizations` | Get all Organizations (paginated) |
| `GET` | `/api/organizations/{id}` | Get Organization by ID |
| `PATCH` | `/api/organizations/{id}` | Update Organization |
| `DELETE` | `/api/organizations/{id}` | Delete Organization |
| `PATCH` | `/api/organizations/{id}/contacts/{contactId}` | Update Contact Link on Organization |
| `DELETE` | `/api/organizations/{id}/contacts/{contactId}` | Remove Contact Link from Organization |
| `POST` | `/api/organizations/{id}/contacts` | Link Contact to Organization |
| `POST` | `/api/organizations/{id}/archive` | Archive Organization |
| `POST` | `/api/organizations/{id}/unarchive` | Unarchive Organization |
| `GET` | `/api/organizations/{id}/notes` | Get Notes for Organization |
| `POST` | `/api/organizations/{id}/notes` | Add Note to Organization |
| `DELETE` | `/api/organizations/{id}/notes/{noteId}` | Remove Note from Organization |
| `GET` | `/api/organizations/{id}/links` | Get Organization Links |
| `POST` | `/api/organizations/{id}/links` | Add Organization Link |
| `DELETE` | `/api/organizations/{id}/links/{linkId}` | Remove Organization Link |

### Payments

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/payments` | Find All Payments |
| `POST` | `/api/payments` | Create Payment |
| `GET` | `/api/payments/run-candidates` | Get Payment Run Candidates |
| `POST` | `/api/payments/generate-run` | Generate Payment Run |
| `GET` | `/api/payments/{id}` | Find Payment |
| `DELETE` | `/api/payments/{id}` | Remove Draft Payment |
| `POST` | `/api/payments/customer-receipts` | Create Customer Receipt |
| `PATCH` | `/api/payments/customer-receipts/{id}/allocate` | Allocate Customer Receipt |
| `POST` | `/api/payments/customer-receipts/{id}/email-receipt` | Email Customer Payment Receipt |
| `PATCH` | `/api/payments/{id}/submit` | Submit Payment |
| `PATCH` | `/api/payments/{id}/allocate` | Allocate Payment |
| `PATCH` | `/api/payments/{id}/cancel` | Cancel Payment |
| `POST` | `/api/payments/export-aba` | Export ABA |
| `POST` | `/api/payments/export-nacha` | Export NACHA |
| `POST` | `/api/payments/confirm-exported` | Confirm Exported Payments |
| `POST` | `/api/payments/reject-exported` | Reject Exported Payments |
| `POST` | `/api/payments/{id}/email-document` | Email Payment Document / Remittance Advice |

### Products

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/products/settings` | Get Product Settings |
| `PATCH` | `/api/products/settings` | Update Product Settings |
| `GET` | `/api/products/images/{path}` | Stream Product Image |
| `GET` | `/api/products` | List Products |
| `POST` | `/api/products` | Create Product |
| `GET` | `/api/products/{id}` | Get Product |
| `PATCH` | `/api/products/{id}` | Update Product |
| `GET` | `/api/products/{id}/cost-summary` | Get Product Cost Summary |
| `PATCH` | `/api/products/bulk-update` | Bulk Update Products |
| `POST` | `/api/products/{id}/copy` | Copy Product |
| `POST` | `/api/products/{id}/archive` | Archive Product |
| `POST` | `/api/products/{id}/unarchive` | Unarchive Product |
| `POST` | `/api/products/{id}/suppliers` | Add Product Supplier |
| `DELETE` | `/api/products/{id}/suppliers/{vendorId}` | Remove Product Supplier |
| `POST` | `/api/products/{id}/uoms` | Add Product UOM |
| `DELETE` | `/api/products/{id}/uoms/{uomId}` | Remove Product UOM |
| `POST` | `/api/products/{id}/default-bins` | Link Default Bin |
| `DELETE` | `/api/products/{id}/default-bins/{binLinkId}` | Remove Default Bin |
| `GET` | `/api/products/{id}/components` | List Components |
| `POST` | `/api/products/{id}/components` | Add Component |
| `PATCH` | `/api/products/{id}/components/{componentId}` | Update Component |
| `DELETE` | `/api/products/{id}/components/{componentId}` | Remove Component |
| `POST` | `/api/products/{id}/image` | Upload Product Image |
| `DELETE` | `/api/products/{id}/image` | Remove Product Image |
| `GET` | `/api/products/{id}/members` | Get Service Product Members |
| `POST` | `/api/products/{id}/members` | Add Service Product Member |
| `DELETE` | `/api/products/{id}/members/{resourceId}` | Remove Service Product Member |
| `GET` | `/api/product-groups` | List Product Groups |
| `POST` | `/api/product-groups` | Create Product Group |
| `GET` | `/api/product-groups/{id}` | Get Product Group |
| `PATCH` | `/api/product-groups/{id}` | Update Product Group |
| `DELETE` | `/api/product-groups/{id}` | Delete Product Group |

### Projects

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/projects/settings` | Get Project Settings |
| `PATCH` | `/api/projects/settings` | Update Project Settings |
| `POST` | `/api/projects` | Create Project |
| `GET` | `/api/projects` | Get all Projects |
| `GET` | `/api/projects/resources` | Get all Project Resources |
| `POST` | `/api/projects/resources` | Create Project Resource |
| `GET` | `/api/projects/resources/{id}` | Get Project Resource by ID |
| `PATCH` | `/api/projects/resources/{id}` | Update Project Resource |
| `DELETE` | `/api/projects/resources/{id}` | Delete Project Resource |
| `POST` | `/api/projects/resources/{id}/archive` | Archive Project Resource |
| `POST` | `/api/projects/resources/{id}/unarchive` | Unarchive Project Resource |
| `GET` | `/api/projects/{id}` | Get Project Details |
| `PATCH` | `/api/projects/{id}` | Update Project |
| `POST` | `/api/projects/{id}/state` | Transition Project State |
| `POST` | `/api/projects/{id}/tasks` | Create Project Task |
| `PATCH` | `/api/projects/{id}/tasks/{taskId}` | Update Project Task |
| `DELETE` | `/api/projects/{id}/tasks/{taskId}` | Delete Project Task |
| `POST` | `/api/projects/{id}/budget-lines` | Create Budget Line |
| `PATCH` | `/api/projects/{id}/budget-lines/{lineId}` | Update Budget Line |
| `DELETE` | `/api/projects/{id}/budget-lines/{lineId}` | Delete Budget Line |
| `POST` | `/api/projects/{id}/issue-inventory` | Issue Inventory to Project |
| `POST` | `/api/projects/{id}/return-inventory` | Return Inventory from Project |
| `POST` | `/api/projects/{id}/consume-resource` | Consume Resource on Project |
| `GET` | `/api/projects/{id}/resources/assigned` | Get Assigned Resources on Project |
| `POST` | `/api/projects/{id}/resources/assigned` | Assign Resource to Project |
| `DELETE` | `/api/projects/{id}/resources/assigned/{resourceId}` | Remove Resource Assignment from Project |
| `POST` | `/api/projects/{id}/expenses` | Record Direct Expense on Project |
| `POST` | `/api/projects/{id}/consume-expense` | Consume Expense on Project (Alias) |
| `GET` | `/api/projects/{id}/ledger-entries` | Get Project Ledger Entries |
| `PATCH` | `/api/projects/{id}/ledger-entries/{ledgerId}` | Update Project Ledger Entry |
| `DELETE` | `/api/projects/{id}/ledger-entries/{ledgerId}` | Delete Project Ledger Entry |
| `PATCH` | `/api/projects/{id}/ledger-entries/{ledgerId}/billable` | Set Project Ledger Entry Billable Status |
| `GET` | `/api/projects/{id}/profitability` | Get Project Profitability |
| `POST` | `/api/projects/{id}/bill` | Bill Project (Generate Sales Invoice) |
| `GET` | `/api/projects/{id}/invoices` | Get Project Invoices |
| `POST` | `/api/projects/{id}/notes` | Add Project Note |
| `GET` | `/api/projects/{id}/notes` | Get Project Notes |
| `DELETE` | `/api/projects/{id}/notes/{noteId}` | Delete Project Note |

### Purchase Invoices

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/purchase-orders/{id}/invoices` | Get Purchase Bills |
| `GET` | `/api/purchase-invoices` | Get All Purchase Invoices |
| `POST` | `/api/purchase-invoices` | Create Draft Invoice |
| `GET` | `/api/purchase-invoices/{id}` | Get Purchase Invoice Details |
| `PATCH` | `/api/purchase-invoices/{id}` | Update Invoice |
| `POST` | `/api/purchase-invoices/{id}/admin-mark-paid` | Mark Purchase Invoice as Paid (Admin) |
| `POST` | `/api/purchase-invoices/{id}/post` | Post Invoice |
| `PATCH` | `/api/purchase-invoices/{id}/state` | Change Invoice State |
| `PATCH` | `/api/purchase-invoices/{id}/lines/{lineId}` | Update Invoice Line |
| `DELETE` | `/api/purchase-invoices/{id}/lines/{lineId}` | Remove Invoice Line |
| `POST` | `/api/purchase-invoices/{id}/lines` | Add Invoice Line |
| `POST` | `/api/purchase-invoices/lines/{lineId}/resolve` | Resolve Invoice Line |
| `POST` | `/api/purchase-invoices/lines/{lineId}/unresolve` | Unresolve Invoice Line |
| `POST` | `/api/purchase-invoices/{id}/auto-match` | Auto-Match Purchase Order |
| `GET` | `/api/purchase-debit-notes` | Find Debit Notes |
| `POST` | `/api/purchase-debit-notes` | Create Debit Note |
| `GET` | `/api/purchase-debit-notes/{id}` | Get Debit Note |
| `POST` | `/api/purchase-debit-notes/{id}/post` | Post Debit Note |
| `POST` | `/api/purchase-debit-notes/{id}/email-document` | Email Purchase Debit Note Document |

### Purchase Orders

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/purchase-orders/settings` | Get Purchasing Settings |
| `PATCH` | `/api/purchase-orders/settings` | Update Purchasing Settings |
| `POST` | `/api/purchase-orders` | Create Purchase Order |
| `GET` | `/api/purchase-orders` | List Purchase Orders |
| `GET` | `/api/purchase-orders/pending-lines` | List Pending Lines |
| `GET` | `/api/purchase-orders/returnable-lines` | List Returnable Lines |
| `PATCH` | `/api/purchase-orders/{id}/state` | Change Order State |
| `POST` | `/api/purchase-orders/{id}/archive` | Archive Purchase Order |
| `POST` | `/api/purchase-orders/{id}/unarchive` | Unarchive Purchase Order |
| `POST` | `/api/purchase-orders/{id}/lines` | Add Order Line |
| `PATCH` | `/api/purchase-orders/{id}/lines/reorder` | Reorder Order Lines |
| `PATCH` | `/api/purchase-orders/{id}/lines/{lineId}` | Update Order Line |
| `DELETE` | `/api/purchase-orders/{id}/lines/{lineId}` | Remove Order Line |
| `GET` | `/api/purchase-orders/{id}` | Get Purchase Order |
| `PATCH` | `/api/purchase-orders/{id}` | Update Purchase Order |
| `POST` | `/api/purchase-orders/{id}/email-document` | Email Purchase Order Document |

### Purchase Returns

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/purchase-orders/{id}/returns` | Create Purchase Return |
| `GET` | `/api/purchase-orders/{id}/returns` | List Purchase Returns |
| `GET` | `/api/purchase-orders/{id}/returns/{returnId}` | Get Purchase Return |
| `POST` | `/api/purchase-orders/{id}/returns/{returnId}/stage` | Stage Purchase Return |
| `POST` | `/api/purchase-orders/{id}/returns/{returnId}/unstage` | Unstage Purchase Return |
| `POST` | `/api/purchase-orders/{id}/returns/{returnId}/ship` | Ship Purchase Return |
| `POST` | `/api/purchase-orders/{id}/returns/{returnId}/unship` | Unship Purchase Return |
| `POST` | `/api/purchase-orders/{id}/returns/{returnId}/cancel` | Cancel Purchase Return |
| `GET` | `/api/purchase-returns` | List all purchase returns across all POs |
| `GET` | `/api/purchase-returns/{id}` | Get Purchase Return |
| `POST` | `/api/purchase-returns/{id}/mark-resolved` | Mark Purchase Return as Resolved |
| `POST` | `/api/purchase-returns/{id}/email-document` | Email Purchase Return Document |

### Reporting

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/pdf-templates/hooks/{hookSlug}/run` | Run Hook |
| `GET` | `/api/pdf-templates/hooks` | Get Hooks |
| `GET` | `/api/pdf-templates/hook-assignments` | Get Hook Assignments |
| `PATCH` | `/api/pdf-templates/hook-assignments/{hook}` | Update Hook Assignment |
| `GET` | `/api/pdf-templates/hooks/{slug}/random-id` | Get Random ID |
| `GET` | `/api/pdf-templates` | Get All Reports |
| `POST` | `/api/pdf-templates` | Create Report |
| `GET` | `/api/pdf-templates/{id}` | Get Report |
| `PATCH` | `/api/pdf-templates/{id}` | Update Report |
| `DELETE` | `/api/pdf-templates/{id}` | Delete Report |
| `POST` | `/api/pdf-templates/preview` | Preview Report |
| `GET` | `/api/business-reports` | List available business reports |
| `POST` | `/api/business-reports` | Create a business report |
| `GET` | `/api/business-reports/hooks` | List available data source hooks |
| `POST` | `/api/business-reports/{slug}/data` | Fetch data for a business report |
| `GET` | `/api/business-reports/{id}` | Get a business report by ID |
| `PATCH` | `/api/business-reports/{id}` | Update a business report |
| `PUT` | `/api/business-reports/{id}` | Update a business report (Deprecated) |
| `DELETE` | `/api/business-reports/{id}` | Delete a business report |
| `GET` | `/api/data-sources` | List all registered data sources |
| `GET` | `/api/data-sources/{slug}/sample-report` | Get sample data for Business Reports (fetchData format) |
| `GET` | `/api/data-sources/{slug}/sample-record` | Get sample data for PDF Templates (resolveData format) |

### Sales Invoices

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/sales-orders/{id}/invoice` | Create Sales Invoice |
| `GET` | `/api/sales-orders/{id}/invoices` | Get Sales Invoices |
| `GET` | `/api/sales-invoices/lines` | List Sales Invoice Lines |
| `GET` | `/api/sales-invoices/{id}` | Get Sales Invoice Details |
| `PATCH` | `/api/sales-invoices/{id}/state` | Change Sales Invoice State |
| `POST` | `/api/sales-invoices/{id}/admin-mark-paid` | Mark Sales Invoice as Paid (Admin) |
| `GET` | `/api/sales-invoices` | Get All Sales Invoices |

### Sales Orders

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/sales-orders/settings` | Get Sales Settings |
| `PATCH` | `/api/sales-orders/settings` | Update Sales Settings |
| `GET` | `/api/sales-orders` | Find All Orders |
| `POST` | `/api/sales-orders` | Create Order |
| `GET` | `/api/sales-orders/pricing-history` | Get Product Pricing History |
| `GET` | `/api/sales-orders/lines` | List Sales Order Lines |
| `POST` | `/api/sales-orders/{id}/tax` | Calculate Taxes |
| `POST` | `/api/sales-orders/{id}/email-document` | Email Document |
| `PATCH` | `/api/sales-orders/{id}/state` | Change Order State |
| `POST` | `/api/sales-orders/{id}/fulfill-direct` | Fulfill Direct Order |
| `POST` | `/api/sales-orders/{id}/override-credit-hold` | Override Credit Hold |
| `POST` | `/api/sales-orders/{id}/archive` | Archive Order |
| `POST` | `/api/sales-orders/{id}/unarchive` | Unarchive Order |
| `POST` | `/api/sales-orders/{id}/lines` | Add Order Line |
| `PATCH` | `/api/sales-orders/{id}/lines/reorder` | Reorder Order Lines |
| `PATCH` | `/api/sales-orders/{id}/lines/{lineId}` | Update Order Line |
| `DELETE` | `/api/sales-orders/{id}/lines/{lineId}` | Remove Order Line |
| `POST` | `/api/sales-orders/{id}/post-confirmation-lines` | Add Post-Confirmation Line |
| `GET` | `/api/sales-orders/{id}` | Find Order |
| `PATCH` | `/api/sales-orders/{id}` | Update Order |

### Sales Returns

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/sales-orders/{id}/returns` | Create Return |
| `GET` | `/api/sales-orders/{id}/returns` | Find Order Returns |
| `GET` | `/api/sales-orders/{id}/returns/{returnId}` | Find Return |
| `PATCH` | `/api/sales-orders/{id}/returns/{returnId}` | Update Return |
| `PATCH` | `/api/sales-orders/{id}/returns/{returnId}/state` | Change Return State |
| `POST` | `/api/sales-orders/{id}/returns/{returnId}/lines` | Add Return Line |
| `PATCH` | `/api/sales-orders/{id}/returns/{returnId}/lines/{lineId}` | Update Return Line |
| `DELETE` | `/api/sales-orders/{id}/returns/{returnId}/lines/{lineId}` | Remove Return Line |
| `POST` | `/api/sales-orders/{id}/returns/{returnId}/receive` | Receive Return |
| `GET` | `/api/sales-returns` | Find Global Returns |
| `GET` | `/api/sales-returns/{id}` | Find Return by ID |
| `GET` | `/api/sales-credit-notes` | Find Credit Notes |
| `POST` | `/api/sales-credit-notes` | Create Credit Note |
| `GET` | `/api/sales-credit-notes/{id}` | Get Credit Note |
| `POST` | `/api/sales-credit-notes/{id}/post` | Post Credit Note |

### Settings

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/settings/uom-dictionary` | findAll |
| `POST` | `/api/settings/uom-dictionary` | create |
| `GET` | `/api/settings/uom-dictionary/{code}` | findOne |
| `PATCH` | `/api/settings/uom-dictionary/{code}` | update |
| `DELETE` | `/api/settings/uom-dictionary/{code}` | remove |
| `GET` | `/api/settings/organization` | get |
| `PATCH` | `/api/settings/organization` | update |
| `POST` | `/api/settings/organization/logo` | Upload Organization Logo |
| `DELETE` | `/api/settings/organization/logo` | Remove Organization Logo |
| `GET` | `/api/settings/organization/logo` | Stream Organization Logo |
| `GET` | `/api/settings/app` | get |
| `PATCH` | `/api/settings/app` | update |
| `GET` | `/api/settings/trading-terms` | List trading terms |
| `POST` | `/api/settings/trading-terms` | Create trading term |
| `PATCH` | `/api/settings/trading-terms/{id}` | Update trading term |
| `DELETE` | `/api/settings/trading-terms/{id}` | Delete trading term |
| `GET` | `/api/settings/license-status` | Get License Status |
| `POST` | `/api/settings/license` | Apply License |
| `GET` | `/api/enrichment/lookup` | Lookup data |
| `POST` | `/api/enrichment/lookup` | Lookup data (POST) |
| `GET` | `/api/enrichment/test` | Test provider |
| `POST` | `/api/enrichment/test` | Test provider (POST) |
| `GET` | `/api/enrichment/providers` | Get providers |
| `GET` | `/api/enrichment/config` | Get config |
| `PATCH` | `/api/enrichment/config` | Update config |
| `PUT` | `/api/enrichment/config` | Update config (Deprecated) |
| `GET` | `/api/discount-matrix` | List Rules |
| `POST` | `/api/discount-matrix` | Create Rule |
| `GET` | `/api/discount-matrix/resolve` | Resolve Rules |
| `PATCH` | `/api/discount-matrix/{id}` | Update Rule |
| `DELETE` | `/api/discount-matrix/{id}` | Delete Rule |
| `GET` | `/api/user-settings` | Get user settings |
| `PATCH` | `/api/user-settings` | Update user settings |

### Setup

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/setup/test-abm` | Test ABM Connection |
| `POST` | `/api/setup/test-odoo` | Test Odoo Connection |
| `GET` | `/api/setup/resume-state` | Get Resume State |
| `GET` | `/api/setup/resume-state-odoo` | Get Odoo Resume State |
| `POST` | `/api/setup/execute-elt` | Execute ELT Job |
| `GET` | `/api/setup/active-job` | Get Active Job |
| `DELETE` | `/api/setup/active-job/{jobId}` | Stop Active Job |
| `GET` | `/api/setup/progress/{jobId}` | Get Job Progress |
| `GET` | `/api/setup/validation` | Get Validation State |
| `GET` | `/api/setup/import-summary` | Get Import Summary |
| `GET` | `/api/setup/csv-metadata` | Get CSV Metadata |
| `GET` | `/api/setup/export-csv/{tableName}` | Export Table as CSV |
| `POST` | `/api/setup/execute-csv` | Execute CSV Import |

### Stocktakes

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/inventory/stocktakes` | Create Stocktake |
| `GET` | `/api/inventory/stocktakes` | List Stocktakes |
| `GET` | `/api/inventory/stocktakes/{id}` | Get Stocktake by ID |
| `PATCH` | `/api/inventory/stocktakes/{id}` | Update Stocktake Header |
| `DELETE` | `/api/inventory/stocktakes/{id}` | Delete Stocktake |
| `POST` | `/api/inventory/stocktakes/{id}/state` | Change Stocktake State |
| `GET` | `/api/inventory/stocktakes/{id}/lines` | List Stocktake Lines |
| `POST` | `/api/inventory/stocktakes/{id}/lines` | Add Unlisted Product to Stocktake |
| `PATCH` | `/api/inventory/stocktakes/{id}/lines/{lineId}` | Update Stocktake Line |
| `DELETE` | `/api/inventory/stocktakes/{id}/lines/{lineId}` | Delete Stocktake Line |
| `GET` | `/api/inventory/stocktakes/{id}/counts` | List Stocktake Counts |
| `POST` | `/api/inventory/stocktakes/{id}/counts` | Record Single Stocktake Count |
| `POST` | `/api/inventory/stocktakes/{id}/counts/batch` | Record Batch Stocktake Counts |
| `POST` | `/api/inventory/stocktakes/{id}/bins/{binId}/mark-empty` | Mark Bin Empty |
| `POST` | `/api/inventory/stocktakes/{id}/submit` | Submit Stocktake Reconciliation |

### Storage

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/storage/images/{path}` | Stream Storage Image |
| `DELETE` | `/api/storage/images/{path}` | Delete Storage Image |
| `POST` | `/api/storage/images` | Upload Storage Image |
| `GET` | `/api/storage/images` | List Storage Images |

### Suppliers

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/suppliers` | List Suppliers |
| `POST` | `/api/suppliers` | Create Supplier |
| `GET` | `/api/suppliers/aged-balances` | Get Aged Balances |
| `GET` | `/api/suppliers/by-product/{productId}` | List Product Suppliers |
| `GET` | `/api/suppliers/{id}` | Get Supplier |
| `PATCH` | `/api/suppliers/{id}` | Update Supplier |
| `PATCH` | `/api/suppliers/bulk-update` | Bulk Update Suppliers |
| `GET` | `/api/suppliers/{id}/products` | List Supplier Products |
| `POST` | `/api/suppliers/{id}/archive` | Archive Supplier |
| `POST` | `/api/suppliers/{id}/unarchive` | Unarchive Supplier |
| `GET` | `/api/suppliers/{id}/expiries` | List Expiries |
| `POST` | `/api/suppliers/{id}/expiries` | Create Expiry |
| `PATCH` | `/api/suppliers/{id}/expiries/{expiryId}` | Update Expiry |
| `DELETE` | `/api/suppliers/{id}/expiries/{expiryId}` | Delete Expiry |
| `GET` | `/api/supplier-groups` | List Supplier Groups |
| `POST` | `/api/supplier-groups` | Create Supplier Group |
| `GET` | `/api/supplier-groups/{id}` | Get Supplier Group |
| `PATCH` | `/api/supplier-groups/{id}` | Update Supplier Group |
| `DELETE` | `/api/supplier-groups/{id}` | Delete Supplier Group |

### System

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/dashboard/summary` | Get Summary |
| `GET` | `/api/dashboard/search` | Universal Search |
| `GET` | `/api/dashboard/timeline` | Get Timeline |
| `POST` | `/api/telemetry/client-errors` | Report Client Error |
| `GET` | `/api/health` | System Healthcheck |
| `GET` | `/llms.txt` | Agent Integration Guide (llms.txt) |
| `GET` | `/api/admin/system-logs` | Get System Logs |
| `GET` | `/api/admin/version` | Get System Version |
| `GET` | `/api/meta/state-machines` | List All Entity State Machines |
| `GET` | `/api/meta/state-machines/{entity}/{currentState}` | Get Allowed State Transitions for Entity State |
| `POST` | `/api/macros` | Create Macro |
| `GET` | `/api/macros` | List Macros |
| `GET` | `/api/macros/{id}` | Get Macro |
| `PATCH` | `/api/macros/{id}` | Update Macro |
| `DELETE` | `/api/macros/{id}` | Delete Macro |

### Tax

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/tax-categories` | List Tax Categories |
| `POST` | `/api/tax-categories` | Create Tax Category |
| `GET` | `/api/tax-categories/{id}` | Get Tax Category |
| `PATCH` | `/api/tax-categories/{id}` | Update Tax Category |
| `DELETE` | `/api/tax-categories/{id}` | Delete Tax Category |
| `GET` | `/api/tax-positions/mappings` | List all tax position mappings (ignores path param for now) |
| `POST` | `/api/tax-positions/{taxPositionId}/mappings` | Create a new mapping for a tax position |
| `DELETE` | `/api/tax-positions/{taxPositionId}/mappings/{sourceTaxCategoryId}` | Remove a mapping from a tax position |
| `GET` | `/api/tax-positions` | List all tax positions |
| `POST` | `/api/tax-positions` | Create a new tax position |
| `GET` | `/api/tax-positions/{id}` | Get a tax position by id |
| `PATCH` | `/api/tax-positions/{id}` | Update a tax position |
| `PUT` | `/api/tax-positions/{id}` | Update a tax position (Deprecated) |
| `DELETE` | `/api/tax-positions/{id}` | Delete a tax position |
| `GET` | `/api/tax/reports` | Get Tax Balances & Statutory Report Data |

### Transfer Orders

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/transfers/from-demands` | Create From Demands |
| `GET` | `/api/transfers/{id}/events` | Find Events |
| `GET` | `/api/transfers/{id}/picking` | Get Picking Summary |
| `POST` | `/api/transfers/{id}/picking/lines/{lineId}` | Pick Transfer Line |
| `DELETE` | `/api/transfers/{id}/picking/picks/{pickId}` | Cancel Transfer Pick |
| `POST` | `/api/transfers/{id}/ship` | Ship Transfer Order |
| `POST` | `/api/transfers/{id}/receive` | Receive Transfer Order |
| `POST` | `/api/transfers/{id}/cancel` | Cancel Transfer Order |
| `POST` | `/api/transfers/{id}/cancel-shipment` | Cancel Transfer Order Shipment |
| `GET` | `/api/transfers` | Find All Transfers |
| `POST` | `/api/transfers` | Create Transfer Order |
| `GET` | `/api/transfers/{id}` | Find Transfer |
| `PATCH` | `/api/transfers/{id}` | Update Transfer Order |
| `GET` | `/api/transfers/{id}/shipments` | Find Shipments |
| `POST` | `/api/transfers/{id}/lines` | Add Transfer Line |
| `PATCH` | `/api/transfers/{id}/lines/{lineId}` | Update Transfer Line |
| `DELETE` | `/api/transfers/{id}/lines/{lineId}` | Remove Transfer Line |

### Unified Returns

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/global-returns` | Find Global Returns (Sales and Purchase) |

### Users & Roles

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/roles` | Find all roles |
| `GET` | `/api/roles/{role}` | Get role details |
| `POST` | `/api/roles/{role}` | Set role permissions |
| `DELETE` | `/api/roles/{role}` | Delete role |
| `GET` | `/api/users` | List Users |
| `POST` | `/api/users` | Create User |
| `GET` | `/api/users/events` | List User Activity Events |
| `GET` | `/api/users/{id}` | Get User |
| `PATCH` | `/api/users/{id}` | Update User |
| `DELETE` | `/api/users/{id}` | Delete User |
| `PATCH` | `/api/users/{id}/toggle-active` | Toggle User Status |
| `POST` | `/api/users/{id}/2fa/reset` | Reset User 2FA |

### Warehouse

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/inventory` | List Inventory |
| `GET` | `/api/inventory/by-products` | Get By Products |
| `POST` | `/api/inventory/by-products-bulk` | Bulk Get By Products |
| `GET` | `/api/inventory/bins` | List Inventory Bins |
| `POST` | `/api/inventory/bins` | Create Bin |
| `GET` | `/api/inventory/putaway/context` | Get Putaway Context |
| `GET` | `/api/inventory/locations` | List Locations |
| `POST` | `/api/inventory/locations` | Create Location |
| `GET` | `/api/inventory/locations/{id}/bins` | Get Location Bins |
| `GET` | `/api/inventory/topography` | Get Warehouse Topography |
| `GET` | `/api/inventory/ledger` | List Ledger Entries |
| `GET` | `/api/inventory/entries/{id}` | Get Entry Details |
| `GET` | `/api/inventory/restock` | List Restock Needs |
| `GET` | `/api/inventory/movement` | Stock Movement Report |
| `GET` | `/api/inventory/pending-putaway` | List Pending Putaways |
| `POST` | `/api/inventory/putaway` | Process Putaways |
| `POST` | `/api/inventory/quarantine/move` | Move to/from Quarantine |
| `POST` | `/api/inventory/move` | Move Stock manually |
| `POST` | `/api/inventory/adjust` | Adjust Stock manually |
| `GET` | `/api/inventory/locations/{id}` | Get Location |
| `PATCH` | `/api/inventory/locations/{id}` | Update Location |
| `DELETE` | `/api/inventory/locations/{id}` | Delete Location |
| `POST` | `/api/inventory/zones` | Create Zone |
| `PATCH` | `/api/inventory/zones/{id}` | Update Zone |
| `DELETE` | `/api/inventory/zones/{id}` | Delete Zone |
| `POST` | `/api/inventory/bins/bulk` | Create Bins in Bulk |
| `PATCH` | `/api/inventory/bins/{id}` | Update Bin |
| `DELETE` | `/api/inventory/bins/{id}` | Delete Bin |
| `POST` | `/api/goods-received` | Create Goods Receipt |
| `GET` | `/api/goods-received` | List Goods Receipts |
| `GET` | `/api/goods-received/lines` | List Received Lines |
| `GET` | `/api/goods-received/{id}` | Get Goods Receipt |
| `PATCH` | `/api/goods-received/{id}` | Update Goods Receipt |
| `POST` | `/api/goods-received/{id}/cancel` | Cancel Goods Receipt |
| `POST` | `/api/goods-received/lines/{lineId}/resolve` | Resolve Allocation |
| `POST` | `/api/goods-received/lines/{lineId}/unresolve` | Unresolve Allocation |

### Webhooks & Events

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/webhooks` | List Webhooks |
| `POST` | `/api/webhooks` | Create Webhook |
| `GET` | `/api/webhooks/events` | List Available Events |
| `GET` | `/api/webhooks/{id}` | Get Webhook |
| `PATCH` | `/api/webhooks/{id}` | Update Webhook |
| `PUT` | `/api/webhooks/{id}` | Update Webhook (Deprecated) |
| `DELETE` | `/api/webhooks/{id}` | Delete Webhook |
| `POST` | `/api/webhooks/{id}/test` | Send Test Webhook Ping |
| `POST` | `/api/webhooks/{id}/rotate-secret` | Rotate Webhook Signing Secret |
| `GET` | `/api/webhooks/{id}/deliveries` | List Webhook Deliveries |
| `POST` | `/api/webhooks/{id}/deliveries/{deliveryId}/replay` | Replay Webhook Delivery |
| `GET` | `/api/settings/external-sync` | Get Sync Status |
| `GET` | `/api/settings/external-sync/events` | Get Events By Type |
| `DELETE` | `/api/settings/external-sync/events` | Clear Events By Type |
| `POST` | `/api/settings/external-sync/events/{outboxId}/retry` | Retry Outbox Event |
| `POST` | `/api/events/publish` | Publish External Event |

