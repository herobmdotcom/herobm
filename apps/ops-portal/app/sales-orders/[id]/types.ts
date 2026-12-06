export interface OrderLine {
    salesOrderLineId: string;
    lineNumber: number;
    lineType?: string | null;
    productId?: string | null;
    productNumber?: string;
    productType?: string;
    productDescription: string;
    quantity: string;
    pricePerUnit: string;
    unitCost?: string | null;
    discountPercentage: string;
    amount: string;
    taxCategoryId: string | null;
    tax: string;
    totalAmount: string;
    unitOfMeasure: string;
    baseUom?: string;
    productUoms?: import('@herobm/shared').ProductUom[];
    fulfillmentLocationId?: string | null;
    isPostConfirmation?: boolean | null;
    quantityPicked?: string | null;
}

export interface TaxCategory {
    taxCategoryId: string;
    code: string;
    title: string;
    type: string;
    rate: string;
    isDefault: boolean;
}

export { getTaxLabel } from '@herobm/shared';

export interface OrderEvent {
    eventId: string;
    eventType: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- External API integration boundaries where exact types are unknown.
  payload: Record<string, any>;
    actor: string;
    createdOn: string;
}

export interface OrderDetail {
    salesOrderId: string | null;
    orderNumber: string;
    name: string | null;
    customerId: string | null;
    customerName: string | null;
    customerOrderNumber: string | null;
    fulfillmentLocationId?: string | null;
    stateCode: string;
    opportunityId?: string | null;
    opportunityName?: string | null;
    projectId?: string | null;
    projectName?: string | null;
    taxProvider?: string | null;
    currencyCode: string;
    notes: string | null;
    discrepanciesAcknowledged?: boolean;
    shippingNotes?: string | null;
    deliveryCompanyName?: string | null;
    deliveryName?: string | null;
    deliveryPhone?: string | null;
    deliveryAddressLine1?: string | null;
    deliveryAddressLine2?: string | null;
    deliveryCity?: string | null;
    deliveryState?: string | null;
    deliveryPostalCode?: string | null;
    deliveryCountry?: string | null;
    isCreditBlocked?: boolean;
    creditHoldOverrideAt?: string | null;
    discountLimitOverrideAt?: string | null;
    discountLimitOverrideBy?: string | null;
    discountLimitOverrideReason?: string | null;
    createdBy: string | null;
    createdOn: string;
    modifiedOn: string;
    lines: OrderLine[];
    events: OrderEvent[];
    parentId?: string | null;
    customFields?: Record<string, unknown>;
    metadata?: Record<string, unknown> | null;
    backorders?: BackorderItem[];
}

export interface BackorderItem {
    salesOrderLineId?: string;
    lineNumber?: number | string;
    productId?: string;
    productNumber?: string;
    quantity?: string;
    stateCode?: string;
    purchaseOrderId?: string;
    purchaseOrderNumber?: string;
    purchaseOrderState?: string;
    transferOrderId?: string;
    transferOrderNumber?: string;
    transferOrderState?: string;
    salesOrderId?: string;
    orderNumber?: string;
    name?: string;
    createdOn?: string;
    demandDate?: string;
    expectedDate?: string;
}

export interface InventoryLevel {
    inventoryLevelId: string;
    productId: string;
    productNumber: string;
    productName: string;
    locationId: string;
    locationNo: string;
    locationName: string;
    quantityOnHand: string;
    quantityCommitted: string;
    quantityOnOrder: string;
    quantityAvailable: string;
    availableQuantity?: string | number; // For compatibility with shared utility
    quantityReserved: string;
}

export interface ReturnLine {
    returnLineId: string;
    salesOrderLineId: string;
    quantityReturned: string;
    quantityReceived: string | null;
    reason: string | null;
    resolution: 'refund' | 'replace';
    returnFee: string | null;
}

export interface OrderReturn {
    returnId: string;
    returnNumber: string;
    salesOrderId: string;
    stateCode: string;
    notes: string | null;
    createdBy: string | null;
    createdOn: string;
    modifiedOn: string;
    lines: ReturnLine[];
    creditNoteNumber?: string | null;
}

export interface CreditNoteLine {
    creditNoteLineId: string;
    creditNoteId: string;
    salesOrderLineId: string;
    quantityCredited: string;
    pricePerUnit: string;
    amount: string;
    taxAmount: string;
}

export interface CreditNote {
    creditNoteId: string;
    creditNoteNumber: string;
    returnId: string;
    salesOrderId: string;
    invoiceId: string | null;
    totalAmount: string;
    taxAmount: string;
    feeAmount: string;
    outstandingAmount: string;
    currencyCode: string;
    stateCode: string;
    notes: string | null;
    createdBy: string | null;
    createdOn: string;
    modifiedOn: string;
    lines?: CreditNoteLine[];
}

export interface InvoiceLine {
    lineId: string;
    salesOrderLineId: string;
    quantityInvoiced: string;
    pricePerUnit?: string;
    amount?: string;
    invoiceLineId?: string;
}

export interface SalesInvoice {
    invoiceId: string;
    invoiceNumber: string;
    totalAmount: string;
    outstandingAmount?: string;
    taxAmount: string;
    stateCode?: string;
    createdOn: string;
    createdBy: string;
    invoiceDate?: string;
    dueDate?: string;
    lines?: InvoiceLine[];
}

export type OrderLinesActiveTab = 'lines' | 'availability' | 'backorders' | 'pricing';

export interface PricingHistoryEntry {
    salesOrderId: string;
    orderNumber: string;
    orderName?: string | null;
    customerId?: string | null;
    customerName: string;
    isCurrentCustomer: boolean;
    stateCode: string;
    orderDate: string;
    lineNumber: number;
    quantity: string;
    unitOfMeasure?: string | null;
    pricePerUnit: string;
    discountPercentage?: string | null;
    lineTotal?: string | null;
    currencyCode: string;
}
