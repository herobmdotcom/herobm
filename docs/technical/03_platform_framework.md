---
id: tech-platform-framework
title: "Application Framework & Security"
description: "Application architecture: NestJS backend layer, Casbin RBAC security model, Next.js UI patterns, and Dynamic Typst PDF reports."
category: "Architecture & Engineering"
order: 3
resource: "system_logs"
action: "read"
routes:
  - "/admin/users"
  - "/admin/developers"
  - "/reporting"
tags: ["nestjs", "casbin", "rbac", "nextjs", "react", "ui", "typst", "reporting", "framework"]
---

# Application Framework & Security

HeroBM pairs a modular NestJS API with a high-density Next.js web application and a metadata-driven Typst PDF generation engine.

---

## 1. NestJS API Architecture (`apps/api/`)

The API layer exposes a typed, RESTful HTTP interface:

- **DTOs as Classes**: All Request/Response DTOs are declared as TypeScript classes decorated with `class-validator` (e.g. `@IsString()`, `@IsUUID()`, `@IsPercentage()`). This enables reflection and runtime schema validation.
- **Pass-the-TX Pattern**: All multi-write and dependent read service methods accept an optional `tx?: DrizzleDB` parameter, guaranteeing ACID transaction propagation across service boundaries.
- **Unified Exception Filtering**: Unhandled database constraint violations (unique, foreign key, check constraints) are mapped to standard HTTP 400/409/422 status codes via `AllExceptionsFilter`.
- **Standardized Pagination**: List endpoints implement domain-scoped DTOs extending `BasePaginationQuery` (`?q=&cursor=&direction=&limit=`, max `2000`) returning `{ data, limit, total?, nextCursor?, prevCursor? }` (and rejecting `?page>1` with `400 OFFSET_PAGINATION_UNSUPPORTED`), while dedicated SQL-offset routes use `OffsetPaginationQuery`.

---

## 2. Casbin RBAC Security Architecture

Authorization is enforced directly in NestJS via `CasbinGuard` querying the injected `CASBIN_ENFORCER` (`DrizzleAdapter` backed by `herobm_core.casbin_rule`):

```
HTTP Request ──► JwtAuthGuard (Validates herobm_session Cookie / Bearer JWT / API Key)
                     │
                     ▼
             CasbinGuard (Queries CASBIN_ENFORCER)
                     │
      ┌──────────────┴──────────────┐
      ▼                             ▼
[@CasbinResource('sales-orders')]   [@CasbinAction('read'|'write')]
```

### Security Directives
1. **No UI-Only AuthZ**: Role permissions are evaluated strictly on the backend via NestJS guards. UI elements render conditionally based on server-evaluated permissions.
2. **Deny-by-Default Policy**: Endpoints without explicit Casbin policies default to deny unless tagged with `@SkipCasbin()` (restricted to public health and auth endpoints).
3. **Audit Identity**: System audit logs record the authenticated username (`req.user.username`) rather than raw subject tokens.

---

## 3. Ops Portal UI Architecture (`apps/ops-portal/`)

The Ops Portal is built with Next.js 15, React, and Tailwind CSS adhering to the "Machine Shop" design identity:

- **Dense Industrial Layout**: Optimized for high-throughput operational productivity (`p-2`, `gap-2`, compact typography).
- **ag-Grid Data Grids**: Standardized with `ag-grid-community` and `ag-grid-react` for master data tables with server-side filtering, sorting, column reordering, and CSV export.
- **Client-Side Data Fetching**: All JSON API calls use the generated `@herobm/sdk` fetch client (configured via `setSdkConfig` in `apps/ops-portal/lib/api.ts`) with SWR (`<SWRProvider>`) and `httpOnly` session cookies (`credentials: 'same-origin'`); `apiFetchBlob` handles binary PDF downloads.
- **Strict Internationalization (`next-intl`)**: UI strings are authored in modular domain JSON files under `apps/ops-portal/messages/en/*.json` (aggregated by `messages/en/index.ts`) using `t('key')`; `messages/en.json` is auto-synced by `make verify-i18n`.

---

## 4. Dynamic Reporting & Typst PDF Engine

The reporting subsystem decouples report intents (e.g. "Print Shipping Docket") from specific formatting templates:

- **Template Registry**: Typst templates (`.typ`) are stored in the `herobm_core.pdf_templates` database table with context mappings in `pdf_template_contexts` and hook triggers in `pdf_template_hooks`.
- **Typst CLI Compilation**: The API compiles Typst templates dynamically using JSON data payloads, producing vector PDFs in sub-second rendering times.
- **Zero-Code Report Deployment**: System administrators can upload, test, and activate custom company report layouts directly through the UI without requiring backend rebuilds.
