---
id: tech-system-architecture
title: "Platform & Database Architecture"
description: "Foundational architecture: Multi-layer PostgreSQL pipeline design, dbt data transformations, Drizzle ORM single source of truth, migration ledger, and system seeds."
category: "Architecture & Engineering"
order: 1
resource: "system_logs"
action: "read"
routes:
  - "/admin/settings"
tags: ["architecture", "database", "postgres", "pipelines", "dbt", "drizzle", "migrations", "seeds"]
---

# Platform & Database Architecture

HeroBM is built on a resilient, typed relational PostgreSQL foundation designed to cleanly isolate raw legacy ingestion, analytical transformations, and the real-time operational transaction engine.

---

## 1. The Multi-Layer Pipeline & Core Database Architecture

```mermaid
flowchart TD
    subgraph "1. Ingestion Layer (dlt / ODBC Extractors)"
        Raw[(raw_abm / external)]
    end

    subgraph "2. Transformation Pipeline (dbt)"
        Raw -- "staging views" --> Staging[(abm_staging / odoo_staging)]
        Staging -- "incremental materialization" --> Import[(import models)]
    end

    subgraph "3. Operational Core Layer (Drizzle ORM)"
        Import -- "+schema: herobm_core" --> Core[(herobm_core)]
        App(NestJS API) -- "Reads & Writes" --> Core
        Core -- "Outbox Relay" --> Webhooks[Webhooks & Event Bus]
        Core -- "Native Double-Entry GL" --> Ledger[Cryptographic General Ledger]
    end
    
    classDef staging fill:#f3e5f5,stroke:#8e24aa
    classDef core fill:#e3f2fd,stroke:#1e88e5
    
    Staging class staging
    Core class core
```

### Schema & Pipeline Responsibilities

| Schema / Layer | Owner / Tool | Purpose | Strict Access Boundary |
| :--- | :--- | :--- | :--- |
| **`raw_abm` / `raw_odoo`** | `dlt` extractors (`pipelines/<source>_extract/`) | Landing zone for raw legacy ERP data. | Raw mirror of external sources. No manual mutations. |
| **`abm_staging` / `odoo_staging`** | `dbt` (`pipelines/<source>_transform/models/staging/`) | Cleanses column names to `snake_case`, coalesces NULLs, and safely casts numeric fields. | Materialized as views in `<source>_staging` via `generate_schema_name.sql`. |
| **`import`** (into **`herobm_core`**) | `dbt` (`pipelines/<source>_transform/models/import/`) | Materializes cleaned, typed operational entities directly from `stg_*` views into `herobm_core` (`+schema: herobm_core`, incremental). | Populates initial and synced entities directly into core tables. |
| **`herobm_core`** | Drizzle ORM (`packages/db-schema/src/`) | The single source of truth for the live application. | **Exclusive live access**: All API reads, writes, transactions, GL journals, and outbox queues operate exclusively here. |

---

## 2. Drizzle ORM & Schema Single Source of Truth

The live application schema is defined strictly in TypeScript under `packages/db-schema/src/*.schema.ts`.

### Key Architectural Invariants
1. **UUID Primary Keys**: Operational tables use a `uuid` primary key with `gen_random_uuid()` to prevent ID enumeration and enable distributed replication (with natural/composite-key exceptions for lookup and meta tables such as `uom_dictionary`, `_pipeline_jobs`, `pdf_template_contexts`, `user_settings`, `user_two_factor`, and `schema_migrations`).
2. **Referential Integrity**: All relationships enforce Foreign Key constraints. Master entities use `RESTRICT` delete policies; dependent lines use cascade.
3. **Double-Entry Financial & Stock Ledgers**: Financial entries and stock movements are written to append-only ledgers. `DELETE` operations on financial tables are strictly blocked at the database trigger level (`prevent_financial_deletion`).

---

## 3. Strict Single-Writer Domain Ownership & Transaction Delegation

HeroBM enforces a strict bounded-context write architecture across its entire relational database:

> **The Single-Writer Principle:**
> *Any module in the system may read any table. Each table has exactly one domain module authorized to write to it.*

```mermaid
flowchart LR
    subgraph "Coordinating Domain (e.g. Goods Received)"
        GR[GoodsReceivedWriteService]
    end

    subgraph "PostgreSQL ACID Transaction Boundary (tx: DrizzleDB)"
        GR -- "1. recordInventoryMovement(tx, ...)" --> INV[InventoryMovementService]
        GR -- "2. recordReceiptQuantities(tx, ...)" --> PO[PurchaseOrdersWriteService]
        GR -- "3. fulfillReceiptDemand(tx, ...)" --> BO[BackordersService]
        
        INV -- "insert / update" --> T_INV[(inventory_ledger / bin_contents)]
        PO -- "update" --> T_PO[(purchase_order_lines)]
        BO -- "update" --> T_BO[(backorders)]
    end
```

### Transaction Delegation Pattern (`tx: DrizzleDB`)
When a business operation spans multiple business domains (for example, receiving goods against a purchase order), the coordinating service does **not** execute direct SQL mutations against foreign tables. Instead, it creates an ACID transaction and passes the active Drizzle transaction instance (`tx: DrizzleDB`) to domain service methods:

```typescript
await this.db.transaction(async (tx) => {
  // 1. Owning domain writes its own entity
  const receipt = await this.createReceipt(tx, dto, actor);

  // 2. Delegate inventory movements to Inventory domain
  await this.inventoryMovementService.recordInventoryMovement(tx, { ... });

  // 3. Delegate purchase order line receipt & state recalculation to Purchase Orders domain
  await this.purchaseOrdersWriteService.recordReceiptQuantities(tx, receipt.lines, actor);

  // 4. Delegate demand fulfillment to Orders/Backorders domain
  await this.backordersService.fulfillReceiptDemand(tx, receipt.lines, actor);
});
```

### Canonical Domain Authority Map

| Domain / Owning Service(s) | Owned Operational Tables | Statically Enforced by `test_financial_table_write_boundaries.ts` | Delegated Write Capabilities |
| :--- | :--- | :---: | :--- |
| **`BackordersService`** (`apps/api/src/orders/`) | `backorders` | Yes | Demand shortfall creation, receipt fulfillment, work order allocation, unlinking, cancellation |
| **`PurchaseOrdersWriteService` / `PurchaseOrdersStateService` / `purchase-order-lifecycle-rules`** (`apps/api/src/purchase-orders/`) | `purchaseOrders`, `purchaseOrderLineItems` | Yes | Requisition generation, receipt adjustments (`recordReceiptQuantities`, `revertReceiptQuantities`), state machine synchronization |
| **`PurchaseReturnsService`** (`apps/api/src/purchase-orders/`) | `purchaseOrderReturns`, `purchaseOrderReturnLines` *(plus `purchaseOrderReturnShipments`)* | `purchaseOrderReturns`, `purchaseOrderReturnLines` | Return staging, dispatch, unshipment, resolution without debit note |
| **`ReturnsWriteService`** (`apps/api/src/orders/`) | `salesOrderReturns`, `salesOrderReturnLines` | Yes | Return creation, putaway status tracking, credit note state transitions |
| **`WorkOrdersWriteService` / `WorkOrdersExecutionService`** (`apps/api/src/manufacturing/`) | `workOrders` (both), `workOrderComponents` (`WorkOrdersWriteService`) | Yes | Work order creation, issuance, component reservation, completion, scrap |
| **`OrdersWriteService` / `OrderLinesService`** (`apps/api/src/orders/`) | `salesOrders`, `salesOrderLineItems` | Domain convention | Order creation, line updates, status transitions, direct counter-fulfillment |
| **`InventoryMovementService`** (`apps/api/src/inventory/`) | `binContents` *(plus `inventoryEntries`, `inventoryLedger`)* | `binContents` | Double-entry stock movements, reservations, bin reallocations, stock adjustments |
| **`GlService` / `GlModule` / `ReconciliationService` / `BankFeedsService` / `BankStatementService`** (`apps/api/src/gl/`) | `glJournalEntries`, `glJournalLines` | Yes | Double-entry journal posting, cryptographic hash chaining, bank/reconciliation matching |

### Structural Enforcement (Immune System)
This boundary is statically enforced on every build by the AST scanner [`infra/tests/test_financial_table_write_boundaries.ts`](../../infra/tests/test_financial_table_write_boundaries.ts) (`ALLOWED_WRITE_SERVICES`). Any direct `insert`, `update`, or `delete` query targeting a guarded table outside its authorized domain service(s) immediately fails `make test-structural`.

---

## 4. Database Migrations & Ledger Linearity

Database migrations are tracked via a strict, sequential ledger managed by `drizzle-kit`:

- **Generating Migrations**: Always execute `make dev-db-generate NAME=<descriptive_name>`. This script guarantees pre- and post-generation linearity checks and updates `apps/api/migrations/meta/_journal.json`.
- **Applying Migrations**: Run `make migrate` to apply pending migrations idempotently (`IF NOT EXISTS`).
- **Conflict Resolution**: Never manually rename migration files or edit `_journal.json`. Delete conflicting local migrations and regenerate against the canonical schema.

---

## 5. System Initialization & Seeds

System initialization is split between core operational values and legacy migration anchors:

- **Core System Seeds (`make seed`)**: Managed by `apps/api/src/seeds/run.ts` (`apps/api/src/seeds/prod/core.ts` & `business-reports.ts`). Inserts Casbin policies, the initial admin user, base `gl_settings` (with `baseCurrency`), standard UOMs (`EA`), `SYSTEM-CUSTOM-LINE` product, `WALK-IN` customer/organization, `tenant_settings`, `app_settings`, default `'00'` cost center & activity, PDF report templates, and built-in business reports. Supported currencies are static TypeScript constants in `packages/shared/src/currency.ts`, and Chart of Accounts (CoA) is intentionally left unseeded for explicit template import or manual setup.
- **Legacy Import Anchors**: Fixed, deterministic fallback UUIDs (e.g. `00000000-0000-0000-0000-000000000001`) used by dbt pipelines to reconcile unmapped legacy data while preserving foreign key integrity.
