import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';

/**
 * Read-only Live Postgres Baseline Snapshot & Diff CLI for ABM Remediation (ADV-284).
 *
 * Captures ~40 domain metrics across Master Data, Operations/Fulfillment, Inventory,
 * and Finance/GL into a deterministic JSON snapshot, and optionally diffs against
 * a prior baseline snapshot (`--compare <before.json>`).
 *
 * Strictly read-only (SELECT / WITH queries only). Never modifies DB state.
 *
 * Usage:
 *   npx tsx tools/abm_baseline_snapshot.ts [--out tmp/abm_baseline_before.json]
 *   npx tsx tools/abm_baseline_snapshot.ts --out tmp/abm_baseline_after.json --compare tmp/abm_baseline_before.json
 */

const rootDir = path.resolve(__dirname, '..');
const apiRequire = createRequire(path.join(rootDir, 'apps/api/package.json'));
const postgres = apiRequire('postgres');
const dotenv = apiRequire('dotenv');

function loadEnvNoOverride(): string {
  let activeProfile = '';
  const profilePath = path.join(rootDir, '.active_profile');
  if (fs.existsSync(profilePath)) {
    activeProfile = fs.readFileSync(profilePath, 'utf8').trim();
  }
  const candidates = [
    activeProfile ? `.env.${activeProfile}` : '',
    '.env',
    '.env.local',
  ].filter(Boolean);

  for (const envFile of candidates) {
    const fullPath = path.join(rootDir, envFile);
    if (fs.existsSync(fullPath)) {
      dotenv.config({ path: fullPath, override: false });
      break;
    }
  }
  return activeProfile || 'default';
}

interface MetricDef {
  key: string;
  section: 'master_data' | 'operations' | 'inventory' | 'finance_gl' | 'hygiene';
  label: string;
  sql: string;
  /** 'zero' = target is 0 (lower is better), 'info' = informational count/amount */
  goal: 'zero' | 'info' | 'higher';
}

const METRICS: MetricDef[] = [
  // --- Master Data & CRM ---
  {
    key: 'customers_total',
    section: 'master_data',
    label: 'Customers Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.customers`,
    goal: 'info',
  },
  {
    key: 'customers_domestic_eur_bug',
    section: 'master_data',
    label: 'Domestic Customers Wrongly Mapped to EUR (non-EUR tenant)',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.customers c
          JOIN raw_abm.customers rc ON trim(rc.unique_id::text) = trim(c.source_id)
          CROSS JOIN (SELECT coalesce(base_currency, 'EUR') AS base_currency FROM herobm_core.gl_settings LIMIT 1) gs
          WHERE gs.base_currency != 'EUR'
            AND coalesce(trim(rc.currency_code::text), '0') IN ('', '0')
            AND c.currency_code = 'EUR'`,
    goal: 'zero',
  },
  {
    key: 'suppliers_total',
    section: 'master_data',
    label: 'Suppliers Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.suppliers`,
    goal: 'info',
  },
  {
    key: 'organizations_total',
    section: 'master_data',
    label: 'Organizations Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.organizations`,
    goal: 'info',
  },
  {
    key: 'contacts_total',
    section: 'master_data',
    label: 'Contacts Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.contacts`,
    goal: 'info',
  },
  {
    key: 'delivery_addresses_total',
    section: 'master_data',
    label: 'Customer Delivery Addresses',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.customer_delivery_addresses`,
    goal: 'info',
  },
  {
    key: 'products_total',
    section: 'master_data',
    label: 'Products Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.products`,
    goal: 'info',
  },
  {
    key: 'product_uoms_unnormalized',
    section: 'master_data',
    label: 'Product UoMs Unnormalized (non-uppercase or each/pcs)',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.product_uoms
          WHERE uom_code != upper(trim(uom_code))
             OR lower(trim(uom_code)) IN ('each', 'eaches', 'pc', 'pcs', 'piece', 'pieces')`,
    goal: 'zero',
  },
  {
    key: 'product_uoms_dup_sales_default',
    section: 'master_data',
    label: 'Products with >1 is_sales_default UoM',
    sql: `SELECT count(*)::numeric AS val FROM (
            SELECT product_id FROM herobm_core.product_uoms
            WHERE is_sales_default = true
            GROUP BY product_id HAVING count(*) > 1
          ) t`,
    goal: 'zero',
  },

  // --- Operations, Orders & Fulfillment ---
  {
    key: 'sales_orders_total',
    section: 'operations',
    label: 'Sales Orders Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_orders`,
    goal: 'info',
  },
  {
    key: 'sales_order_lines_total',
    section: 'operations',
    label: 'Sales Order Lines Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_order_lines`,
    goal: 'info',
  },
  {
    key: 'sales_order_lines_null_line_type',
    section: 'operations',
    label: 'Sales Order Lines with NULL line_type',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_order_lines WHERE line_type IS NULL`,
    goal: 'zero',
  },
  {
    key: 'sales_order_shipments_total',
    section: 'operations',
    label: 'Sales Order Shipments Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_order_shipments`,
    goal: 'info',
  },
  {
    key: 'sales_order_shipments_imp_empty',
    section: 'operations',
    label: 'Empty Duplicate IMP-* Sales Order Shipments',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.sales_order_shipments s
          LEFT JOIN herobm_core.sales_order_shipment_lines l ON l.shipment_id = s.shipment_id
          WHERE s.shipment_number LIKE 'IMP-%' AND l.shipment_line_id IS NULL`,
    goal: 'zero',
  },
  {
    key: 'sales_order_shipment_lines_total',
    section: 'operations',
    label: 'Sales Order Shipment Lines Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_order_shipment_lines`,
    goal: 'info',
  },
  {
    key: 'purchase_orders_total',
    section: 'operations',
    label: 'Purchase Orders Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.purchase_orders`,
    goal: 'info',
  },
  {
    key: 'purchase_orders_null_created_by',
    section: 'operations',
    label: 'Purchase Orders with NULL created_by',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.purchase_orders
          WHERE purchase_order_id != '00000000-0000-0000-0000-000000000002' AND created_by IS NULL`,
    goal: 'zero',
  },
  {
    key: 'purchase_orders_null_terms',
    section: 'operations',
    label: 'Purchase Orders with NULL terms_description',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.purchase_orders
          WHERE purchase_order_id != '00000000-0000-0000-0000-000000000002' AND terms_description IS NULL`,
    goal: 'info',
  },
  {
    key: 'purchase_order_lines_null_line_type',
    section: 'operations',
    label: 'Purchase Order Lines with NULL line_type',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.purchase_order_lines WHERE line_type IS NULL`,
    goal: 'zero',
  },
  {
    key: 'purchase_order_lines_negative_qty',
    section: 'operations',
    label: 'Purchase Order Lines with Negative Qty',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.purchase_order_lines WHERE quantity < 0`,
    goal: 'zero',
  },
  {
    key: 'goods_received_invalid_state',
    section: 'operations',
    label: 'Goods Received with Invalid state_code',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.goods_received
          WHERE state_code NOT IN ('draft', 'received', 'cancelled')`,
    goal: 'zero',
  },
  {
    key: 'goods_received_lines_invalid_putaway',
    section: 'operations',
    label: 'Goods Received Lines with Invalid putaway_status',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.goods_received_lines
          WHERE putaway_status IS NOT NULL AND putaway_status NOT IN ('pending', 'in_progress', 'completed', 'not_required')`,
    goal: 'zero',
  },
  {
    key: 'transfer_orders_invalid_state',
    section: 'operations',
    label: 'Transfer Orders with Invalid state_code',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.transfer_orders
          WHERE state_code NOT IN ('draft', 'pending', 'in_transit', 'partially_received', 'received', 'cancelled')`,
    goal: 'zero',
  },
  {
    key: 'work_orders_invalid_putaway',
    section: 'operations',
    label: 'Work Orders with Invalid putaway_status',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.work_orders
          WHERE putaway_status IS NOT NULL AND putaway_status NOT IN ('pending', 'in_progress', 'completed', 'not_required')`,
    goal: 'zero',
  },
  {
    key: 'work_orders_negative_cost',
    section: 'operations',
    label: 'Work Orders with Negative total_cost',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.work_orders WHERE coalesce(total_cost, 0) < 0`,
    goal: 'zero',
  },
  {
    key: 'work_orders_zero_components',
    section: 'operations',
    label: 'Work Orders with Zero Components',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.work_orders wo
          LEFT JOIN herobm_core.work_order_components woc ON woc.work_order_id = wo.work_order_id
          WHERE woc.work_order_component_id IS NULL`,
    goal: 'info',
  },
  {
    key: 'standalone_ghost_orders',
    section: 'operations',
    label: 'Standalone Ghost Orders (SO + PO)',
    sql: `SELECT (
            (SELECT count(*) FROM herobm_core.sales_orders WHERE order_number LIKE 'Standalone %') +
            (SELECT count(*) FROM herobm_core.purchase_orders WHERE order_number LIKE 'Standalone %')
          )::numeric AS val`,
    goal: 'zero',
  },

  // --- Inventory & Warehouse ---
  {
    key: 'bins_total',
    section: 'inventory',
    label: 'Bins Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.bins`,
    goal: 'info',
  },
  {
    key: 'bins_genuine_metadata_count',
    section: 'inventory',
    label: 'Bins with Genuine Special Type or Flags',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.bins
          WHERE bin_type != 'storage' OR is_unavailable = true OR is_bonded = true OR is_consignment = true`,
    goal: 'higher',
  },
  {
    key: 'inventory_entries_empty_adjustment',
    section: 'inventory',
    label: 'Empty ADJUSTMENT Inventory Entries',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.inventory_entries ie
          LEFT JOIN herobm_core.inventory_ledger il ON il.entry_id = ie.entry_id
          WHERE ie.source_type = 'ADJUSTMENT' AND il.ledger_id IS NULL`,
    goal: 'zero',
  },
  {
    key: 'inventory_entries_empty_initial',
    section: 'inventory',
    label: 'Empty INITIAL_IMPORT Inventory Entries',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.inventory_entries ie
          LEFT JOIN herobm_core.inventory_ledger il ON il.entry_id = ie.entry_id
          WHERE ie.source_type = 'INITIAL_IMPORT' AND il.ledger_id IS NULL`,
    goal: 'zero',
  },
  {
    key: 'inventory_ledger_value',
    section: 'inventory',
    label: 'Inventory Ledger Valuation (Base)',
    sql: `SELECT round(coalesce(sum(coalesce(total_value, quantity * coalesce(unit_cost, 0))), 0), 2) AS val
          FROM herobm_core.inventory_ledger`,
    goal: 'info',
  },
  {
    key: 'bin_contents_value',
    section: 'inventory',
    label: 'Bin Contents Valuation (Base)',
    sql: `SELECT round(coalesce(sum(bc.actual_quantity * coalesce(p.weighted_average_cost, p.standard_cost, 0)), 0), 2) AS val
          FROM herobm_core.bin_contents bc
          JOIN herobm_core.products p ON p.product_id = bc.product_id`,
    goal: 'info',
  },
  {
    key: 'ledger_vs_bin_value_diff',
    section: 'inventory',
    label: 'Inventory Ledger vs Bin Contents Valuation Drift',
    sql: `SELECT round(abs(
            (SELECT coalesce(sum(coalesce(total_value, quantity * coalesce(unit_cost, 0))), 0) FROM herobm_core.inventory_ledger) -
            (SELECT coalesce(sum(bc.actual_quantity * coalesce(p.weighted_average_cost, p.standard_cost, 0)), 0)
             FROM herobm_core.bin_contents bc JOIN herobm_core.products p ON p.product_id = bc.product_id)
          ), 2) AS val`,
    goal: 'zero',
  },

  // --- Finance, Subledger, Payments & GL ---
  {
    key: 'sales_invoices_total',
    section: 'finance_gl',
    label: 'Sales Invoices Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.sales_invoices`,
    goal: 'info',
  },
  {
    key: 'sales_invoices_null_customer_open_ar',
    section: 'finance_gl',
    label: 'Sales Invoices Open AR with NULL customer_id (Base)',
    sql: `SELECT round(coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0), 2) AS val
          FROM herobm_core.sales_invoices
          WHERE customer_id IS NULL AND state_code NOT IN ('draft', 'paid', 'cancelled')`,
    goal: 'zero',
  },
  {
    key: 'sales_credit_notes_zero_lines',
    section: 'finance_gl',
    label: 'Sales Credit Notes with Zero Lines',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.sales_credit_notes scn
          LEFT JOIN herobm_core.sales_credit_note_lines scnl ON scnl.credit_note_id = scn.credit_note_id
          WHERE scnl.credit_note_line_id IS NULL`,
    goal: 'zero',
  },
  {
    key: 'sales_credit_notes_fallback_open_ar',
    section: 'finance_gl',
    label: 'Sales Credit Notes Open AR with NULL/Fallback customer_id (Base)',
    sql: `SELECT round(coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0), 2) AS val
          FROM herobm_core.sales_credit_notes
          WHERE (customer_id IS NULL OR customer_id = '00000000-0000-0000-0000-000000000001')
            AND state_code NOT IN ('draft', 'paid', 'cancelled')`,
    goal: 'zero',
  },
  {
    key: 'purchase_debit_notes_zero_lines',
    section: 'finance_gl',
    label: 'Purchase Debit Notes with Zero Lines',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.purchase_debit_notes pdn
          LEFT JOIN herobm_core.purchase_debit_note_lines pdnl ON pdnl.debit_note_id = pdn.debit_note_id
          WHERE pdnl.debit_note_line_id IS NULL`,
    goal: 'zero',
  },
  {
    key: 'purchase_debit_notes_outstanding_gt_total',
    section: 'finance_gl',
    label: 'Purchase Debit Notes with outstanding > total',
    sql: `SELECT count(*)::numeric AS val
          FROM herobm_core.purchase_debit_notes
          WHERE coalesce(outstanding_amount, 0) > coalesce(total_amount, 0) + 0.01`,
    goal: 'zero',
  },
  {
    key: 'payment_entries_over_allocated',
    section: 'finance_gl',
    label: 'Payments with Allocations Exceeding Payment Total',
    sql: `SELECT count(*)::numeric AS val FROM (
            SELECT pe.payment_id
            FROM herobm_core.payment_entries pe
            JOIN herobm_core.payment_allocations pa ON pa.payment_id = pe.payment_id
            GROUP BY pe.payment_id, pe.total_amount
            HAVING sum(pa.allocated_amount) > pe.total_amount + 0.01
          ) t`,
    goal: 'zero',
  },
  {
    key: 'payment_entries_null_party_unalloc',
    section: 'finance_gl',
    label: 'Null-Party AR/AP Payments Unallocated Balance (Base)',
    sql: `SELECT round(coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0), 2) AS val
          FROM herobm_core.payment_entries
          WHERE party_id IS NULL
            AND payment_type IN ('customer_receipt', 'customer_refund', 'supplier_payment', 'supplier_refund')
            AND state_code NOT IN ('draft', 'cancelled')`,
    goal: 'zero',
  },
  {
    key: 'payment_allocations_total',
    section: 'finance_gl',
    label: 'Payment Allocations Total',
    sql: `SELECT count(*)::numeric AS val FROM herobm_core.payment_allocations`,
    goal: 'info',
  },
  {
    key: 'gl_trial_balance_diff',
    section: 'finance_gl',
    label: 'GL Trial Balance Debit-Credit Diff',
    sql: `SELECT round(abs(coalesce(sum(debit), 0) - coalesce(sum(credit), 0)), 2) AS val
          FROM herobm_core.gl_journal_lines`,
    goal: 'zero',
  },
  {
    key: 'ar_mapped_drift',
    section: 'finance_gl',
    label: 'Mapped-Customer AR Subledger vs GL Drift (Base)',
    sql: `WITH ar_acct AS (
            SELECT default_ar_account_id AS gl_account_id FROM herobm_core.gl_settings WHERE default_ar_account_id IS NOT NULL LIMIT 1
          ),
          sub AS (
            SELECT
              (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
               FROM herobm_core.sales_invoices WHERE customer_id IS NOT NULL AND state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
                 FROM herobm_core.sales_credit_notes WHERE customer_id IS NOT NULL AND customer_id != '00000000-0000-0000-0000-000000000001' AND state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE party_id IS NOT NULL AND payment_type = 'customer_receipt' AND state_code NOT IN ('draft', 'cancelled'))
              + (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE party_id IS NOT NULL AND payment_type = 'customer_refund' AND state_code NOT IN ('draft', 'cancelled'))
              AS amt
          ),
          gl AS (
            SELECT coalesce(sum(debit - credit), 0) AS amt
            FROM herobm_core.gl_journal_lines
            WHERE gl_account_id IN (SELECT gl_account_id FROM ar_acct)
          )
          SELECT round(sub.amt - gl.amt, 2) AS val FROM sub CROSS JOIN gl`,
    goal: 'info',
  },
  {
    key: 'ar_total_drift',
    section: 'finance_gl',
    label: 'Total AR Subledger vs GL Drift (Base)',
    sql: `WITH ar_acct AS (
            SELECT default_ar_account_id AS gl_account_id FROM herobm_core.gl_settings WHERE default_ar_account_id IS NOT NULL LIMIT 1
          ),
          sub AS (
            SELECT
              (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
               FROM herobm_core.sales_invoices WHERE state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
                 FROM herobm_core.sales_credit_notes WHERE state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE payment_type = 'customer_receipt' AND state_code NOT IN ('draft', 'cancelled'))
              + (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE payment_type = 'customer_refund' AND state_code NOT IN ('draft', 'cancelled'))
              AS amt
          ),
          gl AS (
            SELECT coalesce(sum(debit - credit), 0) AS amt
            FROM herobm_core.gl_journal_lines
            WHERE gl_account_id IN (SELECT gl_account_id FROM ar_acct)
          )
          SELECT round(sub.amt - gl.amt, 2) AS val FROM sub CROSS JOIN gl`,
    goal: 'zero',
  },
  {
    key: 'ap_total_drift',
    section: 'finance_gl',
    label: 'Total AP Subledger vs GL Drift (Base)',
    sql: `WITH ap_acct AS (
            SELECT default_ap_account_id AS gl_account_id FROM herobm_core.gl_settings WHERE default_ap_account_id IS NOT NULL LIMIT 1
          ),
          sub AS (
            SELECT
              (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
               FROM herobm_core.purchase_invoices WHERE state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_outstanding_amount, outstanding_amount, 0)), 0)
                 FROM herobm_core.purchase_debit_notes WHERE state_code NOT IN ('draft', 'cancelled'))
              - (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE payment_type = 'supplier_payment' AND state_code NOT IN ('draft', 'cancelled'))
              + (SELECT coalesce(sum(coalesce(base_unallocated_amount, unallocated_amount, 0)), 0)
                 FROM herobm_core.payment_entries WHERE payment_type = 'supplier_refund' AND state_code NOT IN ('draft', 'cancelled'))
              AS amt
          ),
          gl AS (
            SELECT coalesce(sum(credit - debit), 0) AS amt
            FROM herobm_core.gl_journal_lines
            WHERE gl_account_id IN (SELECT gl_account_id FROM ap_acct)
          )
          SELECT round(sub.amt - gl.amt, 2) AS val FROM sub CROSS JOIN gl`,
    goal: 'info',
  },

  // --- Hygiene ---
  {
    key: 'stray_core_import_tables',
    section: 'hygiene',
    label: 'Stray import_abm_* Tables in herobm_core',
    sql: `SELECT count(*)::numeric AS val
          FROM information_schema.tables
          WHERE table_schema = 'herobm_core' AND table_name LIKE 'import_abm_%'`,
    goal: 'zero',
  },
  {
    key: 'raw_abm_tables_unanalyzed',
    section: 'hygiene',
    label: 'raw_abm Tables with NULL last_analyze',
    sql: `SELECT count(*)::numeric AS val
          FROM pg_stat_user_tables
          WHERE schemaname = 'raw_abm' AND last_analyze IS NULL`,
    goal: 'zero',
  },
];

interface SnapshotFile {
  capturedAt: string;
  profile: string;
  database: string;
  metrics: Record<string, { value: number | null; error?: string; label: string; section: string; goal: string }>;
}

function parseArgs(): { outPath: string; comparePath?: string } {
  const args = process.argv.slice(2);
  let outPath = path.join(rootDir, 'tmp', 'abm_baseline_before.json');
  let comparePath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outPath = path.resolve(rootDir, args[++i]);
    } else if (args[i] === '--compare' && args[i + 1]) {
      comparePath = path.resolve(rootDir, args[++i]);
    }
  }
  return { outPath, comparePath };
}

async function main() {
  const profile = loadEnvNoOverride();
  const { outPath, comparePath } = parseArgs();

  const database = process.env.TARGET_DB || process.env.POSTGRES_DB || 'herobm';
  const sqlClient = process.env.DATABASE_URL
    ? postgres(process.env.DATABASE_URL, { max: 1 })
    : postgres({
        host: process.env.POSTGRES_HOST || 'localhost',
        port: Number(process.env.POSTGRES_PORT || 5432),
        user: process.env.POSTGRES_USER || 'postgres',
        password: process.env.POSTGRES_PASSWORD,
        database,
        max: 1,
      });

  const snapshot: SnapshotFile = {
    capturedAt: new Date().toISOString(),
    profile,
    database,
    metrics: {},
  };

  try {
    console.log(`\nCapturing ABM Live-DB Baseline Snapshot (${METRICS.length} metrics) [profile=${profile}, db=${database}]...\n`);

    for (const m of METRICS) {
      try {
        const rows = await sqlClient.unsafe(m.sql);
        const rawVal = rows?.[0]?.val;
        const numVal = rawVal !== undefined && rawVal !== null ? Number(rawVal) : 0;
        snapshot.metrics[m.key] = {
          value: Number.isNaN(numVal) ? null : numVal,
          label: m.label,
          section: m.section,
          goal: m.goal,
        };
      } catch (err: any) {
        snapshot.metrics[m.key] = {
          value: null,
          error: err?.message || String(err),
          label: m.label,
          section: m.section,
          goal: m.goal,
        };
      }
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');

    // Print concise summary table
    for (const section of ['master_data', 'operations', 'inventory', 'finance_gl', 'hygiene']) {
      console.log(`=== ${section.toUpperCase()} ===`);
      for (const m of METRICS.filter((x) => x.section === section)) {
        const res = snapshot.metrics[m.key];
        const valStr = res.error ? `ERR: ${res.error}` : String(res.value);
        console.log(`  ${m.key.padEnd(42)} : ${valStr}`);
      }
    }

    console.log(`\nSaved snapshot -> ${outPath}`);

    if (comparePath) {
      if (!fs.existsSync(comparePath)) {
        console.error(`Comparison file not found: ${comparePath}`);
        process.exit(1);
      }
      const before: SnapshotFile = JSON.parse(fs.readFileSync(comparePath, 'utf8'));
      console.log(`\n=== DIFF vs ${comparePath} (${before.capturedAt}) ===`);
      let changedCount = 0;
      let regressionCount = 0;

      for (const m of METRICS) {
        const bVal = before.metrics[m.key]?.value;
        const aVal = snapshot.metrics[m.key]?.value;
        if (bVal === aVal) continue;
        changedCount++;
        const delta = typeof bVal === 'number' && typeof aVal === 'number' ? Number((aVal - bVal).toFixed(2)) : null;
        let tag = '[CHANGED]';
        if (m.goal === 'zero' && typeof bVal === 'number' && typeof aVal === 'number') {
          if (Math.abs(aVal) < Math.abs(bVal)) tag = '[IMPROVED]';
          else if (Math.abs(aVal) > Math.abs(bVal)) {
            tag = '[REGRESSION]';
            regressionCount++;
          }
        } else if (m.goal === 'higher' && typeof bVal === 'number' && typeof aVal === 'number') {
          if (aVal > bVal) tag = '[IMPROVED]';
          else if (aVal < bVal) {
            tag = '[REGRESSION]';
            regressionCount++;
          }
        }
        console.log(`  ${tag.padEnd(12)} ${m.key.padEnd(40)} ${String(bVal).padStart(12)} -> ${String(aVal).padStart(12)} (delta: ${delta})`);
      }

      if (changedCount === 0) {
        console.log('  (No metric changes detected.)');
      } else if (regressionCount > 0) {
        console.log(`\n[!] ${regressionCount} potential regression(s) detected in goal-tracked metrics.`);
      } else {
        console.log(`\n[OK] ${changedCount} metric(s) changed with 0 goal regressions.`);
      }
    }
  } finally {
    await sqlClient.end();
  }
}

main().catch((err) => {
  console.error('Baseline snapshot failed:', err);
  process.exit(1);
});
