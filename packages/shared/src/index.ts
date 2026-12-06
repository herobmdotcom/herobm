export {
  // Transition maps
  SALES_ORDER_TRANSITIONS,
  PURCHASE_ORDER_TRANSITIONS,
  PURCHASE_INVOICE_TRANSITIONS,
  SALES_INVOICE_TRANSITIONS,
  RECONCILIATION_TRANSITIONS,
  SHIPMENT_TRANSITIONS,
  GOODS_RECEIVED_TRANSITIONS,
  PURCHASE_RETURN_TRANSITIONS,
  PURCHASE_RETURN_SHIPMENT_TRANSITIONS,
  PURCHASE_DEBIT_NOTE_TRANSITIONS,
  RETURN_TRANSITIONS,
  SALES_CREDIT_NOTE_TRANSITIONS,
  SALES_ORDER_PICK_TRANSITIONS,
  BACKORDER_TRANSITIONS,
  TRANSFER_ORDER_TRANSITIONS,
  PAYMENT_TRANSITIONS,
  TRANSFER_ORDER_PICK_TRANSITIONS,
  CUSTOMER_TRANSITIONS,
  SUPPLIER_TRANSITIONS,
  PRODUCT_TRANSITIONS,
  WORK_ORDER_TRANSITIONS,
  WORK_ORDER_PICK_TRANSITIONS,
  PROJECT_TRANSITIONS,
  PROJECT_TASK_TRANSITIONS,
  STOCKTAKE_TRANSITIONS,

  PUTAWAY_STATUS,
  type PutawayStatus,
  MATCH_STATUS,
  
  // State constants
  SALES_ORDER_STATE,
  PURCHASE_ORDER_STATE,
  PURCHASE_INVOICE_STATE,
  SALES_INVOICE_STATE,
  SHIPMENT_STATE,
  GOODS_RECEIVED_STATE,
  PURCHASE_RETURN_STATE,
  PURCHASE_RETURN_SHIPMENT_STATE,
  PURCHASE_DEBIT_NOTE_STATE,
  RETURN_STATE,
  RETURN_RESOLUTION,
  SALES_CREDIT_NOTE_STATE,
  SALES_ORDER_PICK_STATE,
  BACKORDER_STATE,
  TRANSFER_ORDER_STATE,
  RECONCILIATION_STATE,
  STOCKTAKE_STATE,
  PAYMENT_STATE,
  CUSTOMER_STATE,
  TRANSFER_ORDER_PICK_STATE,
  SUPPLIER_STATE,
  PRODUCT_STATE,
  OPPORTUNITY_STATE,
  PROJECT_STATE,
  PROJECT_RESOURCE_STATE,
  PROJECT_TASK_STATE,
  PROJECT_BILLING_TYPE,
  RESOURCE_TYPE,
  PROJECT_LINE_TYPE,
  PROJECT_LEDGER_ENTRY_TYPE,
  PROJECT_SOURCE_TYPE,
  ORGANIZATION_STATE,
  CONTACT_STATE,
  WORK_ORDER_STATE,
  WORK_ORDER_PICK_STATE,

  PAYMENT_TYPE,
  // Lifecycle ordinals (for UI forward/backward styling)
  SALES_ORDER_LIFECYCLE,
  PURCHASE_ORDER_LIFECYCLE,
  OPEN_PURCHASE_ORDER_STATES,
  OPEN_SALES_ORDER_STATES,
  ON_ORDER_PURCHASE_ORDER_STATES,
  COMMITTED_SALES_ORDER_STATES,
  PURCHASE_INVOICE_LIFECYCLE,
  SALES_INVOICE_LIFECYCLE,
  RECONCILIATION_LIFECYCLE,
  STOCKTAKE_LIFECYCLE,
  SHIPMENT_LIFECYCLE,
  GOODS_RECEIVED_LIFECYCLE,
  PURCHASE_RETURN_LIFECYCLE,
  PURCHASE_RETURN_SHIPMENT_LIFECYCLE,
  PURCHASE_DEBIT_NOTE_LIFECYCLE,
  RETURN_LIFECYCLE,
  SALES_CREDIT_NOTE_LIFECYCLE,
  SALES_ORDER_PICK_LIFECYCLE,
  TRANSFER_ORDER_PICK_LIFECYCLE,
  BACKORDER_LIFECYCLE,
  PROJECT_LIFECYCLE,
  PROJECT_TASK_LIFECYCLE,

  // Helpers
  getAllowedTransitions,
  getValidStates,
  isBackTransition,
  cap,
  isOnOrderPurchaseOrderState,
  isCommittedSalesOrderState,
  isOpenSalesOrderState,
} from './state-machines';

export type {
  // Union types
  SalesOrderState,
  PurchaseOrderState,
  PurchaseInvoiceState,
  SalesInvoiceState,
  ShipmentState,
  GoodsReceivedState,
  PurchaseReturnState,
  PurchaseReturnShipmentState,
  PurchaseDebitNoteState,
  ReturnState,
  ReturnResolution,
  SalesCreditNoteState,
  SalesOrderPickState,
  BackorderState,
  TransferOrderState,
  PaymentState,
  PaymentType,
  TransferOrderPickState,
  CustomerState,
  SupplierState,
  ProductState,
  OrganizationState,
  ContactState,
  OpportunityState,
  ProjectState,
  ProjectTaskState,
  ProjectBillingType,
  ResourceType,
  ProjectLineType,
  ProjectLedgerEntryType,
  ProjectSourceType,
  ReconciliationState,
  StocktakeState,
  WorkOrderState,
  WorkOrderPickState,
} from './state-machines';

export {
  computeLinePrice,
  computeLinePriceForStorage,
  computeOrderTotals,
  computeReturnCreditSummary,
  resolveEffectiveDiscount,
  getTaxLabel,
  distributeLumpSum,
  distributeProRata,
  roundMoney,
  roundRate,
  toFinancialDecimal,
  formatMoneyString,
} from './pricing';
export type { ProrationTarget, ProrationResult } from './pricing';


export {
  COUNTRIES,
  getCountryCode,
} from './countries';
export type { CountryDef } from './countries';

export {
  CURRENCIES,
  CURRENCY_DISPLAY,
  getCurrency,
  getCurrencyByAbmCode,
  formatAmount,
  convertAmount,
  convertAmountDecimal,
  MissingExchangeRateError,
  REVENUE_ROUTING_PRECEDENCE,
  EXPENSE_ROUTING_PRECEDENCE,
  getCurrencyForCountry,
} from './currency';

export {
  SYSTEM_REPORTS,
  PUBLIC_REPORT_HOOKS,
  CUSTOMER_GROUP_REPORT_HOOKS,
  SUPPLIER_GROUP_REPORT_HOOKS,
  getReportByHook,
  getReportBySlug,
} from './reports';

export {
  calculateInventoryGaps,
  calculateAvailableQuantity,
  compareBinNumbers,
  BIN_TYPE,
  isStockedProductLine,
  isPhysicalProductLine,
  isShippableProductLine,
  CUSTOM_LINE_ID,
  CUSTOM_PRODUCT_ID,
  SYSTEM_CUSTOM_LINE_ID,
  LEGACY_CUSTOM_LINE_ID,
  SYSTEM_WALK_IN_CUSTOMER_ID,
  SYSTEM_WALK_IN_ORGANIZATION_ID,
  SYSTEM_WALK_IN_ACTOR_ID,
  SYSTEM_WALK_IN_CUSTOMER_NUMBER,
  SYSTEM_WALK_IN_CUSTOMER_NAME,
  formatPickBarcode,
  parsePickBarcode,
  formatQuantity,
  resolveSalesLineAvailabilityStatus,
  UOM_CATEGORY,
  PRODUCT_TYPE,
  PRODUCT_TYPE_LABELS,
  isGoodsProductType,
  isServiceProductType,
  isFreightProductType,
} from './inventory';
export type {
  InventoryLevelMinimal,
  OrderLineMinimal,
  InventoryGap,
  InventoryLevelData,
  ProductType,
  UomCategory,
  PickBarcodePayload,
  SalesLineAvailabilityStatus,
  ResolveSalesLineAvailabilityParams,
} from './inventory';

export type { ReportDefinition, ReportHookPartyScope } from './reports';

export { formatCompositeQuantity, calculateUomPriceAdjustment, normalizeUomCode } from './uom';
export type { ProductUom } from './uom';
export * from './pricing';
export type { CurrencyDef, RevenueRoutingStrategy, ExpenseRoutingStrategy } from './currency';


export {
  GL_ACCOUNT_TYPE,
  GL_REPORT_CATEGORY,
  JOURNAL_ENTRY_SOURCE_TYPE,
  USER_SELECTABLE_JOURNAL_SOURCE_TYPES,
  TAKE_ON_JOURNAL_SOURCE_TYPES,
  calculateAgedTotals,
  isDebitNormalAccount,
  computeAccountNetBalance,
  computeRunningBalances,
} from './accounting';
export type {
  GLAccountType,
  GLReportCategory,
  JournalEntrySourceType,
  AgedBalanceRow,
  AgedTotals,
  RunningBalanceInputLine,
  AccountPeriodSummary,
} from './accounting';

export * from './errors';
export * from './invoice-discounts';
export * from './invoice-accounting';

export { SystemResource, hasPermission, hasAnyPermission } from './permissions';
export type { Permission } from './permissions';
export * from './data-sources';
export * from './user-preferences';
export * from './orders';
export * from './telemetry';
export * from './contacts';
export * from './event-types';
export * from './event-schemas';
export * from './ledger-hash';
export * from './tax';
export * from './crm';
export * from './projects';
export * from './date';
export * from './custom-fields';
export { Decimal } from 'decimal.js';

