import {
  activities,
  apiKeys,
  appSettings,
  backorders,
  bankStatementLines,
  binContents,
  bins,
  contacts,
  costCenters,
  crmActivities,
  crmActivityContacts,
  crmSettings,
  csvMappingProfiles,
  customerDeliveryAddresses,
  customerGroups,
  customers,
  discountMatrix,
  emailOutbox,
  exchangeRates,
  financialEvents,
  glAccounts,
  glFiscalPeriods,
  glJournalEntries,
  glJournalLines,
  glMatchGroups,
  glReconciliations,
  glSettings,
  goodsReceived,
  goodsReceivedLines,
  integrations,
  inventoryEntries,
  inventoryEvents,
  inventoryLedger,
  locations,
  masterDataEvents,
  opportunities,
  opportunityContacts,
  opportunityNotes,
  opportunityOrganizations,
  organizationContactLinks,
  organizationNotes,
  organizationOrganizationLinks,
  organizations,
  paymentAllocations,
  paymentEntries,
  paymentLines,
  procurementEvents,
  productComponents,
  productDefaultBins,
  productGroups,
  products,
  productSettings,
  productSuppliers,
  productUoms,
  projectBudgetLines,
  projectLedgerEntries,
  projectResources,
  projects,
  projectTasks,
  purchaseDebitNoteLines,
  purchaseDebitNotes,
  purchaseDebitNoteShipments,
  purchaseInvoiceLines,
  purchaseInvoices,
  purchaseOrderLineItems,
  purchaseOrderReturnLines,
  purchaseOrderReturns,
  purchaseOrderReturnShipmentLines,
  purchaseOrderReturnShipments,
  purchaseOrders,
  purchasingSettings,
  reconciliationRules,
  salesCreditNoteLines,
  salesCreditNotes,
  salesEvents,
  salesInvoiceLines,
  salesInvoices,
  salesOrderLineItems,
  salesOrderPicks,
  salesOrderReturnLines,
  salesOrderReturns,
  salesOrders,
  salesOrderShipmentLines,
  salesOrderShipments,
  salesSettings,
  stocktakeCounts,
  stocktakeLines,
  stocktakes,
  supplierExpiries,
  supplierGroups,
  suppliers,
  taxCategories,
  taxPositionMappings,
  taxPositions,
  tenantSettings,
  tradingTerms,
  transferOrderLines,
  transferOrderPicks,
  transferOrderReceiptLines,
  transferOrderReceipts,
  transferOrders,
  transferOrderShipmentLines,
  transferOrderShipments,
  uomDictionary,
  users,
  warehouseEvents,
  webhooks,
  workOrderComponents,
  workOrderPicks,
  workOrders,
  zones,
} from '@herobm/db-schema';
import {
  BACKORDER_STATE,
  BIN_TYPE,
  computeCanonicalPayloadHash,
  computeEntryHash,
  CONTACT_STATE,
  CRM_ACTIVITY_PRIORITY,
  CRM_ACTIVITY_STATUS,
  CRM_ACTIVITY_TYPE,
  CUSTOMER_STATE,
  DEFAULT_OPPORTUNITY_CONTACT_ROLES,
  DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES,
  DEFAULT_OPPORTUNITY_STAGES,
  DEFAULT_OPPORTUNITY_TYPES,
  DEFAULT_ORGANIZATION_CONTACT_ROLES,
  DEFAULT_ORGANIZATION_TAGS,
  DEFAULT_REFERRAL_MODES,
  GENESIS_HASH,
  GOODS_RECEIVED_STATE,
  MATCH_STATUS,
  OPPORTUNITY_STATE,
  ORGANIZATION_STATE,
  PAYMENT_STATE,
  PAYMENT_TYPE,
  PRODUCT_STATE,
  PROJECT_BILLING_TYPE,
  PROJECT_LEDGER_ENTRY_TYPE,
  PROJECT_LINE_TYPE,
  PROJECT_SOURCE_TYPE,
  PROJECT_STATE,
  PROJECT_TASK_STATE,
  PURCHASE_DEBIT_NOTE_STATE,
  PURCHASE_INVOICE_STATE,
  PURCHASE_ORDER_STATE,
  PURCHASE_RETURN_SHIPMENT_STATE,
  PURCHASE_RETURN_STATE,
  PurchaseOrderState,
  PUTAWAY_STATUS,
  RECONCILIATION_STATE,
  RESOURCE_TYPE,
  RETURN_STATE,
  SALES_CREDIT_NOTE_STATE,
  SALES_INVOICE_STATE,
  SALES_ORDER_PICK_STATE,
  SALES_ORDER_STATE,
  SalesOrderState,
  SHIPMENT_STATE,
  STOCKTAKE_STATE,
  SUPPLIER_STATE,
  TRANSFER_ORDER_PICK_STATE,
  TRANSFER_ORDER_STATE,
  TransferOrderState,
  WORK_ORDER_PICK_STATE,
  WORK_ORDER_STATE,
  WorkOrderState,
} from '@herobm/shared';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { and, eq, sql } from 'drizzle-orm';
import * as readline from 'readline';

// Import standard setup functions
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { executeLedgerIntegrityAudit } from '../../gl/gl-integrity-audit.utils';
import { runProdSeeds } from '../prod';
import { seedCoaAccounts, seedCoaSettings } from '../prod/core';
import type { SeedDB } from '../run';

function uuid() {
  return crypto.randomUUID();
}

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomItem<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomDate(start: Date, end: Date) {
  return new Date(
    start.getTime() + Math.random() * (end.getTime() - start.getTime()),
  );
}

export async function wipeDatabase(db: SeedDB) {
  console.log('Wiping existing database tables (CASCADE)...');
  await db.execute(sql`
    TRUNCATE TABLE 
      herobm_core.payment_allocations, herobm_core.payment_lines, herobm_core.payment_entries,
      herobm_core.bank_statement_lines, herobm_core.gl_match_groups, herobm_core.gl_reconciliations,
      herobm_core.reconciliation_rules, herobm_core.reconciliation_events, herobm_core.csv_mapping_profiles,
      herobm_core.gl_journal_lines, herobm_core.gl_journal_entries, herobm_core.gl_fiscal_periods,
      herobm_core.project_ledger_entries, herobm_core.project_budget_lines, herobm_core.project_resource_assignments, herobm_core.project_notes, herobm_core.project_tasks, herobm_core.project_resources, herobm_core.projects, herobm_core.project_settings,
      herobm_core.stocktake_counts, herobm_core.stocktake_lines, herobm_core.stocktakes,
      herobm_core.inventory_ledger, herobm_core.inventory_entries, herobm_core.bin_contents, herobm_core.product_default_bins,
      herobm_core.transfer_order_receipt_lines, herobm_core.transfer_order_receipts,
      herobm_core.transfer_order_shipment_lines, herobm_core.transfer_order_shipments,
      herobm_core.transfer_order_picks, herobm_core.transfer_order_lines, herobm_core.transfer_orders,
      herobm_core.work_order_picks, herobm_core.work_order_components, herobm_core.work_orders, herobm_core.manufacturing_settings,
      herobm_core.sales_credit_note_lines, herobm_core.sales_credit_notes, herobm_core.sales_order_return_lines, herobm_core.sales_order_returns,
      herobm_core.sales_invoice_lines, herobm_core.sales_invoices, herobm_core.sales_order_shipment_lines, herobm_core.sales_order_shipments,
      herobm_core.sales_order_picks, herobm_core.sales_order_lines, herobm_core.sales_orders, herobm_core.backorders, herobm_core.sales_settings,
      herobm_core.purchase_invoice_receipts, herobm_core.purchase_invoice_lines, herobm_core.purchase_invoices,
      herobm_core.purchase_debit_note_shipments, herobm_core.purchase_debit_note_lines, herobm_core.purchase_debit_notes,
      herobm_core.purchase_order_return_shipment_lines, herobm_core.purchase_order_return_shipments, herobm_core.purchase_order_return_lines, herobm_core.purchase_order_returns,
      herobm_core.goods_received_lines, herobm_core.goods_received, herobm_core.purchase_order_lines, herobm_core.purchase_orders, herobm_core.purchasing_settings,
      herobm_core.supplier_expiries, herobm_core.product_suppliers, herobm_core.product_components, herobm_core.product_uoms, herobm_core.product_images, herobm_core.discount_matrix,
      herobm_core.products, herobm_core.product_groups, herobm_core.product_settings, herobm_core.uom_dictionary,
      herobm_core.customer_group_pdf_hooks, herobm_core.supplier_group_pdf_hooks,
      herobm_core.customer_delivery_addresses, herobm_core.customers, herobm_core.customer_groups,
      herobm_core.suppliers, herobm_core.supplier_groups,
      herobm_core.organization_contact_links, herobm_core.organization_organization_links, herobm_core.organization_notes, herobm_core.contacts,
      herobm_core.crm_activity_contacts, herobm_core.crm_activities, herobm_core.crm_settings,
      herobm_core.opportunity_organizations, herobm_core.opportunity_contacts, herobm_core.opportunity_notes, herobm_core.opportunities,
      herobm_core.organizations,
      herobm_core.bins, herobm_core.zones, herobm_core.locations,
      herobm_core.exchange_rates,
      herobm_core.tax_position_mappings, herobm_core.tax_positions, herobm_core.tax_categories, herobm_core.trading_terms,
      herobm_core.cost_centers, herobm_core.activities, herobm_core.gl_settings, herobm_core.gl_accounts,
      herobm_core.procurement_events, herobm_core.sales_events, herobm_core.warehouse_events, herobm_core.master_data_events,
      herobm_core.financial_events, herobm_core.inventory_events, herobm_core.system_events, herobm_core.user_events,
      herobm_core.business_report_events, herobm_core.email_events, herobm_core.integration_events, herobm_core.group_events,
      herobm_core.pdf_template_contexts, herobm_core.pdf_template_hooks, herobm_core.pdf_templates, herobm_core.business_reports,
      herobm_core.api_keys, herobm_core.webhook_deliveries, herobm_core.webhooks, herobm_core.outbox, herobm_core.email_outbox, herobm_core.integrations,
      herobm_core.macros, herobm_core.idempotency_keys, herobm_core._pipeline_jobs,
      herobm_core.tenant_settings, herobm_core.app_settings, herobm_core.user_settings, herobm_core.user_two_factor, herobm_core.users, herobm_core.casbin_rule
    CASCADE;
  `);
  console.log('Database wiped.');
}

export interface MasterLocation {
  id: string;
  code: string;
  name: string;
  storageBinId: string;
  pickBinId: string;
  bulkBinId: string;
  stagingBinId: string;
  wipBinId: string;
  quarantineBinId: string;
  mainZoneId: string;
  pickZoneId: string;
  handlingZoneId: string;
  receivingBinId: string;
  shippingBinId: string;
  customerReturnsBinId: string;
  systemQuarantineBinId: string;
}

export interface MasterProduct {
  id: string;
  number: string;
  name: string;
  imagePath?: string;
  listPrice: number;
  standardCost: number;
  tradePrice: number;
  productGroupId: string;
  isKit?: boolean;
}

export interface MasterOrganizationSupplier {
  organizationId: string;
  vendorId: string;
  number: string;
  name: string;
  currencyCode: string;
  contactId: string;
}

export interface MasterOrganizationCustomer {
  organizationId: string;
  customerId: string;
  number: string;
  name: string;
  customerGroupId: string;
  currencyCode: string;
  contactId: string;
}

export interface MasterResource {
  id: string;
  number: string;
  name: string;
  resourceType: string;
  baseUom: string;
  directUnitCost: number;
  unitPrice: number;
}

export interface MasterData {
  locs: MasterLocation[];
  sups: MasterOrganizationSupplier[];
  custs: MasterOrganizationCustomer[];
  prods: MasterProduct[];
  kitProds: MasterProduct[];
  resources: MasterResource[];
  taxCategoryId: string;
  baseCurrency: string;
  bankAccountId: string;
  arAccountId: string;
  apAccountId: string;
  salesAccountId: string;
  cogsAccountId: string;
  inventoryAccountId: string;
  costCenterId: string;
  activityId: string;
  opps: {
    opp1: string;
    opp2: string;
    opp3: string;
    opp4: string;
    opp5: string;
    opp6: string;
    opp7: string;
    opp8: string;
    opp9: string;
    opp10: string;
  };
}

export async function seedMasterData(
  db: SeedDB,
  region = 'us_standard',
): Promise<MasterData> {
  console.log(
    `Seeding Comprehensive Master Data (Region: ${region}) across all domains...`,
  );

  // 1. Resolve Base GL Settings, Dimensions & Accounts
  const glSettingRows = await db.select().from(glSettings).limit(1);
  const baseCurrency =
    glSettingRows[0]?.baseCurrency ||
    (region === 'au_standard' ? 'AUD' : 'USD'); // baseCurrency fallback

  const taxCatRows = await db.select().from(taxCategories);
  const taxCatId = taxCatRows[0]?.taxCategoryId;
  if (!taxCatId) {
    throw new Error(
      'Tax categories must be seeded before running master data.',
    );
  }

  // Seed Tax Positions & Mappings
  const posDomesticId = uuid();
  const posExportId = uuid();
  const posExemptId = uuid();

  await db
    .insert(taxPositions)
    .values([
      {
        taxPositionId: posDomesticId,
        code: 'DOMESTIC',
        title: 'Domestic Standard Tax Rules',
      },
      {
        taxPositionId: posExportId,
        code: 'EXPORT',
        title: 'Export Zero-Rated Tax Rules',
      },
      {
        taxPositionId: posExemptId,
        code: 'EXEMPT_ENTITY',
        title: 'Tax-Exempt Entity / Non-Profit Rules',
      },
    ])
    .onConflictDoNothing();

  const zeroTaxCat =
    taxCatRows.find((c) => c.type === 'zero_rated') || taxCatRows[0];
  const exemptTaxCat =
    taxCatRows.find((c) => c.type === 'exempt') || taxCatRows[0];

  if (taxCatId !== zeroTaxCat.taxCategoryId) {
    await db
      .insert(taxPositionMappings)
      .values({
        mappingId: uuid(),
        taxPositionId: posExportId,
        sourceTaxCategoryId: taxCatId,
        destinationTaxCategoryId: zeroTaxCat.taxCategoryId,
      })
      .onConflictDoNothing();
  }

  if (taxCatId !== exemptTaxCat.taxCategoryId) {
    await db
      .insert(taxPositionMappings)
      .values({
        mappingId: uuid(),
        taxPositionId: posExemptId,
        sourceTaxCategoryId: taxCatId,
        destinationTaxCategoryId: exemptTaxCat.taxCategoryId,
      })
      .onConflictDoNothing();
  }

  const defaultTermRows = await db
    .select()
    .from(tradingTerms)
    .where(eq(tradingTerms.code, 'NET30'))
    .limit(1);
  const termId = defaultTermRows[0]?.tradingTermsId || null;

  // Resolve Key GL Accounts for Transactions
  const allGlAccounts = await db.select().from(glAccounts);
  const defaultAccount =
    allGlAccounts.find((a) => !a.isGroup)?.glAccountId ||
    allGlAccounts[0]?.glAccountId ||
    '';
  const findAccount = (codePrefix: string): string =>
    allGlAccounts.find(
      (a) => !a.isGroup && a.accountCode.startsWith(codePrefix),
    )?.glAccountId || defaultAccount;

  const bankAccountId =
    findAccount('1000') || findAccount('1110') || defaultAccount;
  const arAccountId =
    glSettingRows[0]?.defaultArAccountId ||
    findAccount('1100') ||
    findAccount('1200') ||
    defaultAccount;
  const apAccountId =
    glSettingRows[0]?.defaultApAccountId ||
    findAccount('2100') ||
    findAccount('2000') ||
    defaultAccount;
  const salesAccountId =
    glSettingRows[0]?.defaultRevenueAccountId ||
    findAccount('4100') ||
    findAccount('4000') ||
    defaultAccount;
  const cogsAccountId =
    glSettingRows[0]?.defaultCogsAccountId ||
    findAccount('5100') ||
    findAccount('5000') ||
    defaultAccount;
  const inventoryAccountId =
    glSettingRows[0]?.defaultInventoryAccountId ||
    findAccount('1300') ||
    findAccount('1400') ||
    defaultAccount;

  // Resolve Financial Dimensions
  const costCenterRows = await db.select().from(costCenters).limit(1);
  const costCenterId = costCenterRows[0]?.costCenterId || uuid();

  const activityRows = await db.select().from(activities).limit(1);
  const activityId = activityRows[0]?.activityId || uuid();

  // 2. Exchange Rates
  const fxRates = [
    { code: 'USD', name: 'US Dollar', buy: '1.0000', sell: '1.0000' }, // testData
    { code: 'EUR', name: 'Euro', buy: '1.0850', sell: '1.0920' }, // testData
    { code: 'JPY', name: 'Japanese Yen', buy: '0.0068', sell: '0.0070' }, // testData
    { code: 'AUD', name: 'Australian Dollar', buy: '0.6550', sell: '0.6620' }, // testData
    { code: 'GBP', name: 'British Pound', buy: '1.2750', sell: '1.2820' }, // testData
  ];

  for (const fx of fxRates) {
    await db
      .insert(exchangeRates)
      .values({
        exchangeRateId: uuid(),
        currencyCode: fx.code,
        currencyName: fx.name,
        buyRate: fx.buy,
        sellRate: fx.sell,
        effectiveDate: new Date(),
        updatedOn: new Date(),
      })
      .onConflictDoNothing();
  }

  // 3. Locations (Warehouses), Zones, and Bins
  const locConfigs = [
    {
      id: uuid(),
      code: 'WC-DC',
      name: 'West Coast Logistics Hub',
      addressLine1: '1000 Santa Fe Ave',
      city: 'Los Angeles',
      stateOrProvince: 'CA',
      postalCode: '90021',
      country: 'US',
    },
    {
      id: uuid(),
      code: 'C-DC',
      name: 'Central Retail DC',
      addressLine1: '2500 Distribution Way',
      city: 'Dallas',
      stateOrProvince: 'TX',
      postalCode: '75261',
      country: 'US',
    },
    {
      id: uuid(),
      code: 'EC-DC',
      name: 'East Coast Distribution Center',
      addressLine1: '400 Lehigh Valley Logistics Rd',
      city: 'Allentown',
      stateOrProvince: 'PA',
      postalCode: '18109',
      country: 'US',
    },
  ];

  const locs: MasterLocation[] = [];

  for (const loc of locConfigs) {
    await db
      .insert(locations)
      .values({
        locationId: loc.id,
        code: loc.code,
        name: loc.name,
        addressLine1: loc.addressLine1,
        city: loc.city,
        stateOrProvince: loc.stateOrProvince,
        postalCode: loc.postalCode,
        country: loc.country,
        source: 'app',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    // Resolve or create HANDLING zone
    let [handlingZone] = await db
      .select({ zoneId: zones.zoneId })
      .from(zones)
      .where(and(eq(zones.locationId, loc.id), eq(zones.code, 'HANDLING')))
      .limit(1);

    if (!handlingZone) {
      const [insertedZone] = await db
        .insert(zones)
        .values({
          zoneId: uuid(),
          locationId: loc.id,
          code: 'HANDLING',
          name: 'Handling Zone',
          source: 'system',
          createdBy: 'system',
        })
        .onConflictDoNothing()
        .returning({ zoneId: zones.zoneId });

      if (insertedZone) {
        handlingZone = insertedZone;
      } else {
        const [reFetched] = await db
          .select({ zoneId: zones.zoneId })
          .from(zones)
          .where(and(eq(zones.locationId, loc.id), eq(zones.code, 'HANDLING')))
          .limit(1);
        handlingZone = reFetched;
      }
    }
    const actualHandlingZoneId = handlingZone.zoneId;

    const mainZoneId = uuid();
    const pickZoneId = uuid();
    const bulkZoneId = uuid();
    const stagingZoneId = uuid();
    const mfgZoneId = uuid();
    const qcZoneId = uuid();

    await db
      .insert(zones)
      .values([
        {
          zoneId: mainZoneId,
          locationId: loc.id,
          code: 'MAIN',
          name: 'Main Storage Zone',
          source: 'app',
          createdBy: 'system',
        },
        {
          zoneId: pickZoneId,
          locationId: loc.id,
          code: 'PICK',
          name: 'Active Pick Zone',
          source: 'app',
          createdBy: 'system',
        },
        {
          zoneId: bulkZoneId,
          locationId: loc.id,
          code: 'BULK',
          name: 'Bulk Pallet Racking',
          source: 'app',
          createdBy: 'system',
        },
        {
          zoneId: stagingZoneId,
          locationId: loc.id,
          code: 'STAGE',
          name: 'Inbound/Outbound Staging Area',
          source: 'app',
          createdBy: 'system',
        },
        {
          zoneId: mfgZoneId,
          locationId: loc.id,
          code: 'MFG',
          name: 'Light Assembly & WIP Staging',
          source: 'app',
          createdBy: 'system',
        },
        {
          zoneId: qcZoneId,
          locationId: loc.id,
          code: 'QC',
          name: 'Quality Control & Quarantine',
          source: 'app',
          createdBy: 'system',
        },
      ])
      .onConflictDoNothing();

    const systemBinDefs = [
      { binNumber: 'RECEIVING', binType: BIN_TYPE.STAGING },
      { binNumber: 'SHIPPING', binType: BIN_TYPE.STAGING },
      { binNumber: 'CUSTOMER_RETURNS', binType: BIN_TYPE.STAGING },
      { binNumber: 'SUPPLIER_RETURNS', binType: BIN_TYPE.STAGING },
      { binNumber: 'INTRA_TRANSIT', binType: BIN_TYPE.IN_TRANSIT },
      { binNumber: 'QUARANTINE', binType: BIN_TYPE.QUARANTINE },
    ];

    for (const def of systemBinDefs) {
      await db
        .insert(bins)
        .values({
          binId: uuid(),
          zoneId: actualHandlingZoneId,
          binNumber: def.binNumber,
          binType: def.binType,
          source: 'system',
          isUnavailable: true,
          createdBy: 'system',
        })
        .onConflictDoNothing();
    }

    const resolvedSystemBins = await db
      .select({ binId: bins.binId, binNumber: bins.binNumber })
      .from(bins)
      .where(eq(bins.zoneId, actualHandlingZoneId));

    const actualReceivingBinId = resolvedSystemBins.find(
      (b) => b.binNumber === 'RECEIVING',
    )!.binId;
    const actualShippingBinId = resolvedSystemBins.find(
      (b) => b.binNumber === 'SHIPPING',
    )!.binId;
    const actualCustomerReturnsBinId = resolvedSystemBins.find(
      (b) => b.binNumber === 'CUSTOMER_RETURNS',
    )!.binId;
    const actualSystemQuarantineBinId = resolvedSystemBins.find(
      (b) => b.binNumber === 'QUARANTINE',
    )!.binId;

    const storageBinId = uuid();
    const pickBinId = uuid();
    const bulkBinId = uuid();
    const stagingBinId = uuid();
    const wipBinId = uuid();
    const quarantineBinId = uuid();

    await db
      .insert(bins)
      .values([
        {
          binId: storageBinId,
          zoneId: mainZoneId,
          binNumber: `${loc.code}-STR-01`,
          binType: BIN_TYPE.STORAGE,
          source: 'app',
          createdBy: 'system',
        },
        {
          binId: pickBinId,
          zoneId: pickZoneId,
          binNumber: `${loc.code}-PCK-01`,
          binType: BIN_TYPE.PICK,
          source: 'app',
          createdBy: 'system',
        },
        {
          binId: bulkBinId,
          zoneId: bulkZoneId,
          binNumber: `${loc.code}-BLK-01`,
          binType: BIN_TYPE.BULK,
          source: 'app',
          createdBy: 'system',
        },
        {
          binId: stagingBinId,
          zoneId: stagingZoneId,
          binNumber: `${loc.code}-STG-01`,
          binType: BIN_TYPE.STAGING,
          source: 'app',
          createdBy: 'system',
        },
        {
          binId: wipBinId,
          zoneId: mfgZoneId,
          binNumber: `${loc.code}-WIP-01`,
          binType: BIN_TYPE.WIP,
          source: 'app',
          createdBy: 'system',
        },
        {
          binId: quarantineBinId,
          zoneId: qcZoneId,
          binNumber: `${loc.code}-QC-01`,
          binType: BIN_TYPE.QUARANTINE,
          source: 'app',
          createdBy: 'system',
        },
      ])
      .onConflictDoNothing();

    locs.push({
      id: loc.id,
      code: loc.code,
      name: loc.name,
      storageBinId,
      pickBinId,
      bulkBinId,
      stagingBinId,
      wipBinId,
      quarantineBinId,
      mainZoneId,
      pickZoneId,
      handlingZoneId: actualHandlingZoneId,
      receivingBinId: actualReceivingBinId,
      shippingBinId: actualShippingBinId,
      customerReturnsBinId: actualCustomerReturnsBinId,
      systemQuarantineBinId: actualSystemQuarantineBinId,
    });
  }

  // 4. Product Groups & UOMs
  const powerToolsGroupId = uuid();
  const handToolsGroupId = uuid();
  const accessoriesGroupId = uuid();
  const kitsGroupId = uuid();

  await db
    .insert(productGroups)
    .values([
      {
        productGroupId: powerToolsGroupId,
        groupCode: 'POWER-TOOLS',
        name: 'Power Tools & Machinery',
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
      },
      {
        productGroupId: handToolsGroupId,
        groupCode: 'HAND-TOOLS',
        name: 'Hand Tools & Manual Equipment',
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
      },
      {
        productGroupId: accessoriesGroupId,
        groupCode: 'ACCESSORIES',
        name: 'Accessories, Bits & Fasteners',
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
      },
      {
        productGroupId: kitsGroupId,
        groupCode: 'KITS-BUNDLES',
        name: 'Assembled Tool Kits & Contractor Bundles',
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(uomDictionary)
    .values([
      { uomCode: 'EA', description: 'Each', category: 'goods' },
      { uomCode: 'BOX', description: 'Box of 10 Units', category: 'goods' },
      { uomCode: 'KG', description: 'Kilograms', category: 'goods' },
      { uomCode: 'SET', description: 'Complete Tool Set', category: 'goods' },
      { uomCode: 'KIT', description: 'Manufactured Kit', category: 'goods' },
      {
        uomCode: 'PALLET',
        description: 'Master Shipping Pallet',
        category: 'goods',
      },
      { uomCode: 'HR', description: 'Hourly Rate', category: 'service' },
      { uomCode: 'HOUR', description: 'Labor Hours', category: 'service' },
      { uomCode: 'DAY', description: 'Labor Days', category: 'service' },
      {
        uomCode: 'JOB',
        description: 'Fixed Job / Deliverable',
        category: 'service',
      },
    ])
    .onConflictDoNothing();

  // 5. Products (Standard + Manufactured Kit BOMs)
  const baseProdConfigs = [
    {
      id: uuid(),
      number: 'TL-1001',
      name: '18V Cordless Hammer Drill',
      imagePath: 'demo/tl-1001.jpg',
      listPrice: 199.99,
      standardCost: 110.0,
      tradePrice: 169.99,
      productGroupId: powerToolsGroupId,
    },
    {
      id: uuid(),
      number: 'TL-1002',
      name: '20V Max Circular Saw 7-1/4"',
      imagePath: 'demo/tl-1002.jpg',
      listPrice: 149.5,
      standardCost: 85.0,
      tradePrice: 129.5,
      productGroupId: powerToolsGroupId,
    },
    {
      id: uuid(),
      number: 'TL-1003',
      name: '4-1/2" Angle Grinder 11 Amp',
      imagePath: 'demo/tl-1003.jpg',
      listPrice: 89.0,
      standardCost: 48.0,
      tradePrice: 75.0,
      productGroupId: powerToolsGroupId,
    },
    {
      id: uuid(),
      number: 'HT-2001',
      name: '16oz Anti-Vibration Claw Hammer',
      imagePath: 'demo/ht-2001.jpg',
      listPrice: 24.99,
      standardCost: 12.0,
      tradePrice: 19.99,
      productGroupId: handToolsGroupId,
    },
    {
      id: uuid(),
      number: 'HT-2002',
      name: '25ft Magnetic Heavy-Duty Tape Measure',
      imagePath: 'demo/ht-2002.jpg',
      listPrice: 15.5,
      standardCost: 7.5,
      tradePrice: 12.5,
      productGroupId: handToolsGroupId,
    },
    {
      id: uuid(),
      number: 'HT-2003',
      name: '10" High-Leverage Adjustable Wrench Pro',
      imagePath: 'demo/ht-2003.jpg',
      listPrice: 29.99,
      standardCost: 14.0,
      tradePrice: 24.0,
      productGroupId: handToolsGroupId,
    },
    {
      id: uuid(),
      number: 'AC-3001',
      name: '18V 5.0Ah Li-Ion High Output Battery Pack',
      imagePath: 'demo/ac-3001.jpg',
      listPrice: 129.0,
      standardCost: 65.0,
      tradePrice: 105.0,
      productGroupId: accessoriesGroupId,
    },
    {
      id: uuid(),
      number: 'AC-3002',
      name: 'Titanium Coated Drill Bit Set 21-Piece',
      imagePath: 'demo/ac-3002.jpg',
      listPrice: 35.0,
      standardCost: 16.0,
      tradePrice: 28.0,
      productGroupId: accessoriesGroupId,
    },
    {
      id: uuid(),
      number: 'AC-3003',
      name: 'Heavy Duty Modular Tool Bag 18"',
      imagePath: 'demo/ac-3003.jpg',
      listPrice: 45.0,
      standardCost: 20.0,
      tradePrice: 36.0,
      productGroupId: accessoriesGroupId,
    },
  ];

  const prods: MasterProduct[] = [];

  for (const p of baseProdConfigs) {
    await db
      .insert(products)
      .values({
        productId: p.id,
        productNumber: p.number,
        name: p.name,
        imagePath: p.imagePath || null,
        baseUom: 'EA',
        productType: 'inventory',
        structureType: 'standard',
        productGroupId: p.productGroupId,
        listPrice: p.listPrice.toFixed(2),
        standardCost: p.standardCost.toFixed(2),
        tradePrice: p.tradePrice.toFixed(2),
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    // Link default bin for each location
    for (const loc of locs) {
      await db
        .insert(productDefaultBins)
        .values({
          productDefaultBinId: uuid(),
          productId: p.id,
          locationId: loc.id,
          binId: loc.pickBinId,
          isPrimaryPerLocation: true,
        })
        .onConflictDoNothing();
    }

    // Add UOM conversions for bulk items
    if (p.number === 'AC-3001' || p.number === 'AC-3002') {
      await db
        .insert(productUoms)
        .values({
          productUomId: uuid(),
          productId: p.id,
          uomCode: 'BOX',
          ratio: '10.0000',
          isSalesDefault: false,
          isPurchaseDefault: true,
        })
        .onConflictDoNothing();
    }

    prods.push(p);
  }

  // Manufactured BOM / Kit Products
  const kitProdConfigs = [
    {
      id: uuid(),
      number: 'KIT-100',
      name: 'Pro Contractor 18V Combo Pack 5-Piece',
      imagePath: 'demo/kit-100.jpg',
      listPrice: 499.99,
      standardCost: 290.0,
      tradePrice: 429.99,
      productGroupId: kitsGroupId,
      isKit: true,
      components: [
        { prodNumber: 'TL-1001', qty: 1 },
        { prodNumber: 'TL-1002', qty: 1 },
        { prodNumber: 'AC-3001', qty: 2 },
        { prodNumber: 'AC-3002', qty: 1 },
        { prodNumber: 'AC-3003', qty: 1 },
      ],
    },
    {
      id: uuid(),
      number: 'KIT-200',
      name: 'Master Woodworking Station Bundle 4-Piece',
      imagePath: 'demo/kit-200.jpg',
      listPrice: 289.99,
      standardCost: 165.0,
      tradePrice: 249.99,
      productGroupId: kitsGroupId,
      isKit: true,
      components: [
        { prodNumber: 'TL-1002', qty: 1 },
        { prodNumber: 'TL-1003', qty: 1 },
        { prodNumber: 'HT-2002', qty: 1 },
        { prodNumber: 'AC-3003', qty: 1 },
      ],
    },
  ];

  const kitProds: MasterProduct[] = [];

  for (const kp of kitProdConfigs) {
    await db
      .insert(products)
      .values({
        productId: kp.id,
        productNumber: kp.number,
        name: kp.name,
        imagePath: kp.imagePath || null,
        baseUom: 'KIT',
        productType: 'inventory',
        structureType: 'kit',
        productGroupId: kp.productGroupId,
        listPrice: kp.listPrice.toFixed(2),
        standardCost: kp.standardCost.toFixed(2),
        tradePrice: kp.tradePrice.toFixed(2),
        salesTaxCategoryId: taxCatId,
        purchaseTaxCategoryId: taxCatId,
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    for (const loc of locs) {
      await db
        .insert(productDefaultBins)
        .values({
          productDefaultBinId: uuid(),
          productId: kp.id,
          locationId: loc.id,
          binId: loc.storageBinId,
          isPrimaryPerLocation: true,
        })
        .onConflictDoNothing();
    }

    // Insert BOM Bill of Materials
    for (let seq = 0; seq < kp.components.length; seq++) {
      const compItem = kp.components[seq];
      const child = prods.find((p) => p.number === compItem.prodNumber);
      if (child) {
        await db
          .insert(productComponents)
          .values({
            componentId: uuid(),
            parentProductId: kp.id,
            childProductId: child.id,
            parentQuantity: '1.0000',
            quantity: compItem.qty.toFixed(4),
            sequenceNumber: seq + 1,
            fractionalBehavior: 'allow_fractional',
          })
          .onConflictDoNothing();
      }
    }

    kitProds.push(kp);
  }

  // 6. CRM Actors, Supplier Groups & Suppliers
  const supDomesticGroupId = uuid();
  const supGlobalGroupId = uuid();
  const supRawMaterialsGroupId = uuid();

  await db
    .insert(supplierGroups)
    .values([
      {
        supplierGroupId: supDomesticGroupId,
        groupCode: 'SUP-DOMESTIC',
        name: 'Domestic Industrial Tool Vendors',
        defaultApAccountId: apAccountId,
        defaultExpenseAccountId: cogsAccountId,
        defaultCostCenterId: costCenterId,
        defaultActivityId: activityId,
        tradingTermsId: termId,
        earlyPaymentDiscount: '2.00',
        earlyPaymentDiscountDays: 10,
        creditLimit: '250000.00',
        isPurchasingBlocked: false,
        isPaymentBlocked: false,
      },
      {
        supplierGroupId: supGlobalGroupId,
        groupCode: 'SUP-GLOBAL',
        name: 'International Precision Manufacturers',
        defaultApAccountId: apAccountId,
        defaultExpenseAccountId: cogsAccountId,
        defaultCostCenterId: costCenterId,
        defaultActivityId: activityId,
        tradingTermsId: termId,
        earlyPaymentDiscount: '0.00',
        creditLimit: '500000.00',
        isPurchasingBlocked: false,
        isPaymentBlocked: false,
      },
      {
        supplierGroupId: supRawMaterialsGroupId,
        groupCode: 'SUP-RAW-MATERIALS',
        name: 'Raw Materials & Hardware Suppliers',
        defaultApAccountId: apAccountId,
        defaultExpenseAccountId: cogsAccountId,
        defaultCostCenterId: costCenterId,
        defaultActivityId: activityId,
        tradingTermsId: termId,
        creditLimit: '100000.00',
        isPurchasingBlocked: false,
        isPaymentBlocked: false,
      },
    ])
    .onConflictDoNothing();

  const supConfigs = [
    {
      number: 'SUP-001',
      name: 'Milwaukee Tool Corporation',
      address: '13135 W Lisbon Rd',
      city: 'Brookfield',
      state: 'WI',
      zip: '53005',
      contactFirst: 'David',
      contactLast: 'Miller',
      email: 'orders@milwaukeetool-demo.com',
      currency: baseCurrency,
      groupId: supDomesticGroupId,
    },
    {
      number: 'SUP-002',
      name: 'DeWalt Industrial Tool Co',
      address: '701 E Joppa Rd',
      city: 'Towson',
      state: 'MD',
      zip: '21286',
      contactFirst: 'Sarah',
      contactLast: 'Jenkins',
      email: 'sales@dewalt-demo.com',
      currency: baseCurrency,
      groupId: supDomesticGroupId,
    },
    {
      number: 'SUP-003',
      name: 'Makita USA Industrial',
      address: '14930 Northam St',
      city: 'La Mirada',
      state: 'CA',
      zip: '90638',
      contactFirst: 'Kenji',
      contactLast: 'Takahashi',
      email: 'commercial@makita-demo.com',
      currency: baseCurrency,
      groupId: supDomesticGroupId,
    },
    {
      number: 'SUP-004',
      name: 'Bosch Power Tools North America',
      address: '1800 W Central Rd',
      city: 'Mount Prospect',
      state: 'IL',
      zip: '60056',
      contactFirst: 'Marcus',
      contactLast: 'Weber',
      email: 'supply@boschtools-demo.com',
      currency: baseCurrency,
      groupId: supDomesticGroupId,
    },
    {
      number: 'SUP-005',
      name: 'Makita Global Precision Corp (Japan)',
      address: '3-11-8 Sumiyoshi-cho',
      city: 'Anjo',
      state: 'Aichi',
      zip: '446-8502',
      contactFirst: 'Hiroshi',
      contactLast: 'Tanaka',
      email: 'international@makita-japan-demo.com',
      currency: 'JPY',
      groupId: supGlobalGroupId,
    },
  ];

  const sups: MasterOrganizationSupplier[] = [];

  for (const s of supConfigs) {
    const organizationId = uuid();
    const vendorId = uuid();

    await db
      .insert(organizations)
      .values({
        organizationId,
        name: s.name,
        stateCode: ORGANIZATION_STATE.ACTIVE,
        isTaxRegistered: true,
        headquartersAddressLine1: s.address,
        headquartersCity: s.city,
        headquartersStateOrProvince: s.state,
        headquartersPostalCode: s.zip,
        headquartersCountry: s.currency === 'JPY' ? 'JP' : 'US',
        email: s.email,
        telephone: '+1-800-555-0199',
        industry: 'Tool & Equipment Manufacturing',
      })
      .onConflictDoNothing();

    await db
      .insert(suppliers)
      .values({
        vendorId,
        organizationId,
        supplierGroupId: s.groupId,
        vendorNumber: s.number,
        currencyCode: s.currency,
        tradingTermsId: termId,
        stateCode: SUPPLIER_STATE.ACTIVE,
        source: 'app',
        isPurchasingBlocked: false,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    const contactId = uuid();
    await db
      .insert(contacts)
      .values({
        contactId,
        stateCode: CONTACT_STATE.ACTIVE,
        firstName: s.contactFirst,
        lastName: s.contactLast,
        fullName: `${s.contactFirst} ${s.contactLast}`,
        jobTitle: 'Commercial Account Executive',
        email: s.email,
        phone: '+1-800-555-0199',
      })
      .onConflictDoNothing();

    await db
      .insert(organizationContactLinks)
      .values({
        linkId: uuid(),
        organizationId,
        contactId,
        linkType: 'employee',
        primaryFor: ['purchasing', 'billing'],
      })
      .onConflictDoNothing();

    // Link products to supplier
    for (const prod of prods) {
      await db
        .insert(productSuppliers)
        .values({
          productSupplierId: uuid(),
          productId: prod.id,
          vendorId,
          supplierPartNumber: `${s.number}-${prod.number}`,
          costPrice:
            s.currency === 'JPY'
              ? (prod.standardCost * 150).toFixed(2)
              : prod.standardCost.toFixed(2),
          isPreferred: true,
          stateCode: SUPPLIER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        })
        .onConflictDoNothing();
    }

    sups.push({
      organizationId,
      vendorId,
      number: s.number,
      name: s.name,
      currencyCode: s.currency,
      contactId,
    });
  }

  // Seed Supplier Compliance Expiries
  const nowTs = new Date();
  const dateOffsetStr = (days: number) =>
    new Date(nowTs.getTime() + days * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];

  if (sups.length >= 5) {
    await db
      .insert(supplierExpiries)
      .values([
        {
          expiryId: uuid(),
          vendorId: sups[0].vendorId,
          expiryType: 'other',
          expiryDate: dateOffsetStr(180),
          notes:
            'ISO-9001:2015 Quality Management System Certification (Milwaukee Tool Corp)',
          createdBy: 'compliance_officer',
        },
        {
          expiryId: uuid(),
          vendorId: sups[1].vendorId,
          expiryType: 'insurance',
          expiryDate: dateOffsetStr(45),
          notes:
            'Commercial General Liability Policy ($10M aggregate, DeWalt Industrial)',
          createdBy: 'compliance_officer',
        },
        {
          expiryId: uuid(),
          vendorId: sups[2].vendorId,
          expiryType: 'other',
          expiryDate: dateOffsetStr(365),
          notes:
            'UL/CSA Industrial Cordless Product Safety Compliance Certificate (Makita USA)',
          createdBy: 'compliance_officer',
        },
        {
          expiryId: uuid(),
          vendorId: sups[4].vendorId,
          expiryType: 'tax_certificate',
          expiryDate: dateOffsetStr(90),
          notes:
            'IRS Form W-8BEN-E Certificate of Foreign Status (Makita Japan)',
          createdBy: 'finance_ap',
        },
      ])
      .onConflictDoNothing();
  }

  // 7. Customer Groups & Discount Matrix
  const vipGroupId = uuid();
  const govGroupId = uuid();
  const retailGroupId = uuid();

  await db
    .insert(customerGroups)
    .values([
      {
        customerGroupId: vipGroupId,
        groupCode: 'COMMERCIAL-VIP',
        name: 'Commercial Contractors Tier 1 (15% Off)',
        stateCode: CUSTOMER_STATE.ACTIVE,
        tradingTermsId: termId,
        earlyPaymentDiscount: '2.0',
        earlyPaymentDiscountDays: 10,
        creditLimit: '150000.00',
        isOnCreditHold: false,
      },
      {
        customerGroupId: govGroupId,
        groupCode: 'GOV-INSTITUTIONAL',
        name: 'Government & Public Utilities (10% Off)',
        stateCode: CUSTOMER_STATE.ACTIVE,
        tradingTermsId: termId,
        creditLimit: '250000.00',
        isOnCreditHold: false,
      },
      {
        customerGroupId: retailGroupId,
        groupCode: 'RETAIL-STANDARD',
        name: 'Standard Retail Accounts',
        stateCode: CUSTOMER_STATE.ACTIVE,
        tradingTermsId: termId,
        creditLimit: '75000.00',
        isOnCreditHold: false,
      },
    ])
    .onConflictDoNothing();

  // Multi-dimensional Default & Max Discount Rules (Global cap + Group tiers)
  await db
    .insert(discountMatrix)
    .values([
      {
        discountMatrixId: uuid(),
        customerGroupId: null,
        customerId: null,
        productGroupId: null,
        discountPercentage: null,
        maxDiscountPercentage: '15.00',
      },
      {
        discountMatrixId: uuid(),
        customerGroupId: vipGroupId,
        productGroupId: powerToolsGroupId,
        discountPercentage: '15.00',
        maxDiscountPercentage: '25.00',
      },
      {
        discountMatrixId: uuid(),
        customerGroupId: vipGroupId,
        productGroupId: handToolsGroupId,
        discountPercentage: '10.00',
        maxDiscountPercentage: '20.00',
      },
      {
        discountMatrixId: uuid(),
        customerGroupId: govGroupId,
        productGroupId: powerToolsGroupId,
        discountPercentage: '10.00',
        maxDiscountPercentage: '18.00',
      },
    ])
    .onConflictDoNothing();

  // 8. CRM Actors & Customers
  const custConfigs = [
    {
      number: 'CUST-001',
      name: 'Home Hardware Partners LLC',
      address: '4500 N Western Ave',
      city: 'Chicago',
      state: 'IL',
      zip: '60625',
      contactFirst: 'Robert',
      contactLast: 'Sterling',
      email: 'purchasing@homehardware-demo.com',
      creditLimit: '75000.00',
      groupId: vipGroupId,
    },
    {
      number: 'CUST-002',
      name: 'BuildIt Retail Stores Inc',
      address: '1200 S Congress Ave',
      city: 'Austin',
      state: 'TX',
      zip: '78704',
      contactFirst: 'Amanda',
      contactLast: 'Clark',
      email: 'ap@buildit-demo.com',
      creditLimit: '120000.00',
      groupId: vipGroupId,
    },
    {
      number: 'CUST-003',
      name: 'Apex Commercial Construction',
      address: '3300 E Broadway Rd',
      city: 'Phoenix',
      state: 'AZ',
      zip: '85040',
      contactFirst: 'Carlos',
      contactLast: 'Mendoza',
      email: 'carlos@apexbuilt-demo.com',
      creditLimit: '50000.00',
      groupId: govGroupId,
    },
    {
      number: 'CUST-004',
      name: 'Texas Industrial Builders Group',
      address: '8800 Gulf Fwy',
      city: 'Houston',
      state: 'TX',
      zip: '77017',
      contactFirst: 'Jennifer',
      contactLast: 'Lee',
      email: 'procurement@txbuilders-demo.com',
      creditLimit: '90000.00',
      groupId: retailGroupId,
    },
    {
      number: 'CUST-005',
      name: 'Pacific Northwest Contractors',
      address: '2200 4th Ave S',
      city: 'Seattle',
      state: 'WA',
      zip: '98134',
      contactFirst: 'Brian',
      contactLast: 'Oster',
      email: 'orders@pnwcontractors-demo.com',
      creditLimit: '60000.00',
      groupId: retailGroupId,
    },
  ];

  const custs: MasterOrganizationCustomer[] = [];

  for (const c of custConfigs) {
    const organizationId = uuid();
    const customerId = uuid();

    await db
      .insert(organizations)
      .values({
        organizationId,
        name: c.name,
        stateCode: ORGANIZATION_STATE.ACTIVE,
        isTaxRegistered: true,
        headquartersAddressLine1: c.address,
        headquartersCity: c.city,
        headquartersStateOrProvince: c.state,
        headquartersPostalCode: c.zip,
        headquartersCountry: 'US',
        email: c.email,
        telephone: '+1-800-555-0244',
        industry: 'Commercial Construction & Retail',
      })
      .onConflictDoNothing();

    await db
      .insert(customers)
      .values({
        customerId,
        organizationId,
        customerNumber: c.number,
        customerGroupId: c.groupId,
        currencyCode: baseCurrency,
        tradingTermsId: termId,
        creditLimit: c.creditLimit,
        isOnCreditHold: false,
        stateCode: CUSTOMER_STATE.ACTIVE,
        source: 'app',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await db
      .insert(customerDeliveryAddresses)
      .values({
        id: uuid(),
        customerId,
        addressName: 'Primary Receiving Yard',
        recipientName: `${c.contactFirst} ${c.contactLast}`,
        addressLine1: c.address,
        city: c.city,
        stateOrProvince: c.state,
        postalCode: c.zip,
        country: 'US',
        isPrimary: true,
        source: 'app',
      })
      .onConflictDoNothing();

    const contactId = uuid();
    await db
      .insert(contacts)
      .values({
        contactId,
        stateCode: CONTACT_STATE.ACTIVE,
        firstName: c.contactFirst,
        lastName: c.contactLast,
        fullName: `${c.contactFirst} ${c.contactLast}`,
        jobTitle: 'Purchasing Director',
        email: c.email,
        phone: '+1-800-555-0244',
      })
      .onConflictDoNothing();

    await db
      .insert(organizationContactLinks)
      .values({
        linkId: uuid(),
        organizationId,
        contactId,
        linkType: 'employee',
        primaryFor: ['sales', 'billing', 'purchasing'],
      })
      .onConflictDoNothing();

    custs.push({
      organizationId,
      customerId,
      number: c.number,
      name: c.name,
      customerGroupId: c.groupId,
      currencyCode: baseCurrency,
      contactId,
    });

    // Make the first customer a Unified Actor (also a supplier)
    if (c.number === 'CUST-001') {
      const vendorId = uuid();
      await db
        .insert(suppliers)
        .values({
          vendorId,
          organizationId,
          vendorNumber: 'SUP-006', // Next in sequence
          currencyCode: baseCurrency,
          tradingTermsId: termId,
          stateCode: SUPPLIER_STATE.ACTIVE,
          source: 'app',
          isPurchasingBlocked: false,
          createdBy: 'system',
        })
        .onConflictDoNothing();

      sups.push({
        organizationId,
        vendorId,
        number: 'SUP-006',
        name: c.name,
        currencyCode: baseCurrency,
        contactId,
      });
    }
  }

  // 9. B2B Organization Relationships & Notes
  if (custs.length >= 2) {
    await db
      .insert(organizationOrganizationLinks)
      .values({
        linkId: uuid(),
        sourceOrganizationId: custs[0].organizationId,
        targetOrganizationId: custs[1].organizationId,
        linkType: 'partner',
      })
      .onConflictDoNothing();

    await db
      .insert(organizationNotes)
      .values({
        noteId: uuid(),
        organizationId: custs[0].organizationId,
        content:
          'Enterprise Account: VIP Discount tier applied with Net 30 terms. Preferred delivery yard at Dock 4.',
      })
      .onConflictDoNothing();
  }

  // 10. Major CRM Opportunities & Activities
  const [demoUser] = await db
    .select({ userId: users.userId, username: users.username })
    .from(users)
    .where(eq(users.username, 'demo'))
    .limit(1);
  const [adminUser] = await db
    .select({ userId: users.userId, username: users.username })
    .from(users)
    .where(eq(users.username, 'admin'))
    .limit(1);
  const demoUserId = demoUser?.userId || null;
  const adminUserId = adminUser?.userId || demoUserId;
  const assigneeUserId = demoUserId || adminUserId;

  const opp1 = uuid(); // Pacific Northwest Clean Energy Complex (Prospect)
  const opp2 = uuid(); // Austin Tech Campus Expansion - Phase 2 (Prospect)
  const opp3 = uuid(); // Chicago Transit Authority Station Modernization (Qualification)
  const opp4 = uuid(); // Midwest Automated Distribution Center (Qualification)
  const opp5 = uuid(); // Downtown Commercial Highrise Tower B (Proposal)
  const opp6 = uuid(); // Texas Gulf Coast Refinery Turnaround (Proposal)
  const opp7 = uuid(); // Metro Rail Expansion 2026 (Negotiation)
  const opp8 = uuid(); // Rocky Mountain Solar Farm Installation (Negotiation)
  const opp9 = uuid(); // Phoenix Sky Harbor Concourse Expansion (Won)
  const opp10 = uuid(); // Southwest Regional Logistics Park (Lost)

  const nowTimestamp = new Date();

  await db
    .insert(opportunities)
    .values([
      {
        opportunityId: opp1,
        name: 'Pacific Northwest Clean Energy Complex',
        status: 'Prospect',
        type: 'Commercial',
        estimatedValue: '385000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 150 * 24 * 60 * 60 * 1000,
        ),
        probability: 20,
        description:
          'Solar farm auxiliary building electrical gear and cordless tooling supply agreement.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp2,
        name: 'Austin Tech Campus Expansion - Phase 2',
        status: 'Prospect',
        type: 'Infrastructure',
        estimatedValue: '540000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 180 * 24 * 60 * 60 * 1000,
        ),
        probability: 25,
        description:
          'High-density commercial office buildout requiring industrial fastening systems and safety gear.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp3,
        name: 'Chicago Transit Authority Station Modernization',
        status: 'Qualification',
        type: 'Infrastructure',
        estimatedValue: '295000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 120 * 24 * 60 * 60 * 1000,
        ),
        probability: 40,
        description:
          'Transit platform renovation tooling and heavy-duty demolition hammer kits.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp4,
        name: 'Midwest Automated Distribution Center',
        status: 'Qualification',
        type: 'Commercial',
        estimatedValue: '620000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 90 * 24 * 60 * 60 * 1000,
        ),
        probability: 45,
        description:
          'Logistics center fit-out package: pneumatic nailers, cordless drills, and technician tool storage.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp5,
        name: 'Downtown Commercial Highrise Tower B',
        status: 'Proposal',
        type: 'Infrastructure',
        estimatedValue: '820000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 60 * 24 * 60 * 60 * 1000,
        ),
        probability: 60,
        description:
          'Structural reinforcement and specialized tooling equipment for 42-story commercial tower.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp6,
        name: 'Texas Gulf Coast Refinery Turnaround',
        status: 'Proposal',
        type: 'Supply Agreement',
        estimatedValue: '475000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 50 * 24 * 60 * 60 * 1000,
        ),
        probability: 65,
        description:
          'Annual scheduled maintenance turnaround supply package: non-sparking safety tools and impact drivers.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp7,
        name: 'Metro Rail Expansion 2026',
        status: 'Negotiation',
        type: 'Infrastructure',
        estimatedValue: '450000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 30 * 24 * 60 * 60 * 1000,
        ),
        probability: 85,
        description:
          'Multi-station power tool and safety gear supply contract for regional light rail expansion.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp8,
        name: 'Rocky Mountain Solar Farm Installation',
        status: 'Negotiation',
        type: 'Supply Agreement',
        estimatedValue: '310000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() + 25 * 24 * 60 * 60 * 1000,
        ),
        probability: 80,
        description:
          'Utility-scale tracker torque tooling and high-volume fastening packages.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp9,
        name: 'Phoenix Sky Harbor Terminal 4 Concourse Upgrade',
        status: 'Won',
        type: 'Commercial',
        estimatedValue: '560000.00',
        actualValue: '560000.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() - 30 * 24 * 60 * 60 * 1000,
        ),
        probability: 100,
        description:
          'Airport concourse expansion tooling contract won. Active phased delivery through Southwest distribution hub.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
      {
        opportunityId: opp10,
        name: 'Southwest Regional Logistics Park - Phase 1',
        status: 'Lost',
        type: 'Commercial',
        estimatedValue: '340000.00',
        actualValue: '0.00',
        currencyCode: baseCurrency,
        targetCloseDate: new Date(
          nowTimestamp.getTime() - 60 * 24 * 60 * 60 * 1000,
        ),
        probability: 0,
        description:
          'Industrial warehouse tool fleet procurement. Lost to regional competitor on financing terms.',
        stateCode: OPPORTUNITY_STATE.ACTIVE,
        ownerId: adminUserId,
      },
    ])
    .onConflictDoNothing();

  // Opportunity Organizations
  await db
    .insert(opportunityOrganizations)
    .values([
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp1,
        organizationId: custs[4].organizationId, // PNW Contractors
        roles: ['General Contractor', 'Primary Builder'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp2,
        organizationId: custs[1].organizationId, // BuildIt Retail
        roles: ['Primary Builder', 'Procurement Partner'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp3,
        organizationId: custs[0].organizationId, // Home Hardware
        roles: ['Supplier Consortium Partner'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp4,
        organizationId: custs[0].organizationId, // Home Hardware
        roles: ['General Contractor'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp5,
        organizationId: custs[3].organizationId, // Texas Builders Group
        roles: ['Structural Subcontractor'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp6,
        organizationId: custs[3].organizationId, // Texas Builders Group
        roles: ['Maintenance Contractor'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp7,
        organizationId: custs[2].organizationId, // Apex Construction
        roles: ['General Contractor', 'Primary Builder'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp7,
        organizationId: sups[0].organizationId, // Milwaukee Tool
        roles: ['Preferred Tool Supplier'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp8,
        organizationId: custs[2].organizationId, // Apex Construction
        roles: ['EPC Contractor'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp9,
        organizationId: custs[2].organizationId, // Apex Construction
        roles: ['Prime Contractor'],
      },
      {
        opportunityOrganizationId: uuid(),
        opportunityId: opp10,
        organizationId: custs[1].organizationId, // BuildIt Retail
        roles: ['Bidder'],
      },
    ])
    .onConflictDoNothing();

  // Opportunity Contacts
  await db
    .insert(opportunityContacts)
    .values([
      {
        opportunityContactId: uuid(),
        opportunityId: opp1,
        contactId: custs[4].contactId,
        roles: ['Decision Maker', 'Operations Director'],
      },
      {
        opportunityContactId: uuid(),
        opportunityId: opp2,
        contactId: custs[1].contactId,
        roles: ['Procurement Lead'],
      },
      {
        opportunityContactId: uuid(),
        opportunityId: opp3,
        contactId: custs[0].contactId,
        roles: ['Project Manager'],
      },
      {
        opportunityContactId: uuid(),
        opportunityId: opp5,
        contactId: custs[3].contactId,
        roles: ['Technical Director'],
      },
      {
        opportunityContactId: uuid(),
        opportunityId: opp7,
        contactId: custs[2].contactId,
        roles: ['Primary Stakeholder', 'Lead Estimator'],
      },
      {
        opportunityContactId: uuid(),
        opportunityId: opp9,
        contactId: custs[2].contactId,
        roles: ['Contract Signatory'],
      },
    ])
    .onConflictDoNothing();

  // Opportunity Notes
  await db
    .insert(opportunityNotes)
    .values([
      {
        noteId: uuid(),
        opportunityId: opp1,
        content:
          'Exploratory scope completed. Client requested product compatibility matrix for outdoor industrial installations and extended cold-weather battery testing.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp3,
        content:
          'Budget line item approved by municipal transit authority. Needs Buy American compliance documentation and UL certification records attached.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp5,
        content:
          'Formal proposal submitted with tiered volume discounting. Engineering department reviewing customized staging delivery requirements for Downtown Hub.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp7,
        content:
          'Phase 1 Tool Deliveries scheduled for West Coast Hub pickup. 20V Max saws, impact wrenches, and rapid charger packs allocated.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp8,
        content:
          'Agreed on 10% volume discount tier for cordless torque packages. Awaiting final master services agreement signature from VP of Operations.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp9,
        content:
          'Contract awarded and fully signed! First order batch fulfilled and dispatched with positive receiving confirmation from Phoenix staging yard.',
        createdById: assigneeUserId,
      },
      {
        noteId: uuid(),
        opportunityId: opp10,
        content:
          'Post-mortem review: Competitor undercut on third-party battery leasing options. Recommended packaging battery warranty in all future bids.',
        createdById: assigneeUserId,
      },
    ])
    .onConflictDoNothing();

  // CRM Activities (Tasks, Meetings, Calls, Emails, Notes)
  const act1 = uuid();
  const act2 = uuid();
  const act3 = uuid();
  const act4 = uuid();
  const act5 = uuid();
  const act6 = uuid();
  const act7 = uuid();
  const act8 = uuid();
  const act9 = uuid();
  const act10 = uuid();
  const act11 = uuid();
  const act12 = uuid();
  const act13 = uuid();
  const act14 = uuid();
  const act15 = uuid();
  const act16 = uuid();

  await db
    .insert(crmActivities)
    .values([
      // Open Tasks (populates Dashboard Tasks widget for demo/admin)
      {
        activityId: act1,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Finalize Metro Rail Phase 1 delivery schedule',
        description:
          'Coordinate with West Coast distribution warehouse for pickup window and confirm packaging serials.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.URGENT,
        organizationId: custs[2].organizationId,
        opportunityId: opp7,
        dueDate: new Date(nowTimestamp.getTime() + 1 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 2 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act2,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Review Downtown Highrise battery load test results',
        description:
          'Analyze structural contractor feedback on cordless concrete cut-off saws and pack runtimes.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.HIGH,
        organizationId: custs[3].organizationId,
        opportunityId: opp5,
        dueDate: new Date(nowTimestamp.getTime() + 3 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 3 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 3 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act3,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Send CTA Buy American compliance certificate',
        description:
          'Provide certified COO documents for commercial drill presses and demolition kits.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[0].organizationId,
        opportunityId: opp3,
        dueDate: new Date(nowTimestamp.getTime() + 5 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 4 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 4 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act4,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Prepare Q3 pricing amendment for Texas Builders',
        description:
          'Apply tiered 15% discount structure on bulk carbide blade replenishment shipments.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.HIGH,
        organizationId: custs[3].organizationId,
        opportunityId: opp6,
        dueDate: new Date(nowTimestamp.getTime() + 7 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 5 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 5 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act5,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Schedule on-site tool demonstration for Austin Tech Campus',
        description:
          'Arrange field specialist demo of brushless rotary hammers with Austin project team.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[1].organizationId,
        opportunityId: opp2,
        dueDate: new Date(nowTimestamp.getTime() + 10 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 6 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 6 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act6,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Follow up on signed MSA for Rocky Mountain Solar',
        description:
          'Contact legal counsel to verify execution of terms and liability insurance schedule.',
        status: CRM_ACTIVITY_STATUS.OPEN,
        priority: CRM_ACTIVITY_PRIORITY.URGENT,
        organizationId: custs[2].organizationId,
        opportunityId: opp8,
        dueDate: new Date(nowTimestamp.getTime() - 1 * 24 * 60 * 60 * 1000), // overdue task
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 7 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 1 * 24 * 60 * 60 * 1000),
      },
      // Completed Tasks
      {
        activityId: act7,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject: 'Conduct initial credit check for Apex Construction',
        description:
          'Reviewed D&B rating and approved $150,000 credit limit with Net 30 terms.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[2].organizationId,
        opportunityId: opp7,
        dueDate: new Date(nowTimestamp.getTime() - 15 * 24 * 60 * 60 * 1000),
        completedAt: new Date(
          nowTimestamp.getTime() - 14 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 20 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 14 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act8,
        type: CRM_ACTIVITY_TYPE.TASK,
        subject:
          'Deliver product catalog and wholesale rate sheet to PNW Contractors',
        description:
          'Transmitted complete 2026 commercial tooling catalog via digital portal.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.LOW,
        organizationId: custs[4].organizationId,
        opportunityId: opp1,
        dueDate: new Date(nowTimestamp.getTime() - 25 * 24 * 60 * 60 * 1000),
        completedAt: new Date(
          nowTimestamp.getTime() - 24 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 30 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 24 * 24 * 60 * 60 * 1000),
      },
      // Calls
      {
        activityId: act9,
        type: CRM_ACTIVITY_TYPE.CALL,
        subject: 'Pricing negotiation check-in with Carlos Mendoza',
        description:
          'Discussed high-volume rebate thresholds and warranty coverage periods for rail contract.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.HIGH,
        organizationId: custs[2].organizationId,
        opportunityId: opp7,
        completedAt: new Date(nowTimestamp.getTime() - 5 * 24 * 60 * 60 * 1000),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 5 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 5 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act10,
        type: CRM_ACTIVITY_TYPE.CALL,
        subject:
          'Technical discovery call with Amanda Clark regarding power pack specs',
        description:
          'Reviewed battery compatibility across pneumatic and brushless fastening tools.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[1].organizationId,
        opportunityId: opp2,
        completedAt: new Date(nowTimestamp.getTime() - 8 * 24 * 60 * 60 * 1000),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 8 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 8 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act11,
        type: CRM_ACTIVITY_TYPE.CALL,
        subject: 'Scheduled follow-up call with Brian Oster on warranty terms',
        description:
          'Quarterly review call to address replacement turnaround SLA for job site repairs.',
        status: CRM_ACTIVITY_STATUS.SCHEDULED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[4].organizationId,
        opportunityId: opp1,
        dueDate: new Date(nowTimestamp.getTime() + 4 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 2 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
      // Meetings
      {
        activityId: act12,
        type: CRM_ACTIVITY_TYPE.MEETING,
        subject:
          'Executive contract review meeting with General Contractor leadership',
        description:
          'Final walkthrough of terms and conditions with executive management team.',
        status: CRM_ACTIVITY_STATUS.SCHEDULED,
        priority: CRM_ACTIVITY_PRIORITY.HIGH,
        organizationId: custs[2].organizationId,
        opportunityId: opp7,
        dueDate: new Date(nowTimestamp.getTime() + 2 * 24 * 60 * 60 * 1000),
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 3 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 3 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act13,
        type: CRM_ACTIVITY_TYPE.MEETING,
        subject:
          'On-site safety inspection and heavy tool demo at Phoenix staging yard',
        description:
          'Demonstrated dust extraction vacuum attachments and anti-kickback grinders to safety crew.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[2].organizationId,
        opportunityId: opp9,
        completedAt: new Date(
          nowTimestamp.getTime() - 35 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 40 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 35 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act14,
        type: CRM_ACTIVITY_TYPE.MEETING,
        subject: 'RFP kickoff and scope alignment meeting with CTA engineers',
        description:
          'Reviewed equipment tolerances and vibration damping metrics for station refurbishment.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[0].organizationId,
        opportunityId: opp3,
        completedAt: new Date(
          nowTimestamp.getTime() - 18 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 20 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 18 * 24 * 60 * 60 * 1000),
      },
      // Emails
      {
        activityId: act15,
        type: CRM_ACTIVITY_TYPE.EMAIL,
        subject:
          'Transmitted formal RFP proposal documentation and tiered volume matrix',
        description:
          'Sent proposal PDF packet including delivery logistics and warranty riders.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.MEDIUM,
        organizationId: custs[3].organizationId,
        opportunityId: opp5,
        completedAt: new Date(
          nowTimestamp.getTime() - 10 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 10 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 10 * 24 * 60 * 60 * 1000),
      },
      {
        activityId: act16,
        type: CRM_ACTIVITY_TYPE.EMAIL,
        subject:
          'Formal contract award confirmation and delivery dispatch notification',
        description:
          'Confirmed signed contract execution and initiated first order fulfillment release.',
        status: CRM_ACTIVITY_STATUS.COMPLETED,
        priority: CRM_ACTIVITY_PRIORITY.HIGH,
        organizationId: custs[2].organizationId,
        opportunityId: opp9,
        completedAt: new Date(
          nowTimestamp.getTime() - 32 * 24 * 60 * 60 * 1000,
        ),
        completedByUserId: assigneeUserId,
        assignedToUserId: assigneeUserId,
        createdBy: 'demo',
        createdById: assigneeUserId,
        createdOn: new Date(nowTimestamp.getTime() - 32 * 24 * 60 * 60 * 1000),
        modifiedOn: new Date(nowTimestamp.getTime() - 32 * 24 * 60 * 60 * 1000),
      },
    ])
    .onConflictDoNothing();

  // CRM Activity Contacts
  await db
    .insert(crmActivityContacts)
    .values([
      {
        activityContactId: uuid(),
        activityId: act1,
        contactId: custs[2].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act2,
        contactId: custs[3].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act3,
        contactId: custs[0].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act9,
        contactId: custs[2].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act10,
        contactId: custs[1].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act11,
        contactId: custs[4].contactId,
      },
      {
        activityContactId: uuid(),
        activityId: act12,
        contactId: custs[2].contactId,
      },
    ])
    .onConflictDoNothing();

  // 11. Project Resources (Labor Profiles, Contractors & Equipment)
  const resourceConfigs = [
    {
      id: uuid(),
      number: 'RES-0001',
      name: 'Marcus Vance - Senior Project Manager / Architect',
      resourceType: RESOURCE_TYPE.PERSON,
      userId: adminUserId,
      vendorId: null,
      serviceProductId: null,
      baseUom: 'HOUR',
      directUnitCost: 95.0,
      unitPrice: 195.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0002',
      name: 'Sarah Jenkins - Lead Electrical Systems Engineer',
      resourceType: RESOURCE_TYPE.PERSON,
      userId: assigneeUserId,
      vendorId: null,
      serviceProductId: null,
      baseUom: 'HOUR',
      directUnitCost: 85.0,
      unitPrice: 165.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0003',
      name: 'David Miller - Field Installation & Commissioning Specialist',
      resourceType: RESOURCE_TYPE.PERSON,
      userId: null,
      vendorId: null,
      serviceProductId: null,
      baseUom: 'HOUR',
      directUnitCost: 65.0,
      unitPrice: 130.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0004',
      name: 'Apex Mechanical & Rigging Contractors',
      resourceType: RESOURCE_TYPE.CONTRACTOR,
      userId: null,
      vendorId: sups[1]?.vendorId || null,
      serviceProductId: null,
      baseUom: 'HOUR',
      directUnitCost: 110.0,
      unitPrice: 175.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0005',
      name: 'Precision Calibration & Thermal Imaging Subcontractor',
      resourceType: RESOURCE_TYPE.CONTRACTOR,
      userId: null,
      vendorId: sups[2]?.vendorId || null,
      serviceProductId: null,
      baseUom: 'DAY',
      directUnitCost: 900.0,
      unitPrice: 1500.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0006',
      name: '25-Ton Mobile All-Terrain Crane Rig',
      resourceType: RESOURCE_TYPE.EQUIPMENT,
      userId: null,
      vendorId: null,
      serviceProductId: null,
      baseUom: 'DAY',
      directUnitCost: 450.0,
      unitPrice: 850.0,
      isActive: true,
    },
    {
      id: uuid(),
      number: 'RES-0007',
      name: 'High-Capacity Pneumatic Fastening Rig & Compressor Station',
      resourceType: RESOURCE_TYPE.EQUIPMENT,
      userId: null,
      vendorId: null,
      serviceProductId: null,
      baseUom: 'DAY',
      directUnitCost: 180.0,
      unitPrice: 350.0,
      isActive: true,
    },
  ];

  const resources: MasterResource[] = [];

  for (const res of resourceConfigs) {
    await db
      .insert(projectResources)
      .values({
        resourceId: res.id,
        resourceNumber: res.number,
        name: res.name,
        resourceType: res.resourceType,
        userId: res.userId,
        vendorId: res.vendorId,
        serviceProductId: res.serviceProductId,
        baseUom: res.baseUom,
        directUnitCost: res.directUnitCost.toFixed(2),
        unitPrice: res.unitPrice.toFixed(2),
        isActive: res.isActive,
      })
      .onConflictDoNothing();

    resources.push({
      id: res.id,
      number: res.number,
      name: res.name,
      resourceType: res.resourceType,
      baseUom: res.baseUom,
      directUnitCost: res.directUnitCost,
      unitPrice: res.unitPrice,
    });
  }

  // 12. CSV Mapping Profiles for Bank Statements
  await db
    .insert(csvMappingProfiles)
    .values([
      {
        profileId: uuid(),
        name: 'Chase Commercial Checking CSV',
        dateColumn: 'Posting Date',
        amountColumn: 'Amount',
        descriptionColumn: 'Description',
        typeColumn: 'Type',
        payeeColumn: 'Payee',
        referenceColumn: 'Check Number',
        headerRows: 1,
      },
      {
        profileId: uuid(),
        name: 'Wells Fargo Business Statement CSV',
        dateColumn: 'Date',
        debitColumn: 'Debit',
        creditColumn: 'Credit',
        descriptionColumn: 'Memo',
        payeeColumn: 'Payee',
        headerRows: 1,
      },
      {
        profileId: uuid(),
        name: 'NAB / Commonwealth Bank Statement CSV',
        dateColumn: 'Date',
        amountColumn: 'Amount',
        descriptionColumn: 'Narrative',
        referenceColumn: 'Reference',
        headerRows: 1,
      },
    ])
    .onConflictDoNothing();

  // 13. Bank Reconciliation Rules Engine
  const bankFeeAccount = findAccount('6') || findAccount('5') || cogsAccountId;
  await db
    .insert(reconciliationRules)
    .values([
      {
        ruleId: uuid(),
        conditionType: 'contains',
        conditionValue: 'STRIPE PAYOUT',
        targetGlAccountId: bankAccountId,
        costCenterId,
        activityId,
        memo: 'Auto-reconcile daily Stripe merchant processor settlement deposits',
        priority: 10,
      },
      {
        ruleId: uuid(),
        conditionType: 'contains',
        conditionValue: 'MONTHLY SERVICE FEE',
        targetGlAccountId: bankFeeAccount,
        costCenterId,
        activityId,
        memo: 'Commercial account monthly ledger maintenance fee',
        priority: 20,
      },
      {
        ruleId: uuid(),
        conditionType: 'contains',
        conditionValue: 'ELECTRIC UTILITY',
        targetGlAccountId: cogsAccountId,
        costCenterId,
        activityId,
        memo: 'Direct debit warehouse electric utility power consumption',
        priority: 30,
      },
    ])
    .onConflictDoNothing();

  // 14. Developer API Keys & Webhook Subscriptions
  const keyHash1 = crypto
    .createHash('sha256')
    .update('hb_live_scanner_wh_wc_001')
    .digest('hex');
  const keyHash2 = crypto
    .createHash('sha256')
    .update('hb_live_erp_sync_api_key_002')
    .digest('hex');

  await db
    .insert(apiKeys)
    .values([
      {
        apiKeyId: uuid(),
        name: 'West Coast WMS Scanner Terminal Key',
        keyHash: keyHash1,
        prefix: 'hb_live_scan_',
        role: 'warehouse',
        isActive: true,
        createdBy: 'admin',
      },
      {
        apiKeyId: uuid(),
        name: 'Enterprise ERP & EDI Integration Key',
        keyHash: keyHash2,
        prefix: 'hb_live_sync_',
        role: 'admin',
        isActive: true,
        createdBy: 'admin',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(webhooks)
    .values([
      {
        webhookId: uuid(),
        targetUrl: 'https://api.3pl-partner-logistics.demo/webhooks/shipments',
        eventTypes: [
          'sales_order.shipped',
          'transfer_order.shipped',
          'inventory.adjusted',
        ],
        // eslint-disable-next-line no-restricted-syntax -- Demo seed secret key fixture
        secretKey: 'whsec_demo_secret_3pl_logistics_key_99',
        isActive: true,
      },
      {
        webhookId: uuid(),
        targetUrl: 'https://crm-sync.salesforce-demo.com/webhooks/crm-events',
        eventTypes: [
          'customer.created',
          'sales_invoice.posted',
          'payment.received',
        ],
        // eslint-disable-next-line no-restricted-syntax -- Demo seed secret key fixture
        secretKey: 'whsec_demo_secret_crm_sync_gateway_88',
        isActive: true,
      },
    ])
    .onConflictDoNothing();

  // 15. External Integrations
  await db
    .insert(integrations)
    .values([
      {
        integrationId: uuid(),
        provider: 'shopify',
        config: {
          storeDomain: 'herobm-tools-demo.myshopify.com',
          autoSyncOrders: true,
          defaultLocationId: locs[0].id,
        },
        isActive: true,
      },
      {
        integrationId: uuid(),
        provider: 'stripe',
        config: {
          accountId: 'acct_demo_herobm_merchant_001',
          capturePayments: true,
          statementDescriptor: 'HEROBM TOOLS',
        },
        isActive: true,
      },
      {
        integrationId: uuid(),
        provider: 'xero',
        config: {
          tenantId: 'xero-tenant-uuid-demo-777',
          syncInvoices: false,
          syncContacts: true,
        },
        isActive: false,
      },
    ])
    .onConflictDoNothing();

  // 16. Email Outbox Logs
  await db
    .insert(emailOutbox)
    .values([
      {
        id: uuid(),
        entityType: 'sales_invoice',
        entityId: uuid(),
        toAddress: 'accounts.payable@apexconstruction-demo.com',
        replyTo: 'billing@herobm.com',
        subject: 'Tax Invoice INV-5001 from HeroBM Corporation',
        htmlBody:
          '<p>Dear Customer, please find attached your Tax Invoice INV-5001 with Net 30 terms.</p>',
        attachments: [
          { filename: 'INV-5001.pdf', contentType: 'application/pdf' },
        ],
        status: 'sent',
        retries: 0,
        createdAt: new Date(nowTs.getTime() - 20 * 24 * 60 * 60 * 1000),
        processedAt: new Date(
          nowTs.getTime() - 20 * 24 * 60 * 60 * 1000 + 5000,
        ),
      },
      {
        id: uuid(),
        entityType: 'payment_entry',
        entityId: uuid(),
        toAddress: 'orders@milwaukeetool-demo.com',
        replyTo: 'remittance@herobm.com',
        subject: 'Remittance Advice PMT-1001 for Purchase Invoices',
        htmlBody:
          '<p>Remittance advice for direct deposit payment batch PMT-1001.</p>',
        attachments: [
          {
            filename: 'Remittance-PMT-1001.pdf',
            contentType: 'application/pdf',
          },
        ],
        status: 'pending',
        retries: 0,
        createdAt: new Date(nowTs.getTime() - 2 * 60 * 60 * 1000),
      },
      {
        id: uuid(),
        entityType: 'sales_order',
        entityId: uuid(),
        toAddress: 'procurement@invalid-domain-demo-test.org',
        replyTo: 'orders@herobm.com',
        subject: 'Dispatch Notification for SO-5005',
        htmlBody:
          '<p>Your order SO-5005 has been dispatched via Freight Express.</p>',
        status: 'failed',
        retries: 3,
        lastError: '550 5.1.1 Host lookup failed: Domain does not exist',
        nextRetryAt: new Date(nowTs.getTime() + 6 * 60 * 60 * 1000),
        createdAt: new Date(nowTs.getTime() - 24 * 60 * 60 * 1000),
      },
    ])
    .onConflictDoNothing();

  // Record Master Data Audit Event
  await db
    .insert(masterDataEvents)
    .values({
      eventId: uuid(),
      entityType: 'seed_master_data',
      entityId: locs[0].id,
      eventType: 'master_data.initialized',
      entityDisplayName: 'Comprehensive Demo Master Data Initialized',
      payload: {
        locationCount: locs.length,
        supplierCount: sups.length,
        customerCount: custs.length,
        productCount: prods.length + kitProds.length,
        resourceCount: resources.length,
        projectCount: 10,
        activityCount: 16,
      },
      actor: 'system',
    })
    .onConflictDoNothing();

  console.log('Comprehensive master data successfully seeded.');
  return {
    locs,
    sups,
    custs,
    prods,
    kitProds,
    resources,
    taxCategoryId: taxCatId,
    baseCurrency,
    bankAccountId,
    arAccountId,
    apAccountId,
    salesAccountId,
    cogsAccountId,
    inventoryAccountId,
    costCenterId,
    activityId,
    opps: {
      opp1,
      opp2,
      opp3,
      opp4,
      opp5,
      opp6,
      opp7,
      opp8,
      opp9,
      opp10,
    },
  };
}

export async function generateTransactions(db: SeedDB, data: MasterData) {
  console.log(
    'Generating end-to-end multi-domain enterprise transactions (BOMs, Work Orders, POs, Returns, Debits, SOs, Credits, Payments, Ledgers, GL Journals)...',
  );

  const now = new Date();
  const oneYearAgo = new Date(
    now.getFullYear() - 1,
    now.getMonth(),
    now.getDate(),
  );

  let poCounter = 1000;
  let rcvCounter = 1000;
  let apInvCounter = 1000;
  let poRetCounter = 1000;
  let debNoteCounter = 1000;

  let soCounter = 5000;
  let shpCounter = 5000;
  let arInvCounter = 5000;
  let soRetCounter = 5000;
  let crNoteCounter = 5000;

  let toCounter = 1000;
  let toShpCounter = 1000;
  let toRcvCounter = 1000;

  let woCounter = 1000;
  let pmtCounter = 1000;
  let jnlCounter = 1000;

  // Track stock levels to enforce positive inventory invariants
  const stockLevels: Record<string, number> = {};
  const getStockKey = (binId: string, productId: string) =>
    `${binId}_${productId}`;

  // General Ledger Sequential Numbering & Cryptographic Chaining
  let glSeqNumber = 1;
  let prevEntryHash = GENESIS_HASH;

  async function postJournalEntry(entry: {
    entryNumber: string;
    entryDate: Date;
    sourceType: string;
    sourceId?: string | null;
    memo: string;
    createdBy?: string;
    lines: Array<{
      glAccountId: string;
      debit: number;
      credit: number;
      costCenterId?: string | null;
      activityId?: string | null;
      partyType?: string | null;
      partyId?: string | null;
      memo?: string;
      isReconciled?: boolean;
    }>;
  }) {
    const journalEntryId = uuid();
    const dateStr = entry.entryDate.toISOString().split('T')[0];

    const lineValues = entry.lines.map((l) => ({
      glAccountId: l.glAccountId,
      debit: Number(l.debit || 0).toFixed(2),
      credit: Number(l.credit || 0).toFixed(2),
      costCenterId: l.costCenterId || null,
      activityId: l.activityId || null,
      partyType: l.partyType || null,
      partyId: l.partyId || null,
      memo: l.memo || entry.memo,
      isReconciled: l.isReconciled ?? true,
    }));

    const payloadHash = computeCanonicalPayloadHash({
      sequenceNumber: glSeqNumber,
      entryNumber: entry.entryNumber,
      entryDate: dateStr,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId || null,
      memo: entry.memo || null,
      lines: lineValues,
    });

    const entryHash = computeEntryHash(prevEntryHash, payloadHash);

    await db
      .insert(glJournalEntries)
      .values({
        journalEntryId,
        sequenceNumber: glSeqNumber,
        entryNumber: entry.entryNumber,
        entryDate: dateStr,
        memo: entry.memo,
        sourceType: entry.sourceType,
        sourceId: entry.sourceId || null,
        prevHash: prevEntryHash,
        entryHash,
        isReversed: false,
        createdBy: entry.createdBy || 'system',
      })
      .onConflictDoNothing();

    const createdLines: Array<{
      journalLineId: string;
      glAccountId: string;
      debit: string;
      credit: string;
    }> = [];

    for (const l of lineValues) {
      const journalLineId = uuid();
      await db
        .insert(glJournalLines)
        .values({
          journalLineId,
          journalEntryId,
          glAccountId: l.glAccountId,
          partyType: l.partyType,
          partyId: l.partyId,
          debit: l.debit,
          credit: l.credit,
          foreignDebit: l.debit,
          foreignCredit: l.credit,
          costCenterId: l.costCenterId,
          activityId: l.activityId,
          memo: l.memo,
          isReconciled: l.isReconciled,
        })
        .onConflictDoNothing();

      createdLines.push({
        journalLineId,
        glAccountId: l.glAccountId,
        debit: l.debit,
        credit: l.credit,
      });
    }

    prevEntryHash = entryHash;
    glSeqNumber++;

    return { journalEntryId, lines: createdLines };
  }

  // =========================================================================
  // 1. PURCHASE ORDERS & INBOUND RECEIPTS (25 POs)
  // Putaway Distribution:
  // - 15 COMPLETED putaway (in storage bins)
  // - 7 PENDING_PUTAWAY putaway (on receiving dock/staging bin)
  // - 3 QUARANTINED putaway (in QC inspection bin)
  // =========================================================================
  const createdPurchaseInvoices: {
    invoiceId: string;
    poId: string;
    vendorId: string;
    totalAmount: number;
    currencyCode: string;
    date: Date;
    lines: { lineId: string; amount: number; price: number; qty: number }[];
  }[] = [];

  const createdPurchaseOrders: {
    poId: string;
    poNumber: string;
    vendorId: string;
    locationId: string;
    lines: {
      lineId: string;
      prod: MasterProduct;
      qty: number;
      price: number;
    }[];
  }[] = [];

  for (let i = 0; i < 25; i++) {
    const poDate = randomDate(oneYearAgo, now);
    const supplier = randomItem(data.sups);
    // Cycle locations so all warehouses receive inventory
    const location = data.locs[i % data.locs.length];
    const poId = uuid();
    const poNumber = `PO-${poCounter++}`;

    const _isReceived = true;
    const poState: PurchaseOrderState = PURCHASE_ORDER_STATE.RECEIVED;

    // Putaway Status Distribution
    let putawayStatus: (typeof PUTAWAY_STATUS)[keyof typeof PUTAWAY_STATUS] =
      PUTAWAY_STATUS.COMPLETED;
    let targetBinId = location.storageBinId;
    let targetZoneId = location.mainZoneId;

    if (i >= 15 && i < 22) {
      putawayStatus = PUTAWAY_STATUS.PENDING_PUTAWAY;
      targetBinId = location.receivingBinId;
      targetZoneId = location.handlingZoneId;
    } else if (i >= 22) {
      putawayStatus = PUTAWAY_STATUS.QUARANTINED;
      targetBinId = location.systemQuarantineBinId;
      targetZoneId = location.handlingZoneId;
    }

    const isInvoiced =
      putawayStatus === PUTAWAY_STATUS.COMPLETED && i % 2 === 0;

    let poTotalAmount = 0;
    const lineInserts: {
      lineId: string;
      lineNumber: number;
      prod: MasterProduct;
      qty: number;
      price: number;
      lineAmount: number;
      taxAmount: number;
      lineTotal: number;
    }[] = [];

    // Ensure all base products get healthy inventory seeded across all warehouses
    const numLines = randomInt(2, 4);
    for (let j = 0; j < numLines; j++) {
      const prod = data.prods[(i * 2 + j) % data.prods.length];
      const qty = randomInt(80, 250);
      const price =
        supplier.currencyCode === 'JPY'
          ? prod.standardCost * 150
          : prod.standardCost;
      const lineAmount = qty * price;
      const taxAmount = Number((lineAmount * 0.1).toFixed(2));
      const lineTotal = lineAmount + taxAmount;

      poTotalAmount += lineTotal;
      lineInserts.push({
        lineId: uuid(),
        lineNumber: j + 1,
        prod,
        qty,
        price,
        lineAmount,
        taxAmount,
        lineTotal,
      });
    }

    const exchangeRate = supplier.currencyCode === 'JPY' ? '0.0068' : '1';
    const baseTotal = (poTotalAmount * Number(exchangeRate)).toFixed(2);

    await db
      .insert(purchaseOrders)
      .values({
        purchaseOrderId: poId,
        orderNumber: poNumber,
        vendorId: supplier.vendorId,
        deliveryLocationId: location.id,
        stateCode: poState,
        currencyCode: supplier.currencyCode,
        exchangeRate,
        baseTotalAmount: baseTotal,
        createdOn: poDate,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    for (const line of lineInserts) {
      await db
        .insert(purchaseOrderLineItems)
        .values({
          purchaseOrderLineId: line.lineId,
          purchaseOrderId: poId,
          lineNumber: line.lineNumber,
          lineType: 'Product',
          productId: line.prod.id,
          productDescription: line.prod.name,
          quantity: line.qty.toString(),
          pricePerUnit: line.price.toFixed(2),
          discountPercentage: '0',
          amount: line.lineAmount.toFixed(2),
          taxCategoryId: data.taxCategoryId,
          tax: line.taxAmount.toFixed(2),
          totalAmount: line.lineTotal.toFixed(2),
          unitOfMeasure: 'EA',
          quantityReceived: line.qty.toString(),
        })
        .onConflictDoNothing();
    }

    createdPurchaseOrders.push({
      poId,
      poNumber,
      vendorId: supplier.vendorId,
      locationId: location.id,
      lines: lineInserts,
    });

    // Inbound Goods Receipt & Stock Ledger
    const goodsReceivedId = uuid();
    const receiptNumber = `RCV-${rcvCounter++}`;

    await db
      .insert(goodsReceived)
      .values({
        goodsReceivedId,
        receiptNumber,
        vendorId: supplier.vendorId,
        locationId: location.id,
        packingSlipNumber: `PS-${poCounter}`,
        stateCode: GOODS_RECEIVED_STATE.RECEIVED,
        createdBy: 'system',
        createdOn: poDate,
      })
      .onConflictDoNothing();

    const entryId = uuid();
    await db
      .insert(inventoryEntries)
      .values({
        entryId,
        entryNumber: `STK-IN-${rcvCounter}`,
        entryDate: poDate,
        memo: `Receipt for ${poNumber} from ${supplier.name} (${putawayStatus})`,
        sourceType: 'PO_RECEIPT',
        sourceId: poId,
        isReversed: false,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    for (const line of lineInserts) {
      await db
        .insert(goodsReceivedLines)
        .values({
          goodsReceivedLineId: uuid(),
          goodsReceivedId,
          productId: line.prod.id,
          quantityReceived: line.qty.toString(),
          unitCost: line.price.toFixed(2),
          matchStatus: MATCH_STATUS.MATCHED,
          putawayStatus,
          purchaseOrderId: poId,
          purchaseOrderLineId: line.lineId,
        })
        .onConflictDoNothing();

      // Ledger Entry (+qty in target bin)
      await db
        .insert(inventoryLedger)
        .values({
          ledgerId: uuid(),
          entryId,
          productId: line.prod.id,
          binId: targetBinId,
          locationId: location.id,
          zoneId: targetZoneId,
          quantity: line.qty.toString(),
        })
        .onConflictDoNothing();

      const key = getStockKey(targetBinId, line.prod.id);
      stockLevels[key] = (stockLevels[key] || 0) + line.qty;

      await db
        .insert(binContents)
        .values({
          binContentId: uuid(),
          binId: targetBinId,
          productId: line.prod.id,
          actualQuantity: stockLevels[key].toString(),
          modifiedOn: poDate,
        })
        .onConflictDoUpdate({
          target: [binContents.binId, binContents.productId],
          set: {
            actualQuantity: stockLevels[key].toString(),
            modifiedOn: poDate,
          },
        });
    }

    // Record Procurement Audit Event
    await db
      .insert(procurementEvents)
      .values({
        eventId: uuid(),
        entityType: 'purchase_order',
        entityId: poId,
        eventType: 'purchase_order.received',
        entityDisplayName: `${poNumber} Received`,
        payload: {
          orderNumber: poNumber,
          totalAmount: poTotalAmount,
          putawayStatus,
        },
        actor: 'warehouse',
        createdOn: poDate,
      })
      .onConflictDoNothing();

    // AP Purchase Invoices
    if (isInvoiced) {
      const invId = uuid();
      const invNumber = `BILL-${apInvCounter++}`;
      const taxAmount = Number((poTotalAmount * 0.0909).toFixed(2));

      await db
        .insert(purchaseInvoices)
        .values({
          invoiceId: invId,
          invoiceNumber: invNumber,
          vendorId: supplier.vendorId,
          purchaseOrderId: poId,
          supplierInvoiceNumber: `INV-${supplier.number}-${poCounter}`,
          totalAmount: poTotalAmount.toFixed(2),
          outstandingAmount: poTotalAmount.toFixed(2),
          taxAmount: taxAmount.toFixed(2),
          baseTotalAmount: baseTotal,
          baseOutstandingAmount: baseTotal,
          currencyCode: supplier.currencyCode,
          exchangeRate,
          stateCode: PURCHASE_INVOICE_STATE.INVOICED,
          invoiceDate: poDate,
          dueDate: new Date(poDate.getTime() + 30 * 24 * 60 * 60 * 1000),
          createdBy: 'system',
          createdOn: poDate,
        })
        .onConflictDoNothing();

      const invLines = [];
      for (const line of lineInserts) {
        const invLineId = uuid();
        await db
          .insert(purchaseInvoiceLines)
          .values({
            invoiceLineId: invLineId,
            invoiceId: invId,
            purchaseOrderLineId: line.lineId,
            productId: line.prod.id,
            quantityInvoiced: line.qty.toString(),
            pricePerUnit: line.price.toFixed(2),
            amount: line.lineAmount.toFixed(2),
            matchStatus: MATCH_STATUS.MATCHED,
          })
          .onConflictDoNothing();
        invLines.push({
          lineId: invLineId,
          amount: line.lineAmount,
          price: line.price,
          qty: line.qty,
        });
      }

      createdPurchaseInvoices.push({
        invoiceId: invId,
        poId,
        vendorId: supplier.vendorId,
        totalAmount: poTotalAmount,
        currencyCode: supplier.currencyCode,
        date: poDate,
        lines: invLines,
      });
    }
  }

  // 1b. Active Open, Draft, and Partially Received Purchase Orders
  // Confirmed PO 1 (Ordered from Milwaukee Tool, expecting in 7 days at West Coast DC)
  const openPo1Id = uuid();
  const openPo1Number = `PO-${poCounter++}`;
  const openPo1Lines = [
    { prod: data.prods[0], qty: 100, price: data.prods[0].standardCost },
    { prod: data.prods[1], qty: 80, price: data.prods[1].standardCost },
  ];
  const openPo1Total = openPo1Lines.reduce(
    (s, l) => s + l.qty * l.price * 1.1,
    0,
  );

  await db
    .insert(purchaseOrders)
    .values({
      purchaseOrderId: openPo1Id,
      orderNumber: openPo1Number,
      name: 'Stock Replenishment: Cordless Drills & Saws',
      vendorId: data.sups[0].vendorId,
      deliveryLocationId: data.locs[0].id,
      stateCode: PURCHASE_ORDER_STATE.ORDERED,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: openPo1Total.toFixed(2),
      expectedDate: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      createdOn: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      createdBy: 'procurement_buyer',
    })
    .onConflictDoNothing();

  for (let idx = 0; idx < openPo1Lines.length; idx++) {
    const l = openPo1Lines[idx];
    const lAmount = l.qty * l.price;
    await db
      .insert(purchaseOrderLineItems)
      .values({
        purchaseOrderLineId: uuid(),
        purchaseOrderId: openPo1Id,
        lineNumber: idx + 1,
        lineType: 'Product',
        productId: l.prod.id,
        productDescription: l.prod.name,
        quantity: l.qty.toString(),
        pricePerUnit: l.price.toFixed(2),
        discountPercentage: '0',
        amount: lAmount.toFixed(2),
        taxCategoryId: data.taxCategoryId,
        tax: (lAmount * 0.1).toFixed(2),
        totalAmount: (lAmount * 1.1).toFixed(2),
        unitOfMeasure: 'EA',
        quantityReceived: '0',
      })
      .onConflictDoNothing();
  }

  // Confirmed PO 2 (Ordered from DeWalt, expecting in 12 days at Central DC)
  const openPo2Id = uuid();
  const openPo2Number = `PO-${poCounter++}`;
  const openPo2Lines = [
    { prod: data.prods[2], qty: 120, price: data.prods[2].standardCost },
    { prod: data.prods[4], qty: 200, price: data.prods[4].standardCost },
  ];
  const openPo2Total = openPo2Lines.reduce(
    (s, l) => s + l.qty * l.price * 1.1,
    0,
  );

  await db
    .insert(purchaseOrders)
    .values({
      purchaseOrderId: openPo2Id,
      orderNumber: openPo2Number,
      name: 'Bulk Accessories & Grinder Replenishment',
      vendorId: data.sups[1].vendorId,
      deliveryLocationId: data.locs[1].id,
      stateCode: PURCHASE_ORDER_STATE.ORDERED,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: openPo2Total.toFixed(2),
      expectedDate: new Date(now.getTime() + 12 * 24 * 60 * 60 * 1000),
      createdOn: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
      createdBy: 'procurement_buyer',
    })
    .onConflictDoNothing();

  for (let idx = 0; idx < openPo2Lines.length; idx++) {
    const l = openPo2Lines[idx];
    const lAmount = l.qty * l.price;
    await db
      .insert(purchaseOrderLineItems)
      .values({
        purchaseOrderLineId: uuid(),
        purchaseOrderId: openPo2Id,
        lineNumber: idx + 1,
        lineType: 'Product',
        productId: l.prod.id,
        productDescription: l.prod.name,
        quantity: l.qty.toString(),
        pricePerUnit: l.price.toFixed(2),
        discountPercentage: '0',
        amount: lAmount.toFixed(2),
        taxCategoryId: data.taxCategoryId,
        tax: (lAmount * 0.1).toFixed(2),
        totalAmount: (lAmount * 1.1).toFixed(2),
        unitOfMeasure: 'EA',
        quantityReceived: '0',
      })
      .onConflictDoNothing();
  }

  // Draft PO (Bosch Power Tools at East Coast DC)
  const draftPoId = uuid();
  const draftPoNumber = `PO-${poCounter++}`;
  const draftPoLines = [
    { prod: data.prods[3], qty: 60, price: data.prods[3].standardCost },
    { prod: data.prods[5], qty: 50, price: data.prods[5].standardCost },
  ];
  const draftPoTotal = draftPoLines.reduce(
    (s, l) => s + l.qty * l.price * 1.1,
    0,
  );

  await db
    .insert(purchaseOrders)
    .values({
      purchaseOrderId: draftPoId,
      orderNumber: draftPoNumber,
      name: 'Draft Q4 Pre-Season Tool Order',
      vendorId: data.sups[3].vendorId,
      deliveryLocationId: data.locs[2].id,
      stateCode: PURCHASE_ORDER_STATE.DRAFT,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: draftPoTotal.toFixed(2),
      createdOn: new Date(),
      createdBy: 'procurement_buyer',
    })
    .onConflictDoNothing();

  for (let idx = 0; idx < draftPoLines.length; idx++) {
    const l = draftPoLines[idx];
    const lAmount = l.qty * l.price;
    await db
      .insert(purchaseOrderLineItems)
      .values({
        purchaseOrderLineId: uuid(),
        purchaseOrderId: draftPoId,
        lineNumber: idx + 1,
        lineType: 'Product',
        productId: l.prod.id,
        productDescription: l.prod.name,
        quantity: l.qty.toString(),
        pricePerUnit: l.price.toFixed(2),
        discountPercentage: '0',
        amount: lAmount.toFixed(2),
        taxCategoryId: data.taxCategoryId,
        tax: (lAmount * 0.1).toFixed(2),
        totalAmount: (lAmount * 1.1).toFixed(2),
        unitOfMeasure: 'EA',
        quantityReceived: '0',
      })
      .onConflictDoNothing();
  }

  // Partially Received PO (Makita USA at West Coast DC)
  const partPoId = uuid();
  const partPoNumber = `PO-${poCounter++}`;
  const partPoLine1Id = uuid();
  const partPoLine2Id = uuid();
  const partPoTotal =
    (50 * data.prods[0].standardCost + 50 * data.prods[1].standardCost) * 1.1;

  await db
    .insert(purchaseOrders)
    .values({
      purchaseOrderId: partPoId,
      orderNumber: partPoNumber,
      name: 'High-Demand Battery & Impact Wrench Restock',
      vendorId: data.sups[2].vendorId,
      deliveryLocationId: data.locs[0].id,
      stateCode: PURCHASE_ORDER_STATE.PARTIALLY_RECEIVED,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: partPoTotal.toFixed(2),
      createdOn: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      createdBy: 'procurement_buyer',
    })
    .onConflictDoNothing();

  await db
    .insert(purchaseOrderLineItems)
    .values([
      {
        purchaseOrderLineId: partPoLine1Id,
        purchaseOrderId: partPoId,
        lineNumber: 1,
        lineType: 'Product',
        productId: data.prods[0].id,
        productDescription: data.prods[0].name,
        quantity: '50.00',
        pricePerUnit: data.prods[0].standardCost.toFixed(2),
        discountPercentage: '0',
        amount: (50 * data.prods[0].standardCost).toFixed(2),
        taxCategoryId: data.taxCategoryId,
        tax: (50 * data.prods[0].standardCost * 0.1).toFixed(2),
        totalAmount: (50 * data.prods[0].standardCost * 1.1).toFixed(2),
        unitOfMeasure: 'EA',
        quantityReceived: '50.00',
      },
      {
        purchaseOrderLineId: partPoLine2Id,
        purchaseOrderId: partPoId,
        lineNumber: 2,
        lineType: 'Product',
        productId: data.prods[1].id,
        productDescription: data.prods[1].name,
        quantity: '50.00',
        pricePerUnit: data.prods[1].standardCost.toFixed(2),
        discountPercentage: '0',
        amount: (50 * data.prods[1].standardCost).toFixed(2),
        taxCategoryId: data.taxCategoryId,
        tax: (50 * data.prods[1].standardCost * 0.1).toFixed(2),
        totalAmount: (50 * data.prods[1].standardCost * 1.1).toFixed(2),
        unitOfMeasure: 'EA',
        quantityReceived: '0.00',
      },
    ])
    .onConflictDoNothing();

  const partGrnId = uuid();
  const partGrnNumber = `RCV-${rcvCounter++}`;
  await db
    .insert(goodsReceived)
    .values({
      goodsReceivedId: partGrnId,
      receiptNumber: partGrnNumber,
      vendorId: data.sups[2].vendorId,
      locationId: data.locs[0].id,
      packingSlipNumber: `PS-PART-${partPoNumber}`,
      stateCode: GOODS_RECEIVED_STATE.RECEIVED,
      createdBy: 'warehouse_clerk',
      createdOn: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
    })
    .onConflictDoNothing();

  await db
    .insert(goodsReceivedLines)
    .values({
      goodsReceivedLineId: uuid(),
      goodsReceivedId: partGrnId,
      productId: data.prods[0].id,
      quantityReceived: '50.00',
      unitCost: data.prods[0].standardCost.toFixed(2),
      matchStatus: MATCH_STATUS.MATCHED,
      putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
      purchaseOrderLineId: partPoLine1Id,
      purchaseOrderId: partPoId,
    })
    .onConflictDoNothing();

  // =========================================================================
  // 2. SUPPLIER RETURNS & PURCHASE DEBIT NOTES (3 Returns)
  // =========================================================================
  for (let i = 0; i < Math.min(3, createdPurchaseOrders.length); i++) {
    const po = createdPurchaseOrders[i];
    if (po.lines.length === 0) continue;

    const retId = uuid();
    const retNumber = `PO-RET-${poRetCounter++}`;
    const targetLine = po.lines[0];
    const returnQty = 5;

    await db
      .insert(purchaseOrderReturns)
      .values({
        returnId: retId,
        returnNumber: retNumber,
        purchaseOrderId: po.poId,
        stateCode: PURCHASE_RETURN_STATE.SHIPPED,
        notes: 'Defective batch returned to manufacturer for credit memo.',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    const retLineId = uuid();
    await db
      .insert(purchaseOrderReturnLines)
      .values({
        returnLineId: retLineId,
        returnId: retId,
        purchaseOrderLineId: targetLine.lineId,
        quantityReturned: returnQty.toString(),
        reason: 'Factory Defect - Housing cracked on batch arrival',
        returnFee: '0.00',
      })
      .onConflictDoNothing();

    // Return Shipment
    const retShipmentId = uuid();
    await db
      .insert(purchaseOrderReturnShipments)
      .values({
        shipmentId: retShipmentId,
        shipmentNumber: `PO-SHP-${poRetCounter}`,
        returnId: retId,
        stateCode: PURCHASE_RETURN_SHIPMENT_STATE.DISPATCHED,
        trackingNumber: `RET-FEDEX-${randomInt(100000, 999999)}`,
        fulfillmentLocationId: po.locationId,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    const retShipmentLineId = uuid();
    await db
      .insert(purchaseOrderReturnShipmentLines)
      .values({
        shipmentLineId: retShipmentLineId,
        shipmentId: retShipmentId,
        returnLineId: retLineId,
        quantityShipped: returnQty.toString(),
      })
      .onConflictDoNothing();

    // Purchase Debit Note
    const debNoteId = uuid();
    const debAmount = returnQty * targetLine.price;
    await db
      .insert(purchaseDebitNotes)
      .values({
        debitNoteId: debNoteId,
        debitNoteNumber: `DN-${debNoteCounter++}`,
        supplierReferenceNumber: `CR-${po.poNumber}`,
        returnId: retId,
        purchaseOrderId: po.poId,
        vendorId: po.vendorId,
        totalAmount: debAmount.toFixed(2),
        outstandingAmount: debAmount.toFixed(2),
        baseTotalAmount: debAmount.toFixed(2),
        baseOutstandingAmount: debAmount.toFixed(2),
        currencyCode: data.baseCurrency,
        exchangeRate: '1',
        stateCode: PURCHASE_DEBIT_NOTE_STATE.POSTED,
        notes: `Debit note generated against Return ${retNumber}`,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    const debLineId = uuid();
    await db
      .insert(purchaseDebitNoteLines)
      .values({
        debitNoteLineId: debLineId,
        debitNoteId: debNoteId,
        purchaseOrderLineId: targetLine.lineId,
        quantityInvoiced: returnQty.toString(),
        pricePerUnit: targetLine.price.toFixed(2),
        amount: debAmount.toFixed(2),
      })
      .onConflictDoNothing();

    await db
      .insert(purchaseDebitNoteShipments)
      .values({
        debitNoteShipmentId: uuid(),
        debitNoteLineId: debLineId,
        shipmentLineId: retShipmentLineId,
        quantityCredited: returnQty.toString(),
      })
      .onConflictDoNothing();
  }

  // =========================================================================
  // 3. MANUFACTURING WORK ORDERS & BOM ASSEMBLY (6 Work Orders)
  // - 3 Completed
  // - 2 In-Progress (Pending picks show in Picking Queue)
  // - 1 Planned (Pending picks show in Picking Queue)
  // =========================================================================
  for (let i = 0; i < 6; i++) {
    const kit = data.kitProds[i % data.kitProds.length];
    const location = data.locs[i % data.locs.length];
    const woId = uuid();
    const woNumber = `WO-${woCounter++}`;
    const targetQty = randomInt(5, 15);

    let woState: WorkOrderState = WORK_ORDER_STATE.COMPLETED;
    let completedQty = targetQty;
    if (i === 3 || i === 4) {
      woState = WORK_ORDER_STATE.IN_PROGRESS;
      completedQty = Math.floor(targetQty / 2);
    } else if (i === 5) {
      woState = WORK_ORDER_STATE.PLANNED;
      completedQty = 0;
    }

    // Query parent components for this kit
    const compRows = await db
      .select()
      .from(productComponents)
      .where(eq(productComponents.parentProductId, kit.id));

    let componentsCost = 0;
    for (const comp of compRows) {
      const childProd = data.prods.find((p) => p.id === comp.childProductId);
      const childCost = childProd
        ? childProd.standardCost
        : kit.standardCost * 0.25;
      const expectedQty = Number(comp.quantity) * targetQty;
      componentsCost += expectedQty * childCost;
    }

    const assemblyCost = 15.0;
    const totalCost = componentsCost + assemblyCost * targetQty;

    await db
      .insert(workOrders)
      .values({
        workOrderId: woId,
        orderNumber: woNumber,
        productId: kit.id,
        targetQuantity: targetQty.toString(),
        completedQuantity: completedQty.toString(),
        locationId: location.id,
        wipBinId: location.wipBinId,
        outputBinId: location.storageBinId,
        stateCode: woState,
        putawayStatus:
          woState === WORK_ORDER_STATE.COMPLETED
            ? PUTAWAY_STATUS.COMPLETED
            : PUTAWAY_STATUS.PENDING_PUTAWAY,
        assemblyCostPerUnit: assemblyCost.toFixed(2),
        additionalCost: '0.00',
        totalCost: totalCost.toFixed(2),
        createdBy: 'mfg_supervisor',
      })
      .onConflictDoNothing();

    for (const comp of compRows) {
      const wocId = uuid();
      const expectedQty = Number(comp.quantity) * targetQty;
      const childProd = data.prods.find((p) => p.id === comp.childProductId);
      const childCost = childProd
        ? childProd.standardCost
        : kit.standardCost * 0.25;

      await db
        .insert(workOrderComponents)
        .values({
          workOrderComponentId: wocId,
          workOrderId: woId,
          productId: comp.childProductId,
          expectedQuantity: expectedQty.toString(),
          unitCost: childCost.toFixed(2),
        })
        .onConflictDoNothing();

      const isPendingPick =
        woState === WORK_ORDER_STATE.PLANNED ||
        woState === WORK_ORDER_STATE.IN_PROGRESS;

      await db
        .insert(workOrderPicks)
        .values({
          pickId: uuid(),
          workOrderId: woId,
          workOrderComponentId: wocId,
          binId: location.storageBinId,
          quantity: expectedQty.toString(),
          stateCode: isPendingPick
            ? WORK_ORDER_PICK_STATE.PENDING
            : WORK_ORDER_PICK_STATE.PICKED,
        })
        .onConflictDoNothing();

      if (woState === WORK_ORDER_STATE.COMPLETED) {
        const rawKey = getStockKey(location.storageBinId, comp.childProductId);
        stockLevels[rawKey] = Math.max(
          0,
          (stockLevels[rawKey] || 0) - expectedQty,
        );
      }
    }

    if (woState === WORK_ORDER_STATE.COMPLETED) {
      const kitKey = getStockKey(location.storageBinId, kit.id);
      stockLevels[kitKey] = (stockLevels[kitKey] || 0) + completedQty;

      await db
        .insert(binContents)
        .values({
          binContentId: uuid(),
          binId: location.storageBinId,
          productId: kit.id,
          actualQuantity: stockLevels[kitKey].toString(),
        })
        .onConflictDoUpdate({
          target: [binContents.binId, binContents.productId],
          set: { actualQuantity: stockLevels[kitKey].toString() },
        });
    }
  }

  // =========================================================================
  // 4. INTER-WAREHOUSE TRANSFER ORDERS (6 Transfer Orders)
  // - 2 Confirmed (Shows in Picking Queue!)
  // - 2 Picking with picked lines (Shows in Shipping Queue!)
  // - 2 Received with receipts (Shows in Putaway Queue!)
  // =========================================================================
  for (let i = 0; i < 6; i++) {
    const toId = uuid();
    const toOrderNumber = `TO-${toCounter++}`;
    const srcLoc = data.locs[i % data.locs.length];
    const destLoc = data.locs[(i + 1) % data.locs.length];
    const prod = data.prods[i % data.prods.length];
    const qty = 10;

    let toState: TransferOrderState = TRANSFER_ORDER_STATE.CONFIRMED;
    if (i >= 2 && i < 4) {
      toState = TRANSFER_ORDER_STATE.PICKING;
    } else if (i >= 4) {
      toState = TRANSFER_ORDER_STATE.RECEIVED;
    }

    await db
      .insert(transferOrders)
      .values({
        transferOrderId: toId,
        orderNumber: toOrderNumber,
        sourceLocationId: srcLoc.id,
        destinationLocationId: destLoc.id,
        stateCode: toState,
        notes: `Stock balancing transfer between ${srcLoc.code} and ${destLoc.code}`,
        shippingNotes: 'Standard priority road freight',
        isProjectReturn: false,
        createdBy: 'logistics_planner',
      })
      .onConflictDoNothing();

    const toLineId = uuid();
    await db
      .insert(transferOrderLines)
      .values({
        transferOrderLineId: toLineId,
        transferOrderId: toId,
        productId: prod.id,
        quantity: qty.toString(),
        quantityShipped:
          toState === TRANSFER_ORDER_STATE.RECEIVED ? qty.toString() : '0',
        quantityReceived:
          toState === TRANSFER_ORDER_STATE.RECEIVED ? qty.toString() : '0',
      })
      .onConflictDoNothing();

    // If picking or received, insert transfer pick
    if (
      toState === TRANSFER_ORDER_STATE.PICKING ||
      toState === TRANSFER_ORDER_STATE.RECEIVED
    ) {
      const pickId = uuid();
      await db
        .insert(transferOrderPicks)
        .values({
          pickId,
          transferOrderId: toId,
          transferOrderLineId: toLineId,
          productId: prod.id,
          binId: srcLoc.storageBinId,
          quantity: qty.toString(),
          stateCode: TRANSFER_ORDER_PICK_STATE.PICKED,
          createdBy: 'warehouse_picker',
        })
        .onConflictDoNothing();

      if (toState === TRANSFER_ORDER_STATE.RECEIVED) {
        const toShpId = uuid();
        await db
          .insert(transferOrderShipments)
          .values({
            shipmentId: toShpId,
            transferOrderId: toId,
            shipmentNumber: `TO-SHP-${toShpCounter++}`,
            trackingNumber: `TRK-TO-${randomInt(10000, 99999)}`,
            stateCode: SHIPMENT_STATE.RECEIVED,
            shippedBy: 'dispatch_lead',
          })
          .onConflictDoNothing();

        await db
          .insert(transferOrderShipmentLines)
          .values({
            shipmentLineId: uuid(),
            shipmentId: toShpId,
            transferOrderLineId: toLineId,
            pickId,
            productId: prod.id,
            quantity: qty.toString(),
          })
          .onConflictDoNothing();

        // Inbound Transfer Receipt (Shows in Putaway Queue!)
        const toRcvId = uuid();
        const toPutawayStatus =
          i === 5 ? PUTAWAY_STATUS.QUARANTINED : PUTAWAY_STATUS.PENDING_PUTAWAY;
        const targetBinId =
          toPutawayStatus === PUTAWAY_STATUS.QUARANTINED
            ? destLoc.systemQuarantineBinId
            : destLoc.receivingBinId;
        const targetZoneId = destLoc.handlingZoneId;

        await db
          .insert(transferOrderReceipts)
          .values({
            receiptId: toRcvId,
            transferOrderId: toId,
            receiptNumber: `TO-RCV-${toRcvCounter++}`,
            stateCode: TRANSFER_ORDER_STATE.RECEIVED,
            receivedBy: 'dock_receiver',
          })
          .onConflictDoNothing();

        await db
          .insert(transferOrderReceiptLines)
          .values({
            receiptLineId: uuid(),
            receiptId: toRcvId,
            transferOrderLineId: toLineId,
            productId: prod.id,
            binId: targetBinId,
            quantity: qty.toString(),
            putawayStatus: toPutawayStatus,
          })
          .onConflictDoNothing();

        // Inbound Transfer Stock Movement / Ledger
        const toEntryId = uuid();
        await db
          .insert(inventoryEntries)
          .values({
            entryId: toEntryId,
            entryNumber: `STK-TO-${toRcvCounter}`,
            entryDate: new Date(),
            memo: `Transfer receipt for TO-${toId.substring(0, 8)} (${toPutawayStatus})`,
            sourceType: 'TRANSFER_IN',
            sourceId: toRcvId,
            isReversed: false,
            createdBy: 'dock_receiver',
          })
          .onConflictDoNothing();

        await db
          .insert(inventoryLedger)
          .values({
            ledgerId: uuid(),
            entryId: toEntryId,
            productId: prod.id,
            binId: targetBinId,
            locationId: destLoc.id,
            zoneId: targetZoneId,
            quantity: qty.toString(),
          })
          .onConflictDoNothing();

        const toKey = getStockKey(targetBinId, prod.id);
        stockLevels[toKey] = (stockLevels[toKey] || 0) + qty;

        await db
          .insert(binContents)
          .values({
            binContentId: uuid(),
            binId: targetBinId,
            productId: prod.id,
            actualQuantity: stockLevels[toKey].toString(),
            modifiedOn: new Date(),
          })
          .onConflictDoUpdate({
            target: [binContents.binId, binContents.productId],
            set: {
              actualQuantity: stockLevels[toKey].toString(),
              modifiedOn: new Date(),
            },
          });
      }
    }
  }

  // =========================================================================
  // 5. SALES ORDERS & COMPREHENSIVE QUEUE GENERATION (70 SOs)
  // - 35 Historical Shipped & Invoiced Orders (Dispatched)
  // - 12 Picking READY Orders (All items in-stock, unpicked)
  // - 6 Picking PARTIAL Orders (1 in-stock item, 1 out-of-stock item)
  // - 4 Picking BLOCKED Orders (0 in-stock items)
  // - 9 Shipping READY Orders (All lines fully picked, 0 shipped)
  // - 4 Shipping PARTIAL Orders (1 line picked, 1 line unpicked, 0 shipped)
  // =========================================================================
  const createdSalesInvoices: {
    invoiceId: string;
    soId: string;
    customerId: string;
    customerName: string;
    totalAmount: number;
    currencyCode: string;
    date: Date;
    lines: {
      lineId: string;
      amount: number;
      price: number;
      qty: number;
      soLineId: string;
    }[];
  }[] = [];

  const createdSalesOrders: {
    soId: string;
    soNumber: string;
    customerId: string;
    locationId: string;
    lines: {
      lineId: string;
      prod: MasterProduct;
      qty: number;
      price: number;
    }[];
  }[] = [];

  const allAvailableProducts = [...data.prods, ...data.kitProds];

  // Helper to insert a sales order with controlled queue behavior
  async function createCustomSalesOrder(options: {
    scenario:
      | 'shipped'
      | 'picking_ready'
      | 'picking_partial'
      | 'picking_blocked'
      | 'shipping_ready'
      | 'shipping_partial'
      | 'quoted';
    location: MasterLocation;
    customer: MasterOrganizationCustomer;
    orderDate?: Date;
    opportunityId?: string;
    name?: string;
  }) {
    const { scenario, location, customer, orderDate, opportunityId, name } =
      options;
    const soId = uuid();
    const isQuoted = scenario === 'quoted';
    const soNumber = isQuoted ? `SQ-${soCounter++}` : `SO-${soCounter++}`;
    const soDate = orderDate || randomDate(oneYearAgo, now);

    let soState: SalesOrderState = SALES_ORDER_STATE.SHIPPED;
    if (isQuoted) {
      soState = SALES_ORDER_STATE.QUOTED;
    } else if (
      scenario === 'picking_ready' ||
      scenario === 'picking_partial' ||
      scenario === 'picking_blocked'
    ) {
      soState = SALES_ORDER_STATE.CONFIRMED;
    } else if (
      scenario === 'shipping_ready' ||
      scenario === 'shipping_partial'
    ) {
      soState = SALES_ORDER_STATE.PICKING;
    }

    // Configure line items based on scenario
    const linesToInsert: {
      prod: MasterProduct;
      qty: number;
      pickedQty: number;
      isPicked: boolean;
    }[] = [];

    if (scenario === 'shipped') {
      const prod = randomItem(allAvailableProducts);
      linesToInsert.push({ prod, qty: 5, pickedQty: 5, isPicked: true });
    } else if (scenario === 'picking_ready') {
      // 2 lines with stocked items
      linesToInsert.push({
        prod: data.prods[0],
        qty: 3,
        pickedQty: 0,
        isPicked: false,
      });
      linesToInsert.push({
        prod: data.prods[1],
        qty: 2,
        pickedQty: 0,
        isPicked: false,
      });
    } else if (scenario === 'picking_partial') {
      // 1 stocked item + 1 high quantity item exceeding available stock
      linesToInsert.push({
        prod: data.prods[0],
        qty: 2,
        pickedQty: 0,
        isPicked: false,
      });
      linesToInsert.push({
        prod: data.prods[2],
        qty: 9999,
        pickedQty: 0,
        isPicked: false,
      });
    } else if (scenario === 'picking_blocked') {
      // High quantities on all lines that cannot be satisfied
      linesToInsert.push({
        prod: data.prods[1],
        qty: 8888,
        pickedQty: 0,
        isPicked: false,
      });
      linesToInsert.push({
        prod: data.prods[2],
        qty: 9999,
        pickedQty: 0,
        isPicked: false,
      });
    } else if (scenario === 'shipping_ready') {
      // All lines fully picked, ready for dispatch
      linesToInsert.push({
        prod: data.prods[0],
        qty: 4,
        pickedQty: 4,
        isPicked: true,
      });
      linesToInsert.push({
        prod: data.prods[3],
        qty: 6,
        pickedQty: 6,
        isPicked: true,
      });
    } else if (scenario === 'shipping_partial') {
      // Line 1 picked, Line 2 not picked
      linesToInsert.push({
        prod: data.prods[0],
        qty: 5,
        pickedQty: 5,
        isPicked: true,
      });
      linesToInsert.push({
        prod: data.prods[4],
        qty: 5,
        pickedQty: 0,
        isPicked: false,
      });
    } else if (scenario === 'quoted') {
      linesToInsert.push({
        prod: data.prods[0],
        qty: 6,
        pickedQty: 0,
        isPicked: false,
      });
      linesToInsert.push({
        prod: data.prods[1],
        qty: 4,
        pickedQty: 0,
        isPicked: false,
      });
    }

    let soTotalAmount = 0;
    const soLineInserts: {
      lineId: string;
      lineNumber: number;
      prod: MasterProduct;
      qty: number;
      pickedQty: number;
      isPicked: boolean;
      price: number;
      unitCost: number;
      lineAmount: number;
      taxAmount: number;
      lineTotal: number;
    }[] = [];

    for (let j = 0; j < linesToInsert.length; j++) {
      const item = linesToInsert[j];
      const price = item.prod.listPrice;
      const unitCost = item.prod.standardCost;
      const lineAmount = item.qty * price;
      const taxAmount = Number((lineAmount * 0.1).toFixed(2));
      const lineTotal = lineAmount + taxAmount;

      soTotalAmount += lineTotal;
      soLineInserts.push({
        lineId: uuid(),
        lineNumber: j + 1,
        prod: item.prod,
        qty: item.qty,
        pickedQty: item.pickedQty,
        isPicked: item.isPicked,
        price,
        unitCost,
        lineAmount,
        taxAmount,
        lineTotal,
      });
    }

    await db
      .insert(salesOrders)
      .values({
        salesOrderId: soId,
        orderNumber: soNumber,
        name: name || null,
        opportunityId: opportunityId || null,
        customerId: customer.customerId,
        customerOrderNumber: isQuoted
          ? `RFQ-${customer.number}-${soCounter}`
          : `PO-${customer.number}-${soCounter}`,
        fulfillmentLocationId: location.id,
        stateCode: soState,
        currencyCode: data.baseCurrency,
        exchangeRate: '1',
        baseTotalAmount: soTotalAmount.toFixed(2),
        discrepanciesAcknowledged: false,
        source: 'app',
        createdOn: soDate,
        createdBy: 'sales_rep',
      })
      .onConflictDoNothing();

    for (const line of soLineInserts) {
      await db
        .insert(salesOrderLineItems)
        .values({
          salesOrderLineId: line.lineId,
          salesOrderId: soId,
          lineNumber: line.lineNumber,
          lineType: 'Product',
          productId: line.prod.id,
          productDescription: line.prod.name,
          quantity: line.qty.toString(),
          pricePerUnit: line.price.toFixed(2),
          unitCost: line.unitCost.toFixed(2),
          discountPercentage: '0',
          amount: line.lineAmount.toFixed(2),
          taxCategoryId: data.taxCategoryId,
          tax: line.taxAmount.toFixed(2),
          totalAmount: line.lineTotal.toFixed(2),
          unitOfMeasure: line.prod.isKit ? 'KIT' : 'EA',
          quantityPicked: line.pickedQty.toString(),
          fulfillmentLocationId: location.id,
          isPostConfirmation: false,
        })
        .onConflictDoNothing();

      // Insert picks if picked
      if (line.isPicked && line.pickedQty > 0) {
        await db
          .insert(salesOrderPicks)
          .values({
            pickId: uuid(),
            salesOrderId: soId,
            salesOrderLineId: line.lineId,
            productId: line.prod.id,
            binId: location.storageBinId,
            quantity: line.pickedQty.toString(),
            stateCode:
              scenario === 'shipped'
                ? SALES_ORDER_PICK_STATE.SHIPPED
                : SALES_ORDER_PICK_STATE.PICKED,
            createdOn: soDate,
            createdBy: 'warehouse_picker',
          })
          .onConflictDoNothing();
      }
    }

    createdSalesOrders.push({
      soId,
      soNumber,
      customerId: customer.customerId,
      locationId: location.id,
      lines: soLineInserts,
    });

    // Shipments & AR Invoices for historical shipped orders
    if (scenario === 'shipped') {
      const shipmentId = uuid();
      const shipmentNumber = `SH-${shpCounter++}`;

      await db
        .insert(salesOrderShipments)
        .values({
          shipmentId,
          shipmentNumber,
          salesOrderId: soId,
          stateCode: SHIPMENT_STATE.DISPATCHED,
          deliveryCompanyName: 'FedEx Freight Direct',
          trackingNumber: `FDX-${randomInt(10000000, 99999999)}`,
          fulfillmentLocationId: location.id,
          createdOn: soDate,
          createdBy: 'dispatch_lead',
        })
        .onConflictDoNothing();

      const entryId = uuid();
      await db
        .insert(inventoryEntries)
        .values({
          entryId,
          entryNumber: `STK-OUT-${shpCounter}`,
          entryDate: soDate,
          memo: `Shipment ${shipmentNumber} for order ${soNumber}`,
          sourceType: 'SO_SHIPMENT',
          sourceId: soId,
          isReversed: false,
          createdBy: 'system',
        })
        .onConflictDoNothing();

      for (const line of soLineInserts) {
        await db
          .insert(salesOrderShipmentLines)
          .values({
            shipmentLineId: uuid(),
            shipmentId,
            salesOrderLineId: line.lineId,
            quantityShipped: line.qty.toString(),
          })
          .onConflictDoNothing();

        // Double-entry ledger deduction (-qty)
        await db
          .insert(inventoryLedger)
          .values({
            ledgerId: uuid(),
            entryId,
            productId: line.prod.id,
            binId: location.storageBinId,
            locationId: location.id,
            zoneId: location.mainZoneId,
            quantity: (-line.qty).toString(),
          })
          .onConflictDoNothing();

        const key = getStockKey(location.storageBinId, line.prod.id);
        stockLevels[key] = Math.max(0, (stockLevels[key] || 0) - line.qty);

        await db
          .insert(binContents)
          .values({
            binContentId: uuid(),
            binId: location.storageBinId,
            productId: line.prod.id,
            actualQuantity: stockLevels[key].toString(),
            modifiedOn: soDate,
          })
          .onConflictDoUpdate({
            target: [binContents.binId, binContents.productId],
            set: {
              actualQuantity: stockLevels[key].toString(),
              modifiedOn: soDate,
            },
          });
      }

      // Record Sales Audit Event
      await db
        .insert(salesEvents)
        .values({
          eventId: uuid(),
          entityType: 'sales_order',
          entityId: soId,
          eventType: 'sales_order.shipped',
          entityDisplayName: `${soNumber} Shipped to ${customer.name}`,
          payload: { orderNumber: soNumber, totalAmount: soTotalAmount },
          actor: 'sales',
          createdOn: soDate,
        })
        .onConflictDoNothing();

      // AR Sales Invoices
      const invId = uuid();
      const invNumber = `INV-${arInvCounter++}`;
      const taxAmount = Number((soTotalAmount * 0.0909).toFixed(2));

      await db
        .insert(salesInvoices)
        .values({
          invoiceId: invId,
          invoiceNumber: invNumber,
          salesOrderId: soId,
          customerId: customer.customerId,
          customerNameDisplay: customer.name,
          totalAmount: soTotalAmount.toFixed(2),
          outstandingAmount: soTotalAmount.toFixed(2),
          taxAmount: taxAmount.toFixed(2),
          baseTotalAmount: soTotalAmount.toFixed(2),
          baseOutstandingAmount: soTotalAmount.toFixed(2),
          currencyCode: data.baseCurrency,
          exchangeRate: '1',
          stateCode: SALES_INVOICE_STATE.INVOICED,
          invoiceDate: soDate,
          dueDate: new Date(soDate.getTime() + 30 * 24 * 60 * 60 * 1000),
          createdBy: 'billing_clerk',
          createdOn: soDate,
        })
        .onConflictDoNothing();

      const invLines = [];
      for (const line of soLineInserts) {
        const invLineId = uuid();
        await db
          .insert(salesInvoiceLines)
          .values({
            invoiceLineId: invLineId,
            invoiceId: invId,
            salesOrderLineId: line.lineId,
            productId: line.prod.id,
            description: line.prod.name,
            quantityInvoiced: line.qty.toString(),
            pricePerUnit: line.price.toFixed(2),
            discountPercentage: '0',
            taxAmount: line.taxAmount.toFixed(2),
            taxCategoryId: data.taxCategoryId,
            amount: line.lineAmount.toFixed(2),
          })
          .onConflictDoNothing();
        invLines.push({
          lineId: invLineId,
          amount: line.lineAmount,
          price: line.price,
          qty: line.qty,
          soLineId: line.lineId,
        });
      }

      createdSalesInvoices.push({
        invoiceId: invId,
        soId,
        customerId: customer.customerId,
        customerName: customer.name,
        totalAmount: soTotalAmount,
        currencyCode: data.baseCurrency,
        date: soDate,
        lines: invLines,
      });

      // GL Journal Entry for Sales Invoice (Revenue Recognition & AR)
      const jeNumber = `JE-AR-${invNumber}`;
      await postJournalEntry({
        entryNumber: jeNumber,
        entryDate: soDate,
        sourceType: 'sales_invoice',
        sourceId: invId,
        memo: `Sales Invoice ${invNumber} for ${customer.name}`,
        createdBy: 'billing_clerk',
        lines: [
          {
            glAccountId: data.arAccountId,
            debit: soTotalAmount,
            credit: 0,
            partyType: 'customer',
            partyId: customer.customerId,
            memo: `Accounts Receivable for ${customer.name}`,
          },
          {
            glAccountId: data.salesAccountId,
            debit: 0,
            credit: soTotalAmount,
            costCenterId: data.costCenterId,
            activityId: data.activityId,
            memo: `Revenue from Sales Order ${soNumber}`,
          },
        ],
      });
    }
  }

  // 1. Generate 35 Historical Shipped & Invoiced Orders
  // Space out dates strictly chronologically to ensure invoice monotonicity and zero sequence gaps
  const startTime = oneYearAgo.getTime();
  const endTime = now.getTime() - 14 * 24 * 60 * 60 * 1000;
  const timeStep = (endTime - startTime) / 35;

  for (let i = 0; i < 35; i++) {
    const orderDate = new Date(startTime + i * timeStep + 1000 * 60 * i);
    const customer = data.custs[i % data.custs.length];
    let opportunityId: string | undefined;
    let name: string | undefined;

    if (i === 2) {
      opportunityId = data.opps.opp9;
      name = 'Phoenix Sky Harbor Concourse Phase 1 Delivery';
    } else if (i === 7) {
      opportunityId = data.opps.opp9;
      name = 'Sky Harbor Terminal 4 Heavy Tooling Package';
    } else if (i === 12) {
      opportunityId = data.opps.opp7;
      name = 'Metro Rail Track Fasteners Initial Batch';
    } else if (i === 3) {
      opportunityId = data.opps.opp5;
      name = 'Downtown Tower B Structural Core Tooling';
    } else if (i === 8) {
      opportunityId = data.opps.opp6;
      name = 'Refinery Turnaround Non-Sparking Safety Tools';
    } else if (i === 0) {
      opportunityId = data.opps.opp3;
      name = 'CTA Platform Renovation Demolition Hammers';
    } else if (i === 1) {
      opportunityId = data.opps.opp2;
      name = 'Austin Tech Campus Phase 2 Initial Fasteners';
    } else if (i === 4) {
      opportunityId = data.opps.opp1;
      name = 'Clean Energy Complex Electrical Gear';
    }

    await createCustomSalesOrder({
      scenario: 'shipped',
      location: data.locs[i % data.locs.length],
      customer,
      orderDate,
      opportunityId,
      name,
    });
  }

  // 2. Generate 12 Picking Ready Orders (4 per location)
  for (let i = 0; i < 12; i++) {
    const customer = data.custs[i % data.custs.length];
    let opportunityId: string | undefined;
    let name: string | undefined;
    if (i === 3) {
      opportunityId = data.opps.opp5;
      name = 'Tower B Level 15-30 Fitout Tooling';
    }
    await createCustomSalesOrder({
      scenario: 'picking_ready',
      location: data.locs[i % data.locs.length],
      customer,
      opportunityId,
      name,
    });
  }

  // 3. Generate 6 Picking Partial Orders (2 per location)
  for (let i = 0; i < 6; i++) {
    await createCustomSalesOrder({
      scenario: 'picking_partial',
      location: data.locs[i % data.locs.length],
      customer: data.custs[i % data.custs.length],
    });
  }

  // 4. Generate 4 Picking Blocked Orders
  for (let i = 0; i < 4; i++) {
    await createCustomSalesOrder({
      scenario: 'picking_blocked',
      location: data.locs[i % data.locs.length],
      customer: data.custs[i % data.custs.length],
    });
  }

  // 5. Generate 9 Shipping Ready Orders (3 per location)
  for (let i = 0; i < 9; i++) {
    const customer = data.custs[i % data.custs.length];
    let opportunityId: string | undefined;
    let name: string | undefined;
    if (i === 2) {
      opportunityId = data.opps.opp7;
      name = 'Metro Rail Phase 1 Tool Delivery';
    }
    await createCustomSalesOrder({
      scenario: 'shipping_ready',
      location: data.locs[i % data.locs.length],
      customer,
      opportunityId,
      name,
    });
  }

  // 6. Generate 4 Shipping Partial Orders
  for (let i = 0; i < 4; i++) {
    await createCustomSalesOrder({
      scenario: 'shipping_partial',
      location: data.locs[i % data.locs.length],
      customer: data.custs[i % data.custs.length],
    });
  }

  // 7. Generate 3 Live Sales Quotes linked to CRM Opportunities
  await createCustomSalesOrder({
    scenario: 'quoted',
    location: data.locs[0],
    customer: data.custs[2], // Apex Construction
    opportunityId: data.opps.opp7, // Metro Rail Expansion 2026
    name: 'Metro Rail Phase 2 Rapid Charger & Battery Quote',
  });
  await createCustomSalesOrder({
    scenario: 'quoted',
    location: data.locs[1],
    customer: data.custs[3], // Texas Builders
    opportunityId: data.opps.opp5, // Downtown Highrise Tower B
    name: 'Downtown Tower B Secondary Level Fitout Quote',
  });
  await createCustomSalesOrder({
    scenario: 'quoted',
    location: data.locs[2],
    customer: data.custs[0], // Home Hardware
    opportunityId: data.opps.opp3, // CTA Station Modernization
    name: 'CTA Station Modernization Buy American Drill Package',
  });

  // =========================================================================
  // 6. SALES RETURNS & SALES CREDIT NOTES (4 Returns)
  // - 2 PENDING_PUTAWAY putaway status (Shows in Putaway Queue!)
  // - 2 QUARANTINED putaway status (Shows in Putaway Queue!)
  // =========================================================================
  for (let i = 0; i < Math.min(4, createdSalesOrders.length); i++) {
    const so = createdSalesOrders[i];
    if (so.lines.length === 0) continue;

    const retId = uuid();
    const retNumber = `SO-RET-${soRetCounter++}`;
    const targetLine = so.lines[0];
    const returnQty = 2;
    const putawayStatus =
      i >= 2 ? PUTAWAY_STATUS.QUARANTINED : PUTAWAY_STATUS.PENDING_PUTAWAY;

    await db
      .insert(salesOrderReturns)
      .values({
        returnId: retId,
        returnNumber: retNumber,
        salesOrderId: so.soId,
        stateCode: RETURN_STATE.RECEIVED,
        locationId: so.locationId,
        notes: `Customer return (${putawayStatus}) for inspection and restock.`,
        createdBy: 'customer_service',
      })
      .onConflictDoNothing();

    await db
      .insert(salesOrderReturnLines)
      .values({
        returnLineId: uuid(),
        returnId: retId,
        salesOrderLineId: targetLine.lineId,
        quantityReturned: returnQty.toString(),
        quantityReceived: returnQty.toString(),
        reason: 'Over-ordered on project work package',
        resolution: 'refund',
        returnFee: '0.00',
        putawayStatus,
        productNumber: targetLine.prod.number,
        productName: targetLine.prod.name,
        pricePerUnit: targetLine.price.toFixed(2),
        discountPercentage: '0.00',
        taxCategoryId: data.taxCategoryId,
      })
      .onConflictDoNothing();

    // Inbound Return Stock Movement / Ledger
    const targetLoc =
      data.locs.find((l) => l.id === so.locationId) || data.locs[0];
    const targetBinId =
      putawayStatus === PUTAWAY_STATUS.QUARANTINED
        ? targetLoc.systemQuarantineBinId
        : targetLoc.customerReturnsBinId;
    const targetZoneId = targetLoc.handlingZoneId;

    const retEntryId = uuid();
    await db
      .insert(inventoryEntries)
      .values({
        entryId: retEntryId,
        entryNumber: `STK-RET-${soRetCounter}`,
        entryDate: new Date(),
        memo: `Customer return ${retNumber} (${putawayStatus})`,
        sourceType: 'SO_RETURN',
        sourceId: retId,
        isReversed: false,
        createdBy: 'customer_service',
      })
      .onConflictDoNothing();

    await db
      .insert(inventoryLedger)
      .values({
        ledgerId: uuid(),
        entryId: retEntryId,
        productId: targetLine.prod.id,
        binId: targetBinId,
        locationId: targetLoc.id,
        zoneId: targetZoneId,
        quantity: returnQty.toString(),
      })
      .onConflictDoNothing();

    const retKey = getStockKey(targetBinId, targetLine.prod.id);
    stockLevels[retKey] = (stockLevels[retKey] || 0) + returnQty;

    await db
      .insert(binContents)
      .values({
        binContentId: uuid(),
        binId: targetBinId,
        productId: targetLine.prod.id,
        actualQuantity: stockLevels[retKey].toString(),
        modifiedOn: new Date(),
      })
      .onConflictDoUpdate({
        target: [binContents.binId, binContents.productId],
        set: {
          actualQuantity: stockLevels[retKey].toString(),
          modifiedOn: new Date(),
        },
      });

    // Sales Credit Note
    const crNoteId = uuid();
    const crAmount = returnQty * targetLine.price;
    await db
      .insert(salesCreditNotes)
      .values({
        creditNoteId: crNoteId,
        creditNoteNumber: `CN-${crNoteCounter++}`,
        customerId: so.customerId,
        returnId: retId,
        salesOrderId: so.soId,
        totalAmount: crAmount.toFixed(2),
        outstandingAmount: crAmount.toFixed(2),
        baseTotalAmount: crAmount.toFixed(2),
        baseOutstandingAmount: crAmount.toFixed(2),
        currencyCode: data.baseCurrency,
        exchangeRate: '1',
        stateCode: SALES_CREDIT_NOTE_STATE.POSTED,
        notes: `Credit memo issued for return ${retNumber}`,
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await db
      .insert(salesCreditNoteLines)
      .values({
        creditNoteLineId: uuid(),
        creditNoteId: crNoteId,
        salesOrderLineId: targetLine.lineId,
        quantityCredited: returnQty.toString(),
        pricePerUnit: targetLine.price.toFixed(2),
        amount: crAmount.toFixed(2),
        productNumber: targetLine.prod.number,
        productName: targetLine.prod.name,
      })
      .onConflictDoNothing();
  }

  // =========================================================================
  // 7. BACKORDER ALLOCATIONS (5 Backorders)
  // =========================================================================
  for (let i = 0; i < Math.min(5, createdSalesOrders.length); i++) {
    const so = createdSalesOrders[i];
    if (so.lines.length === 0) continue;
    const line = so.lines[0];

    await db
      .insert(backorders)
      .values({
        backorderId: uuid(),
        salesOrderId: so.soId,
        salesOrderLineId: line.lineId,
        productId: line.prod.id,
        quantity: '5.00',
        stateCode: BACKORDER_STATE.AWAITING_RECEIPT,
      })
      .onConflictDoNothing();
  }

  // =========================================================================
  // 8. TREASURY, CASH FLOW & MULTI-ALLOCATION PAYMENTS (AR/AP)
  // =========================================================================
  const customerReceiptBankJournalLines: Array<{
    lineId: string;
    amount: number;
    dateStr: string;
    customerName: string;
  }> = [];

  const supplierPaymentBankJournalLines: Array<{
    lineId: string;
    amount: number;
    dateStr: string;
    supplierName: string;
  }> = [];

  // Customer Receipts against AR Invoices:
  // - Invoices 0-21: Paid in full (100%)
  // - Invoices 22-25: Partially paid (50% remaining in AR aging)
  // - Invoices 26-34: Unpaid (populates AR aging buckets: Current, 30d, 60d+ overdue)
  for (let i = 0; i < createdSalesInvoices.length; i++) {
    const inv = createdSalesInvoices[i];
    if (i >= 26) {
      // Leave unpaid to populate AR Aging buckets
      continue;
    }

    const isPartial = i >= 22 && i < 26;
    const pmtId = uuid();
    const pmtNumber = `RCPT-${pmtCounter++}`;
    const pmtAmount = isPartial ? inv.totalAmount * 0.5 : inv.totalAmount;
    const remainingOutstanding = isPartial ? inv.totalAmount - pmtAmount : 0;
    const dateStr = inv.date.toISOString().split('T')[0];

    await db
      .insert(paymentEntries)
      .values({
        paymentId: pmtId,
        paymentNumber: pmtNumber,
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        partyId: inv.customerId,
        paymentDate: inv.date,
        modeOfPayment: 'Direct Wire / ACH',
        totalAmount: pmtAmount.toFixed(2),
        unallocatedAmount: '0.00',
        glAccountBank: data.bankAccountId,
        referenceNumber: `ACH-CUST-${pmtCounter}`,
        stateCode: PAYMENT_STATE.SUBMITTED,
        baseTotalAmount: pmtAmount.toFixed(2),
        baseUnallocatedAmount: '0.00',
        currencyCode: inv.currencyCode,
        exchangeRate: '1',
        createdBy: 'finance_ar',
      })
      .onConflictDoNothing();

    await db
      .insert(paymentLines)
      .values({
        paymentLineId: uuid(),
        paymentId: pmtId,
        glAccountId: data.arAccountId,
        amount: pmtAmount.toFixed(2),
        memo: `AR Payment Allocation for ${inv.invoiceId}`,
      })
      .onConflictDoNothing();

    await db
      .insert(paymentAllocations)
      .values({
        allocationId: uuid(),
        paymentId: pmtId,
        referenceType: 'sales_invoice',
        referenceId: inv.invoiceId,
        allocatedAmount: pmtAmount.toFixed(2),
        discountAmount: '0.00',
      })
      .onConflictDoNothing();

    // Update sales invoice status and outstanding balance
    await db
      .update(salesInvoices)
      .set({
        stateCode: isPartial
          ? SALES_INVOICE_STATE.INVOICED
          : SALES_INVOICE_STATE.PAID,
        outstandingAmount: remainingOutstanding.toFixed(2),
        baseOutstandingAmount: remainingOutstanding.toFixed(2),
      })
      .where(eq(salesInvoices.invoiceId, inv.invoiceId));

    // Post GL Journal Entry for Customer Receipt (Debit Bank, Credit AR)
    const pmtJeNumber = `JE-PMT-${pmtNumber}`;
    const jeResult = await postJournalEntry({
      entryNumber: pmtJeNumber,
      entryDate: inv.date,
      sourceType: 'payment_entry',
      sourceId: pmtId,
      memo: `Customer Payment ${pmtNumber} from ${inv.customerName}`,
      createdBy: 'finance_ar',
      lines: [
        {
          glAccountId: data.bankAccountId,
          debit: pmtAmount,
          credit: 0,
          memo: `Cash receipt into operating bank account`,
        },
        {
          glAccountId: data.arAccountId,
          debit: 0,
          credit: pmtAmount,
          partyType: 'customer',
          partyId: inv.customerId,
          memo: `Clear AR for Invoice ${inv.invoiceId}`,
        },
      ],
    });

    const bankDebitLine = jeResult.lines.find(
      (l) => l.glAccountId === data.bankAccountId,
    );
    if (bankDebitLine) {
      customerReceiptBankJournalLines.push({
        lineId: bankDebitLine.journalLineId,
        amount: pmtAmount,
        dateStr,
        customerName: inv.customerName,
      });
    }
  }

  // Supplier Disbursements against AP Invoices (pay 8 bills in full, 2 bills partially)
  for (let i = 0; i < Math.min(10, createdPurchaseInvoices.length); i++) {
    const inv = createdPurchaseInvoices[i];
    const isPartial = i >= 8;
    const pmtId = uuid();
    const pmtNumber = `PMT-${pmtCounter++}`;
    const pmtAmount = isPartial ? inv.totalAmount * 0.5 : inv.totalAmount;
    const remainingOutstanding = isPartial ? inv.totalAmount - pmtAmount : 0;
    const dateStr = inv.date.toISOString().split('T')[0];
    const supplierName =
      data.sups.find((s) => s.vendorId === inv.vendorId)?.name || 'Supplier';

    await db
      .insert(paymentEntries)
      .values({
        paymentId: pmtId,
        paymentNumber: pmtNumber,
        paymentType: PAYMENT_TYPE.SUPPLIER_PAYMENT,
        partyId: inv.vendorId,
        paymentDate: inv.date,
        modeOfPayment: 'Electronic Bank Transfer',
        totalAmount: pmtAmount.toFixed(2),
        unallocatedAmount: '0.00',
        glAccountBank: data.bankAccountId,
        referenceNumber: `EFT-SUP-${pmtCounter}`,
        stateCode: PAYMENT_STATE.SUBMITTED,
        baseTotalAmount: pmtAmount.toFixed(2),
        baseUnallocatedAmount: '0.00',
        currencyCode: inv.currencyCode,
        exchangeRate: inv.currencyCode === 'JPY' ? '0.0068' : '1',
        createdBy: 'finance_ap',
      })
      .onConflictDoNothing();

    await db
      .insert(paymentLines)
      .values({
        paymentLineId: uuid(),
        paymentId: pmtId,
        glAccountId: data.apAccountId,
        amount: pmtAmount.toFixed(2),
        memo: `AP Supplier Payment for Invoice ${inv.invoiceId}`,
      })
      .onConflictDoNothing();

    await db
      .insert(paymentAllocations)
      .values({
        allocationId: uuid(),
        paymentId: pmtId,
        referenceType: 'purchase_invoice',
        referenceId: inv.invoiceId,
        allocatedAmount: pmtAmount.toFixed(2),
        discountAmount: '0.00',
      })
      .onConflictDoNothing();

    // Mark AP invoice
    await db
      .update(purchaseInvoices)
      .set({
        stateCode: isPartial
          ? PURCHASE_INVOICE_STATE.INVOICED
          : PURCHASE_INVOICE_STATE.PAID,
        outstandingAmount: remainingOutstanding.toFixed(2),
        baseOutstandingAmount: remainingOutstanding.toFixed(2),
      })
      .where(eq(purchaseInvoices.invoiceId, inv.invoiceId));

    // Post GL Journal Entry for Supplier Disbursement (Debit AP, Credit Bank)
    const pmtJeNumber = `JE-PMT-${pmtNumber}`;
    const jeResult = await postJournalEntry({
      entryNumber: pmtJeNumber,
      entryDate: inv.date,
      sourceType: 'payment_entry',
      sourceId: pmtId,
      memo: `Supplier Payment ${pmtNumber} to ${supplierName}`,
      createdBy: 'finance_ap',
      lines: [
        {
          glAccountId: data.apAccountId,
          debit: pmtAmount,
          credit: 0,
          partyType: 'supplier',
          partyId: inv.vendorId,
          memo: `Clear AP for Bill ${inv.invoiceId}`,
        },
        {
          glAccountId: data.bankAccountId,
          debit: 0,
          credit: pmtAmount,
          memo: `Electronic funds transfer disbursement from operating account`,
        },
      ],
    });

    const bankCreditLine = jeResult.lines.find(
      (l) => l.glAccountId === data.bankAccountId,
    );
    if (bankCreditLine) {
      supplierPaymentBankJournalLines.push({
        lineId: bankCreditLine.journalLineId,
        amount: pmtAmount,
        dateStr,
        supplierName,
      });
    }
  }

  // =========================================================================
  // 8b. OVER-THE-COUNTER (OTC) COUNTER SALES
  // =========================================================================
  const glSettingsRecord = (await db.select().from(glSettings).limit(1))[0];
  const otcCashAccountId =
    glSettingsRecord?.defaultOtcCashAccountId || data.bankAccountId;
  const otcCardAccountId =
    glSettingsRecord?.defaultOtcCardAccountId || data.bankAccountId;

  // OTC Sale 1: Walk-In Cash Customer ($299.00)
  const otc1SoId = uuid();
  const otc1SoNumber = `SO-OTC-${soCounter++}`;
  const otc1Date = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  const otc1Product = data.prods[0]; // Hammer drill $299.00
  const otc1Amount = 299.0;

  await db
    .insert(salesOrders)
    .values({
      salesOrderId: otc1SoId,
      orderNumber: otc1SoNumber,
      name: 'Over-the-Counter Walk-in Cash Sale',
      customerId: data.custs[0].customerId,
      fulfillmentLocationId: data.locs[0].id,
      stateCode: SALES_ORDER_STATE.SHIPPED,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: otc1Amount.toFixed(2),
      source: 'app',
      discrepanciesAcknowledged: false,
      createdBy: 'cashier',
      createdOn: otc1Date,
    })
    .onConflictDoNothing();

  const otc1LineId = uuid();
  await db
    .insert(salesOrderLineItems)
    .values({
      salesOrderLineId: otc1LineId,
      salesOrderId: otc1SoId,
      lineNumber: 1,
      lineType: 'Product',
      productId: otc1Product.id,
      productDescription: otc1Product.name,
      quantity: '1.00',
      pricePerUnit: otc1Amount.toFixed(2),
      discountPercentage: '0.00',
      amount: otc1Amount.toFixed(2),
      taxCategoryId: data.taxCategoryId,
      tax: '0.00',
      totalAmount: otc1Amount.toFixed(2),
      unitOfMeasure: 'EA',
      quantityPicked: '1.00',
      fulfillmentLocationId: data.locs[0].id,
    })
    .onConflictDoNothing();

  // Deduct stock for OTC sale
  const otc1StockKey = getStockKey(data.locs[0].storageBinId, otc1Product.id);
  stockLevels[otc1StockKey] = (stockLevels[otc1StockKey] || 10) - 1;
  await db
    .insert(binContents)
    .values({
      binContentId: uuid(),
      binId: data.locs[0].storageBinId,
      productId: otc1Product.id,
      actualQuantity: stockLevels[otc1StockKey].toString(),
      modifiedOn: otc1Date,
    })
    .onConflictDoUpdate({
      target: [binContents.binId, binContents.productId],
      set: {
        actualQuantity: stockLevels[otc1StockKey].toString(),
        modifiedOn: otc1Date,
      },
    });

  const otc1InvId = uuid();
  const otc1InvNumber = `INV-OTC-${arInvCounter++}`;
  await db
    .insert(salesInvoices)
    .values({
      invoiceId: otc1InvId,
      invoiceNumber: otc1InvNumber,
      salesOrderId: otc1SoId,
      customerId: data.custs[0].customerId,
      customerNameDisplay: 'Walk-in Cash Customer',
      totalAmount: otc1Amount.toFixed(2),
      outstandingAmount: '0.00',
      baseTotalAmount: otc1Amount.toFixed(2),
      baseOutstandingAmount: '0.00',
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      stateCode: SALES_INVOICE_STATE.PAID,
      invoiceDate: otc1Date,
      dueDate: otc1Date,
      createdBy: 'cashier',
    })
    .onConflictDoNothing();

  const otc1PmtId = uuid();
  const otc1PmtNumber = `RCPT-OTC-${pmtCounter++}`;
  await db
    .insert(paymentEntries)
    .values({
      paymentId: otc1PmtId,
      paymentNumber: otc1PmtNumber,
      paymentType: PAYMENT_TYPE.DIRECT_RECEIPT,
      paymentDate: otc1Date,
      modeOfPayment: 'Cash',
      totalAmount: otc1Amount.toFixed(2),
      unallocatedAmount: '0.00',
      glAccountBank: otcCashAccountId,
      stateCode: PAYMENT_STATE.SUBMITTED,
      baseTotalAmount: otc1Amount.toFixed(2),
      baseUnallocatedAmount: '0.00',
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      createdBy: 'cashier',
    })
    .onConflictDoNothing();

  await postJournalEntry({
    entryNumber: `JE-OTC-${otc1SoNumber}`,
    entryDate: otc1Date,
    sourceType: 'sales_invoice',
    sourceId: otc1InvId,
    memo: `Counter Sale OTC Cash Receipt ${otc1SoNumber}`,
    createdBy: 'cashier',
    lines: [
      {
        glAccountId: otcCashAccountId,
        debit: otc1Amount,
        credit: 0,
        memo: 'Cash drawer receipt for counter sale',
      },
      {
        glAccountId: data.salesAccountId,
        debit: 0,
        credit: otc1Amount,
        costCenterId: data.costCenterId,
        activityId: data.activityId,
        memo: 'Counter sales operating revenue',
      },
    ],
  });

  // OTC Sale 2: Walk-In Card Customer ($274.00)
  const otc2SoId = uuid();
  const otc2SoNumber = `SO-OTC-${soCounter++}`;
  const otc2Date = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);
  const otc2Product1 = data.prods[1]; // Circular saw $145.00
  const otc2Product2 = data.prods[6]; // Battery pack $129.00
  const otc2Amount = 274.0;

  await db
    .insert(salesOrders)
    .values({
      salesOrderId: otc2SoId,
      orderNumber: otc2SoNumber,
      name: 'Over-the-Counter Walk-in EFTPOS Sale',
      customerId: data.custs[1].customerId,
      fulfillmentLocationId: data.locs[0].id,
      stateCode: SALES_ORDER_STATE.SHIPPED,
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      baseTotalAmount: otc2Amount.toFixed(2),
      source: 'app',
      discrepanciesAcknowledged: false,
      createdBy: 'cashier',
      createdOn: otc2Date,
    })
    .onConflictDoNothing();

  const otc2Line1Id = uuid();
  const otc2Line2Id = uuid();
  await db
    .insert(salesOrderLineItems)
    .values([
      {
        salesOrderLineId: otc2Line1Id,
        salesOrderId: otc2SoId,
        lineNumber: 1,
        lineType: 'Product',
        productId: otc2Product1.id,
        productDescription: otc2Product1.name,
        quantity: '1.00',
        pricePerUnit: '145.00',
        discountPercentage: '0.00',
        amount: '145.00',
        taxCategoryId: data.taxCategoryId,
        tax: '0.00',
        totalAmount: '145.00',
        unitOfMeasure: 'EA',
        quantityPicked: '1.00',
        fulfillmentLocationId: data.locs[0].id,
      },
      {
        salesOrderLineId: otc2Line2Id,
        salesOrderId: otc2SoId,
        lineNumber: 2,
        lineType: 'Product',
        productId: otc2Product2.id,
        productDescription: otc2Product2.name,
        quantity: '1.00',
        pricePerUnit: '129.00',
        discountPercentage: '0.00',
        amount: '129.00',
        taxCategoryId: data.taxCategoryId,
        tax: '0.00',
        totalAmount: '129.00',
        unitOfMeasure: 'EA',
        quantityPicked: '1.00',
        fulfillmentLocationId: data.locs[0].id,
      },
    ])
    .onConflictDoNothing();

  const otc2InvId = uuid();
  const otc2InvNumber = `INV-OTC-${arInvCounter++}`;
  await db
    .insert(salesInvoices)
    .values({
      invoiceId: otc2InvId,
      invoiceNumber: otc2InvNumber,
      salesOrderId: otc2SoId,
      customerId: data.custs[1].customerId,
      customerNameDisplay: 'Walk-in Card Customer',
      totalAmount: otc2Amount.toFixed(2),
      outstandingAmount: '0.00',
      baseTotalAmount: otc2Amount.toFixed(2),
      baseOutstandingAmount: '0.00',
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      stateCode: SALES_INVOICE_STATE.PAID,
      invoiceDate: otc2Date,
      dueDate: otc2Date,
      createdBy: 'cashier',
    })
    .onConflictDoNothing();

  const otc2PmtId = uuid();
  const otc2PmtNumber = `RCPT-OTC-${pmtCounter++}`;
  await db
    .insert(paymentEntries)
    .values({
      paymentId: otc2PmtId,
      paymentNumber: otc2PmtNumber,
      paymentType: PAYMENT_TYPE.DIRECT_RECEIPT,
      paymentDate: otc2Date,
      modeOfPayment: 'Credit Card',
      totalAmount: otc2Amount.toFixed(2),
      unallocatedAmount: '0.00',
      glAccountBank: otcCardAccountId,
      stateCode: PAYMENT_STATE.SUBMITTED,
      baseTotalAmount: otc2Amount.toFixed(2),
      baseUnallocatedAmount: '0.00',
      currencyCode: data.baseCurrency,
      exchangeRate: '1',
      createdBy: 'cashier',
    })
    .onConflictDoNothing();

  await postJournalEntry({
    entryNumber: `JE-OTC-${otc2SoNumber}`,
    entryDate: otc2Date,
    sourceType: 'sales_invoice',
    sourceId: otc2InvId,
    memo: `Counter Sale OTC Card Receipt ${otc2SoNumber}`,
    createdBy: 'cashier',
    lines: [
      {
        glAccountId: otcCardAccountId,
        debit: otc2Amount,
        credit: 0,
        memo: 'Credit card terminal clearing account',
      },
      {
        glAccountId: data.salesAccountId,
        debit: 0,
        credit: otc2Amount,
        costCenterId: data.costCenterId,
        activityId: data.activityId,
        memo: 'Counter sales operating revenue',
      },
    ],
  });

  // =========================================================================
  // 8c. PHYSICAL INVENTORY STOCKTAKES & ADJUSTMENTS
  // =========================================================================
  // Stocktake 1: Completed Q3 Physical Count at West Coast Hub
  const stk1Id = uuid();
  const stk1Date = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const stk1Loc = data.locs[0];

  const stk1AdjustmentEntryId = uuid();
  await db
    .insert(inventoryEntries)
    .values({
      entryId: stk1AdjustmentEntryId,
      entryNumber: 'ADJ-STK-2026-001',
      entryDate: stk1Date,
      memo: 'Stocktake STK-2026-001 physical count shrinkage adjustment (-2 units)',
      sourceType: 'STOCKTAKE',
      sourceId: stk1Id,
      isReversed: false,
      createdBy: 'inventory_manager',
    })
    .onConflictDoNothing();

  await db
    .insert(stocktakes)
    .values({
      stocktakeId: stk1Id,
      stocktakeNumber: 'STK-2026-001',
      name: 'West Coast Hub Q3 Comprehensive Stocktake',
      locationId: stk1Loc.id,
      stateCode: STOCKTAKE_STATE.SUBMITTED,
      scopeType: 'full',
      isBlindCount: false,
      notes:
        'Completed annual physical count. Variance identified on cordless hammer drills and adjusted.',
      inventoryEntryId: stk1AdjustmentEntryId,
      createdBy: 'inventory_manager',
      openedBy: 'warehouse_supervisor',
      openedAt: new Date(stk1Date.getTime() - 2 * 24 * 60 * 60 * 1000),
      reviewedBy: 'finance_controller',
      reviewedAt: new Date(stk1Date.getTime() - 1 * 24 * 60 * 60 * 1000),
      submittedBy: 'inventory_manager',
      submittedOn: stk1Date,
    })
    .onConflictDoNothing();

  const stk1Lines = [
    { prod: data.prods[0], expected: 150, counted: 148 },
    { prod: data.prods[1], expected: 80, counted: 80 },
    { prod: data.prods[2], expected: 120, counted: 120 },
    { prod: data.prods[3], expected: 60, counted: 60 },
  ];

  for (const sl of stk1Lines) {
    const stkLineId = uuid();
    await db
      .insert(stocktakeLines)
      .values({
        stocktakeLineId: stkLineId,
        stocktakeId: stk1Id,
        productId: sl.prod.id,
        binId: stk1Loc.storageBinId,
        expectedQuantity: sl.expected.toString(),
        countedQuantity: sl.counted.toString(),
        isUnlisted: false,
        lastCountedAt: stk1Date,
        lastCountedBy: 'scanner_operator_1',
      })
      .onConflictDoNothing();

    await db
      .insert(stocktakeCounts)
      .values({
        stocktakeCountId: uuid(),
        stocktakeId: stk1Id,
        stocktakeLineId: stkLineId,
        productId: sl.prod.id,
        binId: stk1Loc.storageBinId,
        quantity: sl.counted.toString(),
        countMode: 'set',
        countedBy: 'scanner_operator_1',
        countedAt: stk1Date,
        notes:
          sl.expected !== sl.counted ? 'Verified via double-scan' : 'Match',
      })
      .onConflictDoNothing();
  }

  // Record inventory ledger adjustment (-2 on product 0)
  await db
    .insert(inventoryLedger)
    .values({
      ledgerId: uuid(),
      entryId: stk1AdjustmentEntryId,
      productId: data.prods[0].id,
      binId: stk1Loc.storageBinId,
      locationId: stk1Loc.id,
      zoneId: stk1Loc.mainZoneId,
      quantity: '-2.00',
    })
    .onConflictDoNothing();

  // Deduct stock from stockLevels & binContents
  const stk1Key = getStockKey(stk1Loc.storageBinId, data.prods[0].id);
  stockLevels[stk1Key] = (stockLevels[stk1Key] || 150) - 2;
  await db
    .insert(binContents)
    .values({
      binContentId: uuid(),
      binId: stk1Loc.storageBinId,
      productId: data.prods[0].id,
      actualQuantity: stockLevels[stk1Key].toString(),
      modifiedOn: stk1Date,
    })
    .onConflictDoUpdate({
      target: [binContents.binId, binContents.productId],
      set: {
        actualQuantity: stockLevels[stk1Key].toString(),
        modifiedOn: stk1Date,
      },
    });

  // GL Journal for Shrinkage Variance Adjustment
  const shrinkageAccountId =
    glSettingsRecord?.defaultShrinkageAccountId || data.cogsAccountId;
  const shrinkageAmount = 2 * data.prods[0].standardCost; // 2 * $145 = $290.00

  await postJournalEntry({
    entryNumber: 'JE-ADJ-STK-2026-001',
    entryDate: stk1Date,
    sourceType: 'adjustment',
    sourceId: stk1AdjustmentEntryId,
    memo: 'Physical Stocktake STK-2026-001 Shrinkage Variance',
    createdBy: 'inventory_manager',
    lines: [
      {
        glAccountId: shrinkageAccountId,
        debit: shrinkageAmount,
        credit: 0,
        costCenterId: data.costCenterId,
        activityId: data.activityId,
        memo: 'Inventory physical shrinkage loss',
      },
      {
        glAccountId: data.inventoryAccountId,
        debit: 0,
        credit: shrinkageAmount,
        memo: 'Direct inventory valuation reduction from stocktake',
      },
    ],
  });

  // Stocktake 2: In-Progress Active Pick Zone Cycle Count at Central Retail DC
  const stk2Id = uuid();
  const stk2Loc = data.locs[1];
  await db
    .insert(stocktakes)
    .values({
      stocktakeId: stk2Id,
      stocktakeNumber: 'STK-2026-002',
      name: 'Central Retail DC Active Pick Zone Cycle Count',
      locationId: stk2Loc.id,
      stateCode: STOCKTAKE_STATE.OPEN,
      scopeType: 'zone',
      zoneFilter: 'PICK',
      isBlindCount: true,
      notes: 'Bi-weekly cycle count in active pick bins for fast-moving tools.',
      createdBy: 'warehouse_lead',
      openedBy: 'warehouse_lead',
      openedAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
    })
    .onConflictDoNothing();

  for (let pIdx = 0; pIdx < 3; pIdx++) {
    const prod = data.prods[pIdx];
    const stkLineId = uuid();
    await db
      .insert(stocktakeLines)
      .values({
        stocktakeLineId: stkLineId,
        stocktakeId: stk2Id,
        productId: prod.id,
        binId: stk2Loc.pickBinId,
        expectedQuantity: '45.00',
        countedQuantity: '45.00',
        isUnlisted: false,
        lastCountedAt: new Date(now.getTime() - 4 * 60 * 60 * 1000),
        lastCountedBy: 'warehouse_clerk',
      })
      .onConflictDoNothing();

    await db
      .insert(stocktakeCounts)
      .values({
        stocktakeCountId: uuid(),
        stocktakeId: stk2Id,
        stocktakeLineId: stkLineId,
        productId: prod.id,
        binId: stk2Loc.pickBinId,
        quantity: '45.00',
        countMode: 'set',
        countedBy: 'warehouse_clerk',
        countedAt: new Date(now.getTime() - 4 * 60 * 60 * 1000),
      })
      .onConflictDoNothing();
  }

  // Stocktake 3: Draft Scheduled Bulk Pallet Audit at East Coast DC
  const stk3Id = uuid();
  const stk3Loc = data.locs[2];
  await db
    .insert(stocktakes)
    .values({
      stocktakeId: stk3Id,
      stocktakeNumber: 'STK-2026-003',
      name: 'East Coast Distribution Center Bulk Racking Audit',
      locationId: stk3Loc.id,
      stateCode: STOCKTAKE_STATE.DRAFT,
      scopeType: 'bin_pattern',
      binPattern: 'EC-DC-BLK-%',
      isBlindCount: false,
      notes: 'Scheduled end-of-month bulk pallet verification audit.',
      createdBy: 'logistics_manager',
    })
    .onConflictDoNothing();

  for (let pIdx = 0; pIdx < 4; pIdx++) {
    const prod = data.prods[pIdx];
    await db
      .insert(stocktakeLines)
      .values({
        stocktakeLineId: uuid(),
        stocktakeId: stk3Id,
        productId: prod.id,
        binId: stk3Loc.bulkBinId,
        expectedQuantity: '200.00',
        isUnlisted: false,
      })
      .onConflictDoNothing();
  }

  // =========================================================================
  // 8d. BANK STATEMENT LINES, MATCH GROUPS & BANK RECONCILIATIONS
  // =========================================================================
  // 1. Match Customer Receipts
  for (
    let idx = 0;
    idx < Math.min(8, customerReceiptBankJournalLines.length);
    idx++
  ) {
    const rcpt = customerReceiptBankJournalLines[idx];
    const matchGroupId = uuid();

    await db
      .insert(glMatchGroups)
      .values({
        matchGroupId,
        matchType: 'auto',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await db
      .insert(bankStatementLines)
      .values({
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: rcpt.dateStr,
        description: `ACH DEPOSIT - ${rcpt.customerName} TRADE SETTLEMENT`,
        amount: rcpt.amount.toFixed(2),
        reference: `ACH-DEP-${1000 + idx}`,
        type: 'CREDIT',
        payee: rcpt.customerName,
        isReconciled: true,
        matchedJournalLineId: rcpt.lineId,
        matchGroupId,
      })
      .onConflictDoNothing();
  }

  // 2. Match Supplier Disbursements
  for (
    let idx = 0;
    idx < Math.min(4, supplierPaymentBankJournalLines.length);
    idx++
  ) {
    const pmt = supplierPaymentBankJournalLines[idx];
    const matchGroupId = uuid();

    await db
      .insert(glMatchGroups)
      .values({
        matchGroupId,
        matchType: 'auto',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await db
      .insert(bankStatementLines)
      .values({
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: pmt.dateStr,
        description: `EFT OUT - ${pmt.supplierName} INVOICE SETTLEMENT`,
        amount: (-pmt.amount).toFixed(2),
        reference: `EFT-OUT-${1000 + idx}`,
        type: 'DEBIT',
        payee: pmt.supplierName,
        isReconciled: true,
        matchedJournalLineId: pmt.lineId,
        matchGroupId,
      })
      .onConflictDoNothing();
  }

  // 3. Rule-Matched Monthly Bank Fee
  const bankFeeExpenseAccountId =
    glSettingsRecord?.defaultExpenseAccountId || data.cogsAccountId;
  const bankFeeJeNumber = `JE-FEE-${jnlCounter++}`;
  const bankFeeJeResult = await postJournalEntry({
    entryNumber: bankFeeJeNumber,
    entryDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
    sourceType: 'adjustment',
    memo: 'Monthly Commercial Bank Account Service Fee',
    createdBy: 'system',
    lines: [
      {
        glAccountId: bankFeeExpenseAccountId,
        debit: 35.0,
        credit: 0,
        costCenterId: data.costCenterId,
        activityId: data.activityId,
        memo: 'Monthly ledger administration service charge',
      },
      {
        glAccountId: data.bankAccountId,
        debit: 0,
        credit: 35.0,
        memo: 'Direct bank fee debit from operating account',
      },
    ],
  });

  const feeCreditLine = bankFeeJeResult.lines.find(
    (l) => l.glAccountId === data.bankAccountId,
  );
  if (feeCreditLine) {
    const feeMatchGroupId = uuid();
    await db
      .insert(glMatchGroups)
      .values({
        matchGroupId: feeMatchGroupId,
        matchType: 'rule',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await db
      .insert(bankStatementLines)
      .values({
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0],
        description: 'MONTHLY SERVICE FEE - CHASE COMMERCIAL CHECKING',
        amount: '-35.00',
        reference: 'FEE-001',
        type: 'DEBIT',
        payee: 'Chase Commercial Banking',
        isReconciled: true,
        matchedJournalLineId: feeCreditLine.journalLineId,
        matchGroupId: feeMatchGroupId,
      })
      .onConflictDoNothing();
  }

  // 4. Unmatched Bank Statement Lines (Queue in Bank Reconciliation UI)
  await db
    .insert(bankStatementLines)
    .values([
      {
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0],
        description: 'ACH CREDIT - PACIFIC LOGISTICS UNMATCHED REMITTANCE',
        amount: '1250.00',
        reference: 'ACH-UNREF-001',
        type: 'CREDIT',
        payee: 'Pacific Logistics Group',
        isReconciled: false,
      },
      {
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0],
        description: 'POS DEBIT - FASTENAL BRANCH 44 MISC HARDWARE',
        amount: '-89.50',
        reference: 'POS-TX-9981',
        type: 'DEBIT',
        payee: 'Fastenal Industrial Hardware',
        isReconciled: false,
      },
      {
        lineId: uuid(),
        glAccountId: data.bankAccountId,
        date: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0],
        description: 'DIRECT CREDIT - VENDOR VOLUME REBATE Q3',
        amount: '450.00',
        reference: 'REBATE-Q3-01',
        type: 'CREDIT',
        payee: 'Apex Tool Group Global',
        isReconciled: false,
      },
    ])
    .onConflictDoNothing();

  // 5. Posted and Draft Bank Reconciliations
  await db
    .insert(glReconciliations)
    .values([
      {
        reconciliationId: uuid(),
        glAccountId: data.bankAccountId,
        statementDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0],
        statementBalance: '128450.00',
        status: RECONCILIATION_STATE.POSTED,
        createdBy: 'chief_accountant',
        createdOn: new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000),
        postedOn: new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000 + 3600000),
      },
      {
        reconciliationId: uuid(),
        glAccountId: data.bankAccountId,
        statementDate: now.toISOString().split('T')[0],
        statementBalance: '154320.00',
        status: RECONCILIATION_STATE.DRAFT,
        createdBy: 'chief_accountant',
        createdOn: now,
      },
    ])
    .onConflictDoNothing();

  // =========================================================================
  // 9. GENERAL LEDGER JOURNALS & DIMENSION POSTINGS
  // =========================================================================
  for (let i = 0; i < 5; i++) {
    const jnlNumber = `JE-2026-${jnlCounter++}`;
    const jnlDate = randomDate(oneYearAgo, now);
    const amount = randomInt(500, 2500);

    await postJournalEntry({
      entryNumber: jnlNumber,
      entryDate: jnlDate,
      sourceType: 'adjustment',
      memo: `Operating Overhead Allocation & Monthly Warehouse Utilities #${jnlCounter}`,
      createdBy: 'chief_accountant',
      lines: [
        {
          glAccountId: data.cogsAccountId,
          debit: amount,
          credit: 0,
          costCenterId: data.costCenterId,
          activityId: data.activityId,
          memo: 'Facility power & machinery maintenance debit',
        },
        {
          glAccountId: data.bankAccountId,
          debit: 0,
          credit: amount,
          costCenterId: data.costCenterId,
          activityId: data.activityId,
          memo: 'Operating account payment credit',
        },
      ],
    });
  }

  // Log Financial & Warehouse Audit Events
  await db
    .insert(financialEvents)
    .values({
      eventId: uuid(),
      entityType: 'payment_entry',
      entityId: data.bankAccountId,
      eventType: 'treasury.payments_processed',
      entityDisplayName: 'Demo Treasury & Cash Flow Processed',
      payload: {
        customerReceipts: 10,
        supplierPayments: 6,
        journalAdjustments: 5,
      },
      actor: 'finance_treasury',
    })
    .onConflictDoNothing();

  await db
    .insert(warehouseEvents)
    .values({
      eventId: uuid(),
      entityType: 'work_orders',
      entityId: data.locs[0].id,
      eventType: 'manufacturing.work_orders_completed',
      entityDisplayName: 'Demo Assembly Work Orders Completed',
      payload: { workOrdersCount: 6 },
      actor: 'mfg_supervisor',
    })
    .onConflictDoNothing();

  await db
    .insert(inventoryEvents)
    .values({
      eventId: uuid(),
      entityType: 'inventory_ledger',
      entityId: data.locs[0].id,
      eventType: 'inventory.stock_seeded',
      entityDisplayName: 'Demo Full Inventory Ledger Initialized',
      payload: { stockEntries: Object.keys(stockLevels).length },
      actor: 'system',
    })
    .onConflictDoNothing();

  // 10. OPERATIONAL SERVICE PROJECTS & WBS ACTUALS (7 Projects)
  console.log(
    'Generating Operational Service Projects, WBS hierarchies, budgets, and ledger actuals...',
  );
  const pmUser =
    (
      await db.select().from(users).where(eq(users.username, 'admin')).limit(1)
    )[0] ||
    (
      await db.select().from(users).where(eq(users.username, 'demo')).limit(1)
    )[0];
  const pmUserId = pmUser?.userId || null;

  // 1. Projects Headers
  const prj1 = uuid(); // PRJ-2026-0001 (In Progress, T&M, PNW Clean Energy Complex)
  const prj2 = uuid(); // PRJ-2026-0002 (In Progress, Fixed Price, Chicago Transit Authority)
  const prj3 = uuid(); // PRJ-2026-0003 (Planning, Milestone, Downtown Commercial Highrise Tower B)
  const prj4 = uuid(); // PRJ-2026-0004 (Completed, Cost Plus, Phoenix Sky Harbor Concourse)
  const prj5 = uuid(); // PRJ-2026-0005 (On Hold, T&M, Midwest Automated DC)
  const prj6 = uuid(); // PRJ-2026-0006 (Draft, Fixed Price, Texas Gulf Coast Refinery)
  const prj7 = uuid(); // PRJ-2026-0007 (Closed, Milestone, Metro Rail Expansion 2026)

  await db
    .insert(projects)
    .values([
      {
        projectId: prj1,
        projectNumber: 'PRJ-2026-0001',
        name: 'Pacific Northwest Clean Energy Complex - Electrical & Tooling Integration',
        description:
          'Turnkey auxiliary power building fitout, DC cable management, high-density switchgear installation, and industrial cordless tooling deployment.',
        customerId: data.custs[4].customerId,
        opportunityId: data.opps.opp1,
        stateCode: PROJECT_STATE.ACTIVE,
        stage: 'In Progress',
        billingType: PROJECT_BILLING_TYPE.TIME_AND_MATERIALS,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
        notes:
          'Priority customer account. Phase 1 civil works complete. Phase 2 electrical integration currently underway.',
        createdBy: 'system',
      },
      {
        projectId: prj2,
        projectNumber: 'PRJ-2026-0002',
        name: 'Chicago Transit Authority Station Modernization - Demolition & Tooling',
        description:
          'Specialized heavy demolition hammer kits and concrete fastening systems for rapid CTA rail platform modernization.',
        customerId: data.custs[0].customerId,
        opportunityId: data.opps.opp3,
        stateCode: PROJECT_STATE.ACTIVE,
        stage: 'In Progress',
        billingType: PROJECT_BILLING_TYPE.FIXED_PRICE,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        notes:
          'Night shift operations (01:00 - 05:00) during track power down window.',
        createdBy: 'system',
      },
      {
        projectId: prj3,
        projectNumber: 'PRJ-2026-0003',
        name: 'Downtown Commercial Highrise Tower B - Structural Anchorage',
        description:
          'High-tensile structural anchorage and specialized tooling package for 42-story commercial tower.',
        customerId: data.custs[2].customerId,
        opportunityId: data.opps.opp5,
        stateCode: PROJECT_STATE.ACTIVE,
        stage: 'Planning',
        billingType: PROJECT_BILLING_TYPE.MILESTONE,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000),
        notes:
          'Planning and engineering estimate phase. Awaiting city permit signoff before mobilization.',
        createdBy: 'system',
      },
      {
        projectId: prj4,
        projectNumber: 'PRJ-2026-0004',
        name: 'Phoenix Sky Harbor Concourse Expansion - Tooling & Power Fitout',
        description:
          'Turnkey commercial airline concourse terminal expansion and precision equipment installation.',
        customerId: data.custs[2].customerId,
        opportunityId: data.opps.opp9,
        stateCode: PROJECT_STATE.CLOSED,
        stage: 'Completed',
        billingType: PROJECT_BILLING_TYPE.COST_PLUS,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        notes:
          'Successfully completed on schedule with zero safety incidents. Final FAA inspection passed.',
        createdBy: 'system',
      },
      {
        projectId: prj5,
        projectNumber: 'PRJ-2026-0005',
        name: 'Midwest Automated Distribution Center - Conveyor Fastening',
        description:
          'High-speed automated logistics sorting mezzanine fit-out and robotic conveyor anchorage.',
        customerId: data.custs[0].customerId,
        opportunityId: data.opps.opp4,
        stateCode: PROJECT_STATE.ACTIVE,
        stage: 'On Hold',
        billingType: PROJECT_BILLING_TYPE.TIME_AND_MATERIALS,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
        notes:
          'Work temporarily paused pending revised seismic bracing specifications from structural engineer.',
        createdBy: 'system',
      },
      {
        projectId: prj6,
        projectNumber: 'PRJ-2026-0006',
        name: 'Texas Gulf Coast Refinery Turnaround - Tooling Maintenance Package',
        description:
          'Explosion-proof pneumatic tool fleet deployment and maintenance support for annual refinery turnaround.',
        customerId: data.custs[3].customerId,
        opportunityId: data.opps.opp6,
        stateCode: PROJECT_STATE.DRAFT,
        stage: 'Planning',
        billingType: PROJECT_BILLING_TYPE.FIXED_PRICE,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        notes: 'Draft proposal prepared for upcoming turnaround tender.',
        createdBy: 'system',
      },
      {
        projectId: prj7,
        projectNumber: 'PRJ-2026-0007',
        name: 'Metro Rail Expansion 2026 - Track Fastening Pilot',
        description:
          'High-speed rail switch track vibration dampening and heavy anchor testing pilot project.',
        customerId: data.custs[2].customerId,
        opportunityId: data.opps.opp7,
        stateCode: PROJECT_STATE.CLOSED,
        stage: 'Completed',
        billingType: PROJECT_BILLING_TYPE.MILESTONE,
        projectManagerId: pmUserId,
        currencyCode: data.baseCurrency,
        startDate: new Date(now.getTime() - 200 * 24 * 60 * 60 * 1000),
        targetEndDate: new Date(now.getTime() - 70 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        notes:
          'Project closed and archived. Final billing and retention released.',
        createdBy: 'system',
      },
    ])
    .onConflictDoNothing();

  // 2. Hierarchical WBS Project Tasks
  // PRJ 1 Tasks (Hierarchical parent/child WBS)
  const t1_0 = uuid(); // 1.0 Site Preparation (Parent)
  const t1_1 = uuid(); // 1.1 Survey (Subtask)
  const t1_2 = uuid(); // 1.2 Staging (Subtask)
  const t2_0 = uuid(); // 2.0 Electrical Installation (Parent)
  const t2_1 = uuid(); // 2.1 Conduit (Subtask)
  const t2_2 = uuid(); // 2.2 Switchgear (Subtask)
  const t2_3 = uuid(); // 2.3 Inverter Interconnection (Subtask)
  const t3_0 = uuid(); // 3.0 Testing & Commissioning (Parent)
  const t3_1 = uuid(); // 3.1 Load Testing (Milestone)
  const t3_2 = uuid(); // 3.2 Handover (Milestone)

  // PRJ 2 Tasks
  const t2_p1 = uuid();
  const t2_p2 = uuid();
  const t2_p3 = uuid();

  // PRJ 3 Tasks
  const t3_p1 = uuid();
  const t3_p2 = uuid();
  const t3_p3 = uuid();
  const t3_p4 = uuid();

  // PRJ 4 Tasks
  const t4_p1 = uuid();
  const t4_p2 = uuid();
  const t4_p3 = uuid();

  // PRJ 5 Tasks
  const t5_p1 = uuid();
  const t5_p2 = uuid();
  const t5_p3 = uuid();

  // PRJ 6 Tasks
  const t6_p1 = uuid();
  const t6_p2 = uuid();

  // PRJ 7 Tasks
  const t7_p1 = uuid();
  const t7_p2 = uuid();
  const t7_p3 = uuid();

  // Insert Parent Tasks First
  await db
    .insert(projectTasks)
    .values([
      // PRJ 1 Parent Tasks
      {
        projectTaskId: t1_0,
        projectId: prj1,
        taskCode: '1.0',
        name: 'Site Preparation & Safety Assessment',
        description:
          'Comprehensive civil geotechnical audit, environmental review, and safety protocols.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 42 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_0,
        projectId: prj1,
        taskCode: '2.0',
        name: 'Auxiliary Building Electrical Installation',
        description:
          'High-voltage conduit runs, distribution panels, and solar inverter integration.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.IN_PROGRESS,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 38 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_0,
        projectId: prj1,
        taskCode: '3.0',
        name: 'Testing, Commissioning & Handover',
        description:
          'Quality assurance, thermal imaging audits, grid synchronization, and final commissioning.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 2 Tasks
      {
        projectTaskId: t2_p1,
        projectId: prj2,
        taskCode: '1.0',
        name: 'Demolition Tooling Deployment',
        description:
          'Supply heavy rotary demolition hammers and dust suppression systems.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 26 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_p2,
        projectId: prj2,
        taskCode: '2.0',
        name: 'Platform Fastener Retrofit & Anchoring',
        description:
          'Precision concrete core drilling and chemical anchor bolt installation.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.IN_PROGRESS,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 24 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_p3,
        projectId: prj2,
        taskCode: '3.0',
        name: 'Structural Load Certification',
        description: 'Tensile proof testing and CTA engineering signoff.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 3 Tasks
      {
        projectTaskId: t3_p1,
        projectId: prj3,
        taskCode: '1.0',
        name: 'Structural Fastener Engineering Specification',
        description:
          'Detailed fastener schedule, wind-load calculations, and PE stamp.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_p2,
        projectId: prj3,
        taskCode: '2.0',
        name: 'Core Level 1-20 Heavy Anchor Deployment',
        description:
          'Heavy duty concrete anchor installation across lower 20 floors.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 110 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_p3,
        projectId: prj3,
        taskCode: '3.0',
        name: 'Core Level 21-42 High-Elevation Installation',
        description:
          'Upper tower perimeter glass facade and curtain wall anchoring.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 110 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 160 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_p4,
        projectId: prj3,
        taskCode: '4.0',
        name: 'Tensile Proof Load Testing & City Certification',
        description:
          'Third-party ultrasonic inspection and municipal building certification.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 160 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 4 Tasks
      {
        projectTaskId: t4_p1,
        projectId: prj4,
        taskCode: '1.0',
        name: 'Concourse Electrical Conduit Deployment',
        description:
          'Ceiling raceway and underfloor electrical feeder installation.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 70 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 68 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t4_p2,
        projectId: prj4,
        taskCode: '2.0',
        name: 'Passenger Gate Power & Data Fastening',
        description:
          'Gate boarding area power stanchions and terminal display mounting.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 70 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 68 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t4_p3,
        projectId: prj4,
        taskCode: '3.0',
        name: 'FAA Compliance Inspection & Final Handover',
        description:
          'Airport authority signoff, punch list completion, and warranty handover.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 5 Tasks
      {
        projectTaskId: t5_p1,
        projectId: prj5,
        taskCode: '1.0',
        name: 'Mezzanine Steelwork Inspection',
        description:
          'Structural alignment and anchor bolt specification review.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t5_p2,
        projectId: prj5,
        taskCode: '2.0',
        name: 'Primary Conveyor Track Anchoring',
        description: 'Robotic track installation and precision floor leveling.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.IN_PROGRESS,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t5_p3,
        projectId: prj5,
        taskCode: '3.0',
        name: 'Safety Guardrail & Emergency Stop Rigging',
        description: 'Perimeter fencing and e-stop sensor wiring.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 6 Tasks
      {
        projectTaskId: t6_p1,
        projectId: prj6,
        taskCode: '1.0',
        name: 'Hazardous Environment Tooling Calibration',
        description: 'Class 1 Div 1 pneumatic equipment safety checks.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t6_p2,
        projectId: prj6,
        taskCode: '2.0',
        name: 'On-site Field Maintenance Depot Setup',
        description: 'Temporary maintenance container and compressor hookups.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 7 Tasks
      {
        projectTaskId: t7_p1,
        projectId: prj7,
        taskCode: '1.0',
        name: 'Pilot Section Track Preparation',
        description: 'Sub-ballast grading and test switch placement.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 200 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 150 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 200 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 148 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t7_p2,
        projectId: prj7,
        taskCode: '2.0',
        name: 'Vibration Dampening Fastener Installation',
        description:
          'Resilient rail tie plate fastening and torque verification.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 150 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 148 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 85 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t7_p3,
        projectId: prj7,
        taskCode: '3.0',
        name: 'Dynamic Rail Stress Testing',
        description: 'Loaded train test passes with telemetry strain gauges.',
        parentTaskId: null,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 70 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 85 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
    ])
    .onConflictDoNothing();

  // Insert Hierarchical Subtasks for PRJ 1
  await db
    .insert(projectTasks)
    .values([
      {
        projectTaskId: t1_1,
        projectId: prj1,
        taskCode: '1.1',
        name: 'Site Survey, Hazard Audit & Geotech Signoff',
        description:
          'Detailed geological survey and environmental hazard compliance.',
        parentTaskId: t1_0,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 50 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 51 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t1_2,
        projectId: prj1,
        taskCode: '1.2',
        name: 'Staging Area & Temporary Power Infrastructure',
        description:
          'Laydown yard perimeter fence, job box placement, and temp generator hookup.',
        parentTaskId: t1_0,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 50 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 51 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 42 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_1,
        projectId: prj1,
        taskCode: '2.1',
        name: 'High-Density Conduit & Cable Tray Routing',
        description:
          'Heavy duty galvanized conduit runs from solar array inverters to main substation.',
        parentTaskId: t2_0,
        stateCode: PROJECT_TASK_STATE.COMPLETED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 38 * 24 * 60 * 60 * 1000),
        actualEndDate: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_2,
        projectId: prj1,
        taskCode: '2.2',
        name: 'Sub-Panel & Switchgear Mounting',
        description:
          'Anchor and terminate 480V 3-phase auxiliary switchboards and disconnects.',
        parentTaskId: t2_0,
        stateCode: PROJECT_TASK_STATE.IN_PROGRESS,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000),
        actualStartDate: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t2_3,
        projectId: prj1,
        taskCode: '2.3',
        name: 'Inverter Bank Interconnection & Wiring',
        description:
          'Final DC harness terminations and inverter busbar connections.',
        parentTaskId: t2_0,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: false,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_1,
        projectId: prj1,
        taskCode: '3.1',
        name: 'Load Testing & Thermal Imaging Audit',
        description:
          'Full-power continuous load bank test and IR inspection of all bus joints.',
        parentTaskId: t3_0,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 65 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        projectTaskId: t3_2,
        projectId: prj1,
        taskCode: '3.2',
        name: 'Final Client Acceptance & Handover Signoff',
        description:
          'Owner verification of as-built drawings, warranties, and training handover.',
        parentTaskId: t3_0,
        stateCode: PROJECT_TASK_STATE.NOT_STARTED,
        isMilestone: true,
        isBillable: true,
        plannedStartDate: new Date(now.getTime() + 65 * 24 * 60 * 60 * 1000),
        plannedEndDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
    ])
    .onConflictDoNothing();

  // 3. Project Budget Lines (Labor Resources, Materials & Expenses)
  const resPM = data.resources[0].id;
  const resEng = data.resources[1].id;
  const resSpec = data.resources[2].id;
  const resRigging = data.resources[3].id;
  const resCalib = data.resources[4].id;
  const resCrane = data.resources[5].id;
  const resFastener = data.resources[6].id;

  await db
    .insert(projectBudgetLines)
    .values([
      // PRJ 1 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t1_1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resPM,
        productId: null,
        description: 'Project Manager - Project Mobilization & Planning',
        plannedQuantity: '40.00',
        unitCost: '95.00',
        totalCost: '3800.00',
        unitPrice: '195.00',
        totalPrice: '7800.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description:
          'Electrical Systems Engineer - High-Density Conduit Architecture',
        plannedQuantity: '120.00',
        unitCost: '85.00',
        totalCost: '10200.00',
        unitPrice: '165.00',
        totalPrice: '19800.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resSpec,
        productId: null,
        description:
          'Field Installation Specialist - Switchgear Mounting & Termination',
        plannedQuantity: '160.00',
        unitCost: '65.00',
        totalCost: '10400.00',
        unitPrice: '130.00',
        totalPrice: '20800.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resRigging,
        productId: null,
        description: 'Apex Rigging Contractors - Cable Tray Overhead Rigging',
        plannedQuantity: '40.00',
        unitCost: '110.00',
        totalCost: '4400.00',
        unitPrice: '175.00',
        totalPrice: '7000.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resCrane,
        productId: null,
        description: '25-Ton Mobile Crane - Substation Switchgear Hoisting',
        plannedQuantity: '6.00',
        unitCost: '450.00',
        totalCost: '2700.00',
        unitPrice: '850.00',
        totalPrice: '5100.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[0].id,
        description: '18V Brushless 1/2" Cordless Hammer Drill / Driver Kit',
        plannedQuantity: '10.00',
        unitCost: '145.00',
        totalCost: '1450.00',
        unitPrice: '299.00',
        totalPrice: '2990.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[3].id,
        description: '18V 5.0Ah Li-Ion High Output Battery Pack',
        plannedQuantity: '20.00',
        unitCost: '65.00',
        totalCost: '1300.00',
        unitPrice: '129.00',
        totalPrice: '2580.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[4].id,
        description: 'Titanium Coated Drill Bit Set 21-Piece',
        plannedQuantity: '12.00',
        unitCost: '16.00',
        totalCost: '192.00',
        unitPrice: '35.00',
        totalPrice: '420.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj1,
        projectTaskId: t1_1,
        lineType: PROJECT_LINE_TYPE.EXPENSE,
        resourceId: null,
        productId: null,
        description: 'Site Mobilization, Safety Audits & Geotech Travel',
        plannedQuantity: '1.00',
        unitCost: '1800.00',
        totalCost: '1800.00',
        unitPrice: '1800.00',
        totalPrice: '1800.00',
      },

      // PRJ 2 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description: 'Systems Engineer - Concrete Anchor Engineering',
        plannedQuantity: '80.00',
        unitCost: '85.00',
        totalCost: '6800.00',
        unitPrice: '165.00',
        totalPrice: '13200.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resSpec,
        productId: null,
        description: 'Installation Specialist - Fastener Retrofit Team',
        plannedQuantity: '100.00',
        unitCost: '65.00',
        totalCost: '6500.00',
        unitPrice: '130.00',
        totalPrice: '13000.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resFastener,
        productId: null,
        description: 'Pneumatic Fastening Rig - Concrete Anchor Setting',
        plannedQuantity: '15.00',
        unitCost: '180.00',
        totalCost: '2700.00',
        unitPrice: '350.00',
        totalPrice: '5250.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p1,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[1].id,
        description: '18V 1/4" Hex Hydraulic Impact Driver Pro Kit',
        plannedQuantity: '8.00',
        unitCost: '110.00',
        totalCost: '880.00',
        unitPrice: '229.00',
        totalPrice: '1832.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[3].id,
        description: '18V 5.0Ah Li-Ion High Output Battery Pack',
        plannedQuantity: '16.00',
        unitCost: '65.00',
        totalCost: '1040.00',
        unitPrice: '129.00',
        totalPrice: '2064.00',
      },

      // PRJ 3 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resPM,
        productId: null,
        description: 'Senior Project Manager - Structural Fastener Schedule',
        plannedQuantity: '60.00',
        unitCost: '95.00',
        totalCost: '5700.00',
        unitPrice: '195.00',
        totalPrice: '11700.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description: 'Lead Engineer - Core Anchoring Supervision',
        plannedQuantity: '180.00',
        unitCost: '85.00',
        totalCost: '15300.00',
        unitPrice: '165.00',
        totalPrice: '29700.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p4,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resCalib,
        productId: null,
        description: 'Thermal & Ultrasonic Calibration Testing Subcontractor',
        plannedQuantity: '8.00',
        unitCost: '900.00',
        totalCost: '7200.00',
        unitPrice: '1500.00',
        totalPrice: '12000.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[0].id,
        description: '18V Hammer Drill Kits for Core Concrete Drilling',
        plannedQuantity: '15.00',
        unitCost: '145.00',
        totalCost: '2175.00',
        unitPrice: '299.00',
        totalPrice: '4485.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[2].id,
        description: 'SDS-Max 1-9/16" Heavy Duty Rotary Demolition Hammer',
        plannedQuantity: '8.00',
        unitCost: '220.00',
        totalCost: '1760.00',
        unitPrice: '449.00',
        totalPrice: '3592.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj3,
        projectTaskId: t3_p1,
        lineType: PROJECT_LINE_TYPE.EXPENSE,
        resourceId: null,
        productId: null,
        description:
          'Certified Structural Engineering PE Stamp & Municipal Filing',
        plannedQuantity: '1.00',
        unitCost: '3500.00',
        totalCost: '3500.00',
        unitPrice: '3500.00',
        totalPrice: '3500.00',
      },

      // PRJ 4 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description: 'Systems Engineer - Concourse Electrical Infrastructure',
        plannedQuantity: '100.00',
        unitCost: '85.00',
        totalCost: '8500.00',
        unitPrice: '165.00',
        totalPrice: '16500.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resSpec,
        productId: null,
        description: 'Installation Specialist - Gate Power Deployment',
        plannedQuantity: '140.00',
        unitCost: '65.00',
        totalCost: '9100.00',
        unitPrice: '130.00',
        totalPrice: '18200.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resCrane,
        productId: null,
        description: 'Mobile Crane - Roof Raceway HVAC Staging',
        plannedQuantity: '5.00',
        unitCost: '450.00',
        totalCost: '2250.00',
        unitPrice: '850.00',
        totalPrice: '4250.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[0].id,
        description: '18V Cordless Hammer Drills for Gate Stanchions',
        plannedQuantity: '10.00',
        unitCost: '145.00',
        totalCost: '1450.00',
        unitPrice: '299.00',
        totalPrice: '2990.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        lineType: PROJECT_LINE_TYPE.ITEM,
        resourceId: null,
        productId: data.prods[3].id,
        description: '18V 5.0Ah Li-Ion High Output Battery Pack',
        plannedQuantity: '25.00',
        unitCost: '65.00',
        totalCost: '1625.00',
        unitPrice: '129.00',
        totalPrice: '3225.00',
      },

      // PRJ 5 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj5,
        projectTaskId: t5_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description: 'Conveyor Systems Lead Engineer',
        plannedQuantity: '60.00',
        unitCost: '85.00',
        totalCost: '5100.00',
        unitPrice: '165.00',
        totalPrice: '9900.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj5,
        projectTaskId: t5_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resSpec,
        productId: null,
        description: 'Mechanical Rigger & Fastener Specialist',
        plannedQuantity: '80.00',
        unitCost: '65.00',
        totalCost: '5200.00',
        unitPrice: '130.00',
        totalPrice: '10400.00',
      },

      // PRJ 6 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj6,
        projectTaskId: t6_p1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resSpec,
        productId: null,
        description: 'Refinery Tooling Maintenance Specialist',
        plannedQuantity: '50.00',
        unitCost: '65.00',
        totalCost: '3250.00',
        unitPrice: '130.00',
        totalPrice: '6500.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj6,
        projectTaskId: t6_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resFastener,
        productId: null,
        description: 'Pneumatic Fastener Rig & Compressor Station',
        plannedQuantity: '10.00',
        unitCost: '180.00',
        totalCost: '1800.00',
        unitPrice: '350.00',
        totalPrice: '3500.00',
      },

      // PRJ 7 Budget Lines
      {
        budgetLineId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p1,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resPM,
        productId: null,
        description: 'Senior Rail Project Manager',
        plannedQuantity: '40.00',
        unitCost: '95.00',
        totalCost: '3800.00',
        unitPrice: '195.00',
        totalPrice: '7800.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p2,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resEng,
        productId: null,
        description: 'Track Dynamic Stress Lead Engineer',
        plannedQuantity: '100.00',
        unitCost: '85.00',
        totalCost: '8500.00',
        unitPrice: '165.00',
        totalPrice: '16500.00',
      },
      {
        budgetLineId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p3,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        resourceId: resCalib,
        productId: null,
        description: 'Dynamic Telemetry & Strain Gauge Calibration Team',
        plannedQuantity: '5.00',
        unitCost: '900.00',
        totalCost: '4500.00',
        unitPrice: '1500.00',
        totalPrice: '7500.00',
      },
    ])
    .onConflictDoNothing();

  // 4. Project Actual Ledger Entries (Usages & Billed Actuals)
  await db
    .insert(projectLedgerEntries)
    .values([
      // PRJ 1 Actuals
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t1_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resPM,
        productId: null,
        description:
          'Logged 32.0 hrs - Initial Site Mobilization & Geotech Review',
        quantity: '32.00',
        unitCostBase: '95.00',
        totalCostBase: '3040.00',
        unitPriceBase: '195.00',
        totalPriceBase: '6240.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 55 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t1_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.EXPENSE,
        sourceType: PROJECT_SOURCE_TYPE.MANUAL_JOURNAL,
        sourceId: null,
        resourceId: null,
        productId: null,
        description: 'Site Mobilization, Safety Audits & Geotech Travel',
        quantity: '1.00',
        unitCostBase: '1800.00',
        totalCostBase: '1800.00',
        unitPriceBase: '1800.00',
        totalPriceBase: '1800.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 52 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resEng,
        productId: null,
        description:
          'Logged 64.0 hrs - High-Density Conduit Array Installation',
        quantity: '64.00',
        unitCostBase: '85.00',
        totalCostBase: '5440.00',
        unitPriceBase: '165.00',
        totalPriceBase: '10560.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resSpec,
        productId: null,
        description: 'Logged 80.0 hrs - Conduit Laydown & Tray Pulling',
        quantity: '80.00',
        unitCostBase: '65.00',
        totalCostBase: '5200.00',
        unitPriceBase: '130.00',
        totalPriceBase: '10400.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.PURCHASE_INVOICE,
        sourceId: null,
        resourceId: resRigging,
        productId: null,
        description:
          'Subcontractor Invoice - 24.0 hrs Heavy Cable Tray Rigging',
        quantity: '24.00',
        unitCostBase: '110.00',
        totalCostBase: '2640.00',
        unitPriceBase: '175.00',
        totalPriceBase: '4200.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.MANUAL_JOURNAL,
        sourceId: null,
        resourceId: resCrane,
        productId: null,
        description:
          'Mobile Crane Operation - 3 Days Primary Switchgear Hoisting',
        quantity: '3.00',
        unitCostBase: '450.00',
        totalCostBase: '1350.00',
        unitPriceBase: '850.00',
        totalPriceBase: '2550.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 18 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[0].id,
        description:
          'Material Issue: 6x 18V Hammer Drill Kits deployed to field crew',
        quantity: '6.00',
        unitCostBase: '145.00',
        totalCostBase: '870.00',
        unitPriceBase: '299.00',
        totalPriceBase: '1794.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[4].id,
        description:
          'Material Issue: 8x Titanium Drill Bit Sets issued from WC-DC Hub',
        quantity: '8.00',
        unitCostBase: '16.00',
        totalCostBase: '128.00',
        unitPriceBase: '35.00',
        totalPriceBase: '280.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resSpec,
        productId: null,
        description:
          'Logged 36.0 hrs - Distribution Panel Mounting & Disconnect Terminations',
        quantity: '36.00',
        unitCostBase: '65.00',
        totalCostBase: '2340.00',
        unitPriceBase: '130.00',
        totalPriceBase: '4680.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj1,
        projectTaskId: t2_2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[3].id,
        description:
          'Material Issue: 12x 18V 5.0Ah Li-Ion Battery Packs issued to site',
        quantity: '12.00',
        unitCostBase: '65.00',
        totalCostBase: '780.00',
        unitPriceBase: '129.00',
        totalPriceBase: '1548.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 2 Actuals
      {
        ledgerId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[1].id,
        description:
          'Material Issue: 8x Hydraulic Impact Drivers deployed to demolition shift',
        quantity: '8.00',
        unitCostBase: '110.00',
        totalCostBase: '880.00',
        unitPriceBase: '229.00',
        totalPriceBase: '1832.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resEng,
        productId: null,
        description:
          'Logged 40.0 hrs - Concrete Chemical Anchor Field Verification',
        quantity: '40.00',
        unitCostBase: '85.00',
        totalCostBase: '3400.00',
        unitPriceBase: '165.00',
        totalPriceBase: '6600.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resSpec,
        productId: null,
        description: 'Logged 50.0 hrs - Fastener Drilling & Core Anchoring',
        quantity: '50.00',
        unitCostBase: '65.00',
        totalCostBase: '3250.00',
        unitPriceBase: '130.00',
        totalPriceBase: '6500.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.MANUAL_JOURNAL,
        sourceId: null,
        resourceId: resFastener,
        productId: null,
        description: 'Pneumatic Fastening Rig - 8 Days Active Field Setting',
        quantity: '8.00',
        unitCostBase: '180.00',
        totalCostBase: '1440.00',
        unitPriceBase: '350.00',
        totalPriceBase: '2800.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj2,
        projectTaskId: t2_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[3].id,
        description:
          'Material Issue: 8x 18V Battery Packs issued to field team',
        quantity: '8.00',
        unitCostBase: '65.00',
        totalCostBase: '520.00',
        unitPriceBase: '129.00',
        totalPriceBase: '1032.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 4 Actuals (Completed & Fully Billed)
      {
        ledgerId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resEng,
        productId: null,
        description:
          'Logged 95.0 hrs - Concourse Raceway Installation & Supervision',
        quantity: '95.00',
        unitCostBase: '85.00',
        totalCostBase: '8075.00',
        unitPriceBase: '165.00',
        totalPriceBase: '15675.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 80 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resSpec,
        productId: null,
        description:
          'Logged 135.0 hrs - Gate Power Stanchions & Data Fastening',
        quantity: '135.00',
        unitCostBase: '65.00',
        totalCostBase: '8775.00',
        unitPriceBase: '130.00',
        totalPriceBase: '17550.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.MANUAL_JOURNAL,
        sourceId: null,
        resourceId: resCrane,
        productId: null,
        description: 'Mobile Crane - 5 Days HVAC & Roof Cable Staging',
        quantity: '5.00',
        unitCostBase: '450.00',
        totalCostBase: '2250.00',
        unitPriceBase: '850.00',
        totalPriceBase: '4250.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 75 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[0].id,
        description:
          'Material Issue: 10x 18V Cordless Hammer Drills for Gate Mounting',
        quantity: '10.00',
        unitCostBase: '145.00',
        totalCostBase: '1450.00',
        unitPriceBase: '299.00',
        totalPriceBase: '2990.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 65 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj4,
        projectTaskId: t4_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.ITEM,
        sourceType: PROJECT_SOURCE_TYPE.INVENTORY_ISSUE,
        sourceId: null,
        resourceId: null,
        productId: data.prods[3].id,
        description: 'Material Issue: 25x 18V 5.0Ah Li-Ion Battery Packs',
        quantity: '25.00',
        unitCostBase: '65.00',
        totalCostBase: '1625.00',
        unitPriceBase: '129.00',
        totalPriceBase: '3225.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 5 Actuals (On Hold)
      {
        ledgerId: uuid(),
        projectId: prj5,
        projectTaskId: t5_p1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resEng,
        productId: null,
        description:
          'Logged 20.0 hrs - Mezzanine Structural Review & Alignment Inspection',
        quantity: '20.00',
        unitCostBase: '85.00',
        totalCostBase: '1700.00',
        unitPriceBase: '165.00',
        totalPriceBase: '3300.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj5,
        projectTaskId: t5_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resSpec,
        productId: null,
        description:
          'Logged 15.0 hrs - Primary Conveyor Track Initial Anchoring',
        quantity: '15.00',
        unitCostBase: '65.00',
        totalCostBase: '975.00',
        unitPriceBase: '130.00',
        totalPriceBase: '1950.00',
        isBillable: true,
        isBilled: false,
        postingDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },

      // PRJ 7 Actuals (Closed & Fully Billed)
      {
        ledgerId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p1,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resPM,
        productId: null,
        description:
          'Logged 40.0 hrs - Rail Switch Track Pilot Project Management',
        quantity: '40.00',
        unitCostBase: '95.00',
        totalCostBase: '3800.00',
        unitPriceBase: '195.00',
        totalPriceBase: '7800.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p2,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.TIMESHEET,
        sourceId: null,
        resourceId: resEng,
        productId: null,
        description:
          'Logged 98.0 hrs - Fastener Dynamic Stress Engineering & Inspection',
        quantity: '98.00',
        unitCostBase: '85.00',
        totalCostBase: '8330.00',
        unitPriceBase: '165.00',
        totalPriceBase: '16170.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
      {
        ledgerId: uuid(),
        projectId: prj7,
        projectTaskId: t7_p3,
        entryType: PROJECT_LEDGER_ENTRY_TYPE.USAGE,
        lineType: PROJECT_LINE_TYPE.RESOURCE,
        sourceType: PROJECT_SOURCE_TYPE.PURCHASE_INVOICE,
        sourceId: null,
        resourceId: resCalib,
        productId: null,
        description: 'Subcontractor - 5 Days Dynamic Rail Telemetry Testing',
        quantity: '5.00',
        unitCostBase: '900.00',
        totalCostBase: '4500.00',
        unitPriceBase: '1500.00',
        totalPriceBase: '7500.00',
        isBillable: true,
        isBilled: true,
        postingDate: new Date(now.getTime() - 75 * 24 * 60 * 60 * 1000),
        createdBy: 'system',
      },
    ])
    .onConflictDoNothing();

  console.log('Operational Service Projects successfully seeded.');

  // 11. Seed Accounting Fiscal Periods Governance (FY2025, FY2026, FY2027)
  const periodsToInsert: Array<{
    periodId: string;
    periodName: string;
    fiscalYear: number;
    periodNumber: number;
    startDate: string;
    endDate: string;
    status: 'open' | 'soft_locked' | 'hard_closed';
    closedBy: string | null;
    closedAt: Date | null;
    notes: string;
  }> = [];

  const addYearPeriods = (year: number, closedUpToMonth: number) => {
    for (let m = 1; m <= 12; m++) {
      const monthStr = m.toString().padStart(2, '0');
      const startDay = `${year}-${monthStr}-01`;
      const lastDayNum = new Date(year, m, 0).getDate();
      const endDay = `${year}-${monthStr}-${lastDayNum}`;
      const periodName = `FY${year}-P${monthStr}`;

      const isClosed = m <= closedUpToMonth;
      periodsToInsert.push({
        periodId: uuid(),
        periodName,
        fiscalYear: year,
        periodNumber: m,
        startDate: startDay,
        endDate: endDay,
        status: isClosed ? 'hard_closed' : 'open',
        closedBy: isClosed ? 'demo' : null,
        closedAt: isClosed
          ? new Date(`${year}-${monthStr}-${lastDayNum}T23:59:59Z`)
          : null,
        notes: isClosed
          ? `Audited & closed period for FY${year} Month ${m}`
          : `Open period for operational postings`,
      });
    }
  };

  addYearPeriods(2025, 12);
  addYearPeriods(2026, 8);
  addYearPeriods(2027, 0);

  for (const period of periodsToInsert) {
    await db.insert(glFiscalPeriods).values(period).onConflictDoNothing();
  }

  // 12. Ledger Integrity Audit Verification
  console.log('Verifying General Ledger integrity audit...');
  const auditReport = await executeLedgerIntegrityAudit(
    db as unknown as DrizzleDB,
  );
  if (auditReport.anomaliesCount > 0) {
    console.warn(
      `Ledger integrity audit reported ${auditReport.anomaliesCount} anomalies:`,
      JSON.stringify(auditReport.anomalies, null, 2),
    );
  } else {
    console.log(
      `Ledger integrity audit verified: 0 anomalies across ${auditReport.verifiedJournalsCount} journals and ${auditReport.verifiedInvoicesCount} invoices.`,
    );
  }

  console.log('Multi-domain enterprise transactions generated successfully.');
}

async function confirmExecution(): Promise<boolean> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(
      'WARNING: This will WIPE the database and populate full enterprise demo data! Are you sure you want to proceed? [y/N] ',
      (answer) => {
        rl.close();
        resolve(answer.trim().toLowerCase() === 'y');
      },
    );
  });
}

async function seedDemoAppSettings(db: SeedDB) {
  const existing = await db.select().from(appSettings).limit(1);
  const crmSettings = {
    opportunityStages: DEFAULT_OPPORTUNITY_STAGES,
    opportunityTypes: DEFAULT_OPPORTUNITY_TYPES,
    opportunityContactRoles: DEFAULT_OPPORTUNITY_CONTACT_ROLES,
    opportunityOrganizationRoles: DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES,
    organizationContactRoles: DEFAULT_ORGANIZATION_CONTACT_ROLES,
    organizationTags: DEFAULT_ORGANIZATION_TAGS,
    referralModes: DEFAULT_REFERRAL_MODES,
  };

  if (existing.length > 0) {
    await db.update(appSettings).set(crmSettings);
    console.log(
      '  Updated app_settings with demo CRM stages, types, and roles.',
    );
  } else {
    const now = new Date();
    const timeHex = now.getTime().toString(16).padStart(12, '0');
    const sid = `${crypto.randomUUID()}-${timeHex}`;
    await db.insert(appSettings).values({
      ...crmSettings,
      inventoryValuationMethod: 'weighted_average',
      inventoryAccountingMode: 'perpetual',
      allowNegativeInventory: false,
      creditLimitBehavior: 'soft',
      setupCompletedAt: now,
      systemIdentifier: sid,
      apiRateLimit: '100',
      salesAnalysisCodes: [
        { value: 'DEFAULT', order: 1 },
        { value: 'PROMO', order: 2 },
        { value: 'WHOLESALE', order: 3 },
        { value: 'RETAIL', order: 4 },
      ],
    });
    console.log(
      '  Seeded app_settings with demo CRM stages, types, and roles.',
    );
  }
}

export async function seedDemoTenantSettings(db: SeedDB, dryRun = false) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed demo tenant settings');
    return;
  }
  const demoData = {
    name: 'HeroBM Demo Corp',
    addressLine1: '100 Innovation Way',
    city: 'Melbourne',
    state: 'VIC',
    postCode: '3000',
    country: 'Australia',
    email: 'support@herobm.com',
    phone: '+61 3 9000 0000',
    website: 'https://herobm.com',
    bankName: 'Demo National Bank',
    bankAccountNumber: '12345678',
    bankIban: 'AU12DEMO00000012345678',
    bankSwiftBic: 'DEMOAU2S',
    companyNumber: 'ABN 12 345 678 901',
    taxNumber: 'GST 12 345 678 901',
  };

  const existing = await db.select().from(tenantSettings).limit(1);
  if (existing.length > 0) {
    await db
      .update(tenantSettings)
      .set(demoData)
      .where(eq(tenantSettings.tenantSettingsId, existing[0].tenantSettingsId));
    console.log('  Updated tenant_settings with demo company details.');
  } else {
    await db
      .insert(tenantSettings)
      .values({
        ...demoData,
        tenantSettingsId: '00000000-0000-4000-8000-000000000000',
      })
      .onConflictDoUpdate({
        target: tenantSettings.tenantSettingsId,
        set: demoData,
      });
    console.log('  Seeded tenant_settings with demo company details.');
  }
}

export async function seedDemoCustomFieldsAndDiscounts(
  db: SeedDB,
  dryRun = false,
) {
  if (dryRun) {
    console.log(
      '  [DRY RUN] Would seed customer discount override and custom field schemas.',
    );
    return;
  }

  // 1. Customer-specific discount override (with max discount cap)
  const [cust001] = await db
    .select({ customerId: customers.customerId })
    .from(customers)
    .where(eq(customers.customerNumber, 'CUST-001'))
    .limit(1);

  if (cust001) {
    await db
      .insert(discountMatrix)
      .values({
        discountMatrixId: uuid(),
        customerGroupId: null,
        customerId: cust001.customerId,
        productGroupId: null,
        discountPercentage: '12.00',
        maxDiscountPercentage: '22.00',
      })
      .onConflictDoNothing();
  }

  // 2. Domain Custom Field Schemas (all fields optional so demo workflows remain frictionless)
  await db.insert(salesSettings).values({
    salesOrderMetadataSchema: {
      type: 'object',
      properties: {
        poReference: {
          type: 'string',
          title: 'Customer PO Reference',
        },
        deliveryPriority: {
          type: 'string',
          title: 'Delivery Priority',
          enum: ['Standard', 'Express', 'Same-Day'],
        },
        requiresLiftgate: {
          type: 'boolean',
          title: 'Requires Liftgate Delivery',
        },
      },
    },
  });

  await db.insert(purchasingSettings).values({
    purchaseOrderMetadataSchema: {
      type: 'object',
      properties: {
        incoterms: {
          type: 'string',
          title: 'Incoterms',
          enum: ['FOB', 'CIF', 'DDP', 'EXW'],
        },
        inspectionRequired: {
          type: 'boolean',
          title: 'QC Inspection Required',
        },
      },
    },
  });

  await db.insert(productSettings).values({
    productMetadataSchema: {
      type: 'object',
      properties: {
        warrantyMonths: {
          type: 'number',
          title: 'Warranty (Months)',
        },
        countryOfOrigin: {
          type: 'string',
          title: 'Country of Origin',
        },
      },
    },
  });

  await db.insert(crmSettings).values({
    customerMetadataSchema: {
      type: 'object',
      properties: {
        accountTier: {
          type: 'string',
          title: 'Account Tier',
          enum: ['Strategic', 'Growth', 'Standard'],
        },
        taxExemptCertNumber: {
          type: 'string',
          title: 'Tax Exempt Certificate #',
        },
      },
    },
  });

  // 3. Populate sample metadata values on demo records
  const sampleSos = await db
    .select({
      salesOrderId: salesOrders.salesOrderId,
      orderNumber: salesOrders.orderNumber,
    })
    .from(salesOrders)
    .limit(5);

  const priorities = ['Express', 'Standard', 'Same-Day', 'Standard', 'Express'];
  for (let i = 0; i < sampleSos.length; i++) {
    await db
      .update(salesOrders)
      .set({
        metadata: {
          poReference: `CUST-PO-${202600 + i + 1}`,
          deliveryPriority: priorities[i % priorities.length],
          requiresLiftgate: i % 2 === 0,
        },
      })
      .where(eq(salesOrders.salesOrderId, sampleSos[i].salesOrderId));
  }

  const samplePos = await db
    .select({ purchaseOrderId: purchaseOrders.purchaseOrderId })
    .from(purchaseOrders)
    .limit(4);

  const incotermsList = ['FOB', 'CIF', 'DDP', 'EXW'];
  for (let i = 0; i < samplePos.length; i++) {
    await db
      .update(purchaseOrders)
      .set({
        metadata: {
          incoterms: incotermsList[i % incotermsList.length],
          inspectionRequired: i % 2 === 0,
        },
      })
      .where(eq(purchaseOrders.purchaseOrderId, samplePos[i].purchaseOrderId));
  }

  const sampleProducts = await db
    .select({ productId: products.productId })
    .from(products)
    .limit(5);

  const origins = ['USA', 'Germany', 'Japan', 'USA', 'Taiwan'];
  for (let i = 0; i < sampleProducts.length; i++) {
    await db
      .update(products)
      .set({
        metadata: {
          warrantyMonths: i % 2 === 0 ? 24 : 12,
          countryOfOrigin: origins[i % origins.length],
        },
      })
      .where(eq(products.productId, sampleProducts[i].productId));
  }

  const sampleCustomers = await db
    .select({ customerId: customers.customerId })
    .from(customers)
    .limit(3);

  const tiers = ['Strategic', 'Growth', 'Standard'];
  for (let i = 0; i < sampleCustomers.length; i++) {
    await db
      .update(customers)
      .set({
        metadata: {
          accountTier: tiers[i % tiers.length],
          ...(i === 0 ? { taxExemptCertNumber: 'TX-EXEMPT-88412' } : {}),
        },
      })
      .where(eq(customers.customerId, sampleCustomers[i].customerId));
  }

  console.log(
    '  Seeded customer discount override, custom field schemas, and sample metadata.',
  );
}

export async function seedDemoUsers(db: SeedDB, dryRun = false) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed demo admin user: demo (pw: demodemo)');
    return;
  }
  const demoPass = (process.env.DEMO_PASSWORD || 'demodemo').trim(); // TEST_CREDENTIAL
  console.log(`Seeding demo admin user (demo)...`);
  const hash = await bcrypt.hash(demoPass, 10);
  await db
    .insert(users)
    .values({
      username: 'demo',
      passwordHash: hash,
      displayName: 'Demo Administrator',
      email: 'demo@herobm.com',
      role: 'admin',
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.username,
      set: {
        passwordHash: hash,
        displayName: 'Demo Administrator',
        email: 'demo@herobm.com',
        role: 'admin',
        isActive: true,
      },
    });
  console.log('  Seeded user: demo (role: admin, pw: demodemo)');
}

export async function runDemoSeeds(
  db: SeedDB,
  dryRun = false,
  force = false,
  coaRegion?: string,
) {
  // ADV-276: Unconditionally refuse to run destructive demo seeds (with default credentials) in production
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.DEPLOYMENT_TIER === 'production'
  ) {
    throw new Error(
      'Refusing to execute demo seeds in a production environment (NODE_ENV/DEPLOYMENT_TIER=production).',
    );
  }
  const args = process.argv.slice(2);
  const isForce =
    force ||
    args.includes('--force') ||
    args.includes('-y') ||
    process.env.NODE_ENV === 'test';

  const coaArg = args.find((a) => a.startsWith('--coa='));
  const region = coaRegion || (coaArg ? coaArg.split('=')[1] : 'us_standard');

  if (!isForce) {
    const confirmed = await confirmExecution();
    if (!confirmed) {
      console.log('Aborted.');
      process.exit(0);
    }
  }
  try {
    await wipeDatabase(db);

    // 1. Run the framework baseline seeds (Users, App settings, Casbin, Reports)
    if (!process.env.HOME_CURRENCY) {
      process.env.HOME_CURRENCY = region === 'au_standard' ? 'AUD' : 'USD';
    }
    await runProdSeeds(db, dryRun);
    await seedDemoTenantSettings(db, dryRun);
    await seedDemoUsers(db, dryRun);
    await seedDemoAppSettings(db);
    await seedCoaAccounts(db, false, region);
    await seedCoaSettings(db, false, region);

    // 2. Run custom multi-domain distribution seeds
    const data = await seedMasterData(db, region);
    await generateTransactions(db, data);
    await seedDemoCustomFieldsAndDiscounts(db, dryRun);

    console.log(`\nDemo Data Seeding Complete (COA Region: ${region})!`);
  } catch (e) {
    console.error('Seeding failed:', e);
    throw e;
  }
}
