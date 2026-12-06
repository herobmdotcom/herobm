# ops-portal Modular Translations (`messages/en/*.json`)

This document describes the structure, domain modularity, and conventions for the ops-portal i18n translation system.

## Architecture

The app uses [next-intl](https://next-intl.dev/) with **strict type checking** and **domain-scoped modularity**. Translations are maintained in domain JSON files under `messages/en/` (e.g., `admin.json`, `salesOrders.json`, `common.json`) and aggregated through `messages/en/index.ts`.

Every key referenced via `t('key')` or `useTranslations('namespace')` is verified at compile-time by TypeScript against the aggregated message types.

### Validation Commands

```bash
make verify-i18n          # Runs missing key checks, duplicate key checks, and linting
make typecheck-portal     # Full TypeScript validation of translation keys
```

If this fails with `TS2345` errors referencing `NamespacedMessageKeys`, it means the translation key is missing from the corresponding modular file under `messages/en/*.json`.

## Namespace Structure

| Namespace | Scope | Example Keys |
|---|---|---|
| `common` | Shared across all pages — buttons, columns, states, errors, filters | `common.save`, `common.columns.name`, `common.states.active` |
| `customers` | Customer management module | `customers.title`, `customers.columns.customerNumber` |
| `suppliers` | Supplier management | `suppliers.title`, `suppliers.compliance.reason` |
| `products` | Product catalogue & storage | `products.generalInfo`, `products.storage.addBinLink` |
| `salesOrders` | Sales order workflow | `salesOrders.lineItems`, `salesOrders.buttons.copyOrder` |
| `salesInvoices` | Sales invoices & credit notes | `salesInvoices.title` |
| `counterSale` | Over-the-counter POS sales | `counterSale.title` |
| `purchaseOrders` | Purchase order workflow | `purchaseOrders.lineItems`, `purchaseOrders.flow.title` |
| `goodsReceived` | Inbound receiving & inspection | `goodsReceived.title` |
| `inventory` | Inventory ledger & movements | `inventory.title`, `inventory.ledger.columns.product` |
| `bins` | Bin/location management | `bins.title`, `bins.columns.locationName` |
| `picking` | Pick/pack/ship workflow | `picking.title`, `picking.actions.pickAll` |
| `fulfillment` | Fulfillment queues & allocations | `fulfillment.title` |
| `shipments` | Outbound customer shipments | `shipments.title` |
| `shipping` | Shipping dispatch & carrier ops | `shipping.title` |
| `scanToDispatch` | Barcode scan-to-dispatch workflow | `scanToDispatch.title` |
| `transfers` | Inter-warehouse stock transfers | `transfers.title` |
| `stocktake` / `stocktakes` | Physical stocktakes & cycle counts | `stocktakes.title` |
| `demand` | Demand restock & movement analysis | `demand.title` |
| `workOrders` | Manufacturing work orders & BOMs | `workOrders.title` |
| `projects` | Delivery projects, tasks & budgets | `projects.title` |
| `crm` | Organizations, contacts, opportunities, activities & map | `crm.title` |
| `deliveryAddress` | Customer delivery address forms | `deliveryAddress.title` |
| `gl` | General Ledger / Journal entries / Financial statements | `gl.title`, `gl.columns.debit` |
| `payments` | Customer receipts & supplier payments | `payments.title` |
| `reporting` | Dynamic business reports & exports | `reporting.title` |
| `schemaBuilder` | Custom fields JSON Schema builder | `schemaBuilder.title` |
| `enrichment` | External data enrichment workflows | `enrichment.title` |
| `dashboard` | Dashboard & quick actions | `dashboard.title`, `dashboard.timeline.relativeUnits.h` |
| `sidebar` | Navigation sidebar | `sidebar.items.dashboard`, `sidebar.groups.admin` |
| `portal` | Global portal shell & chrome | `portal.title` |
| `help` | In-app Help Center & drawer | `help.title` |
| `admin` | Admin module (settings, reporting, groups, users, roles, developers, events, logs) | `admin.settings.title`, `admin.reporting.form.labels.displayName` |
| `setup` | Initial setup wizard | `setup.title`, `setup.fields.companyName` |
| `toast` | Legacy toast messages (prefer namespace-local `toasts.*`) | `toast.orderArchived` |
| `confirm` | Confirmation dialog text | `confirm.archiveOrder` |

### Sub-namespaces within `admin`

The `admin` namespace (`messages/en/admin.json`) contains 18 top-level sections:

```
admin
├── businessReports   # Business report configuration & execution
├── common            # Shared admin strings (notConfigured, defDiscount, etc.)
├── customerGroups    # Customer group CRUD & PDF hook overrides
├── developers        # API keys, webhooks & developer settings
├── discountMatrix    # Pricing & maximum discount matrix rules
├── emailOutbox       # Outbound email queue & retries
├── eventQueue        # Outbox event monitoring
├── integrations      # External system integrations
├── productGroups     # Product group CRUD
├── reconciliations   # Bank & GL reconciliation admin
├── reporting
│   ├── form          # Template editor (labels, placeholders, toasts, buttons)
│   ├── hooks         # Hook assignment table
│   └── grid          # Template list grid
├── roles             # Casbin RBAC role matrix
├── settings          # Company, financial, CRM, project & custom field settings
├── supplierGroups    # Supplier group CRUD & PDF hook overrides
├── supplierInvoices  # Supplier invoice admin tools
├── systemLogs        # System log viewer
├── users             # User directory & 2FA management
└── version           # System version & diagnostics
```

## Conventions

### 1. Namespace Binding

Always bind to the most specific namespace:

```tsx
// ✅ Good — scoped to the module
const t = useTranslations('salesOrders');
t('buttons.copyOrder');

// ✅ Good — for shared keys
const tCommon = useTranslations('common');
tCommon('save');

// ✅ OK — root-level for cross-cutting keys  
const t = useTranslations();
t('products.storage.toastLinkUpdated');
```

### 2. Key Naming

Use consistent sub-key groupings within each namespace:

| Group | Purpose | Example |
|---|---|---|
| `title`, `subtitle` | Page/section headings | `salesOrders.title` |
| `columns.*` | Data grid column headers | `common.columns.name` |
| `buttons.*` | Action buttons | `salesOrders.buttons.createOrder` |
| `labels.*` | Form field labels | `admin.settings.labels.companyName` |
| `placeholders.*` | Input placeholder text | `admin.settings.placeholders.email` |
| `toasts.*` | Toast notification messages | `admin.settings.toasts.gstCreated` |
| `errors.*` | Error messages | `common.errors.failedToCreateOrder` |
| `states.*` | Status labels | `common.states.active` |
| `actions.*` | Action labels (edit, delete) | `admin.settings.actions.create` |
| `sections.*` | Section headings within a page | `admin.settings.sections.company` |
| `confirmations.*` | Confirmation dialog text | `admin.settings.confirmations.deleteGst` |

### 3. Adding New Keys

When adding a new translation key:

1. **Identify the namespace** — Does the key belong to an existing module (`salesOrders`, `products`, etc.) or is it cross-cutting (`common`)?
2. **Use the correct sub-group** — Follow the table above.
3. **Run typecheck & i18n checks** — `make verify-i18n` and `make typecheck-portal` to confirm the key is synced and recognized.
4. **Avoid duplication** — Check if a similar key already exists in `common` before creating a module-specific one.

### 4. Shared vs. Module-Specific

- Put strings used in **2+ modules** under `common` (e.g., column headers, button labels, states).
- Put strings specific to **one page/feature** under that feature's namespace.
- **Do not** create top-level namespaces for one-off concerns. Nest them instead (e.g., `admin.settings`, not `settings`).
