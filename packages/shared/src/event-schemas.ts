import { z } from 'zod';
import { OUTBOX_EVENT_TYPES, resolveWebhookEventAliases } from './event-types';

/**
 * Standard HeroBM webhook delivery envelope.
 */
export const WebhookEnvelopeSchema = z.object({
  eventId: z.string(),
  eventType: z.string(),
  entityId: z.string(),
  entityType: z.string(),
  entityDisplayName: z.string().nullable().optional(),
  timestamp: z.union([z.string(), z.date()]),
  payload: z.unknown(),
});

export interface WebhookEnvelope<T = unknown> {
  eventId: string;
  eventType: string;
  entityId: string;
  entityType: string;
  entityDisplayName?: string | null;
  timestamp: string | Date;
  payload: T;
}

/**
 * Fallback schema for auxiliary / configuration events and extensible payloads.
 */
export const AuxiliaryConfigEventPayloadSchema = z.record(z.string(), z.unknown());

/**
 * Custom external.* events published via POST /api/events/publish.
 */
export const ExternalEventPayloadSchema = z.record(z.string(), z.unknown());

/**
 * Synthetic ping payload emitted by POST /api/webhooks/:id/test (outboxId: null).
 */
export const WebhookTestPayloadSchema = z
  .object({
    webhookId: z.string(),
    message: z.string().optional(),
    triggeredBy: z.string().optional(),
  })
  .passthrough();

const DiffChangesSchema = z
  .object({
    changes: z.record(z.string(), z.unknown()).optional(),
    previousValues: z.record(z.string(), z.unknown()).optional(),
    previous: z.record(z.string(), z.unknown()).optional(),
    action: z.string().optional(),
  })
  .passthrough();

const StateTransitionSchema = z
  .object({
    from: z.string().nullable().optional(),
    to: z.string().nullable().optional(),
    fromState: z.string().nullable().optional(),
    toState: z.string().nullable().optional(),
    reason: z.string().nullable().optional(),
    rule: z.string().nullable().optional(),
    trigger: z
      .union([z.string(), z.record(z.string(), z.unknown())])
      .nullable()
      .optional(),
    entity: z.string().nullable().optional(),
    entityId: z.string().nullable().optional(),
  })
  .passthrough();

// ── Sales Order Payloads ────────────────────────────────────────────────────

const SalesOrderCreatedSchema = z
  .object({
    orderNumber: z.string().optional(),
    customerId: z.string().optional(),
    customerName: z.string().nullable().optional(),
    lineCount: z.number().optional(),
  })
  .passthrough();

const SalesOrderUpdatedSchema = z
  .object({
    changes: z.record(z.string(), z.unknown()).optional(),
    previousValues: z.record(z.string(), z.unknown()).optional(),
    reorderedLineIds: z.array(z.string()).optional(),
    creditHoldOverrideReason: z.string().optional(),
    pickId: z.string().optional(),
    action: z.string().optional(),
  })
  .passthrough();

const SalesOrderStatusSchema = StateTransitionSchema.extend({
  discrepanciesAcknowledged: z.boolean().nullable().optional(),
  returnNumber: z.string().nullable().optional(),
  creditNoteNumber: z.string().nullable().optional(),
}).passthrough();

const SalesOrderSalesInvoicedSchema = z
  .object({
    invoiceId: z.string(),
    invoiceNumber: z.string(),
    salesOrderId: z.string(),
    orderNumber: z.string(),
    customerId: z.string().nullable().optional(),
    customerName: z.string().nullable().optional(),
    externalId: z.string().nullable().optional(),
    totalRevenue: z.union([z.number(), z.string()]),
    totalTax: z.union([z.number(), z.string()]),
    totalAccountsReceivable: z.union([z.number(), z.string()]),
    currency: z.string(),
    lines: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough();

const SalesOrderCreditNotePostedSchema = z
  .object({
    creditNoteId: z.string(),
    creditNoteNumber: z.string(),
    returnId: z.string().nullable().optional(),
    returnNumber: z.string().nullable().optional(),
    salesOrderId: z.string(),
    orderNumber: z.string(),
    customerId: z.string().nullable().optional(),
    customerName: z.string().nullable().optional(),
    totalCredit: z.union([z.number(), z.string()]),
    totalTax: z.union([z.number(), z.string()]),
    totalFees: z.union([z.number(), z.string()]),
    netCredit: z.union([z.number(), z.string()]),
    currency: z.string(),
  })
  .passthrough();

const SalesOrderTaxCalculatedSchema = z
  .object({
    provider: z.string(),
    totalTax: z.union([z.number(), z.string()]).nullable().optional(),
  })
  .passthrough();

const SalesOrderBackordersSchema = z
  .object({
    backorderId: z.string().optional(),
    purchaseOrderLineId: z.string().optional(),
    salesOrderLineId: z.string().optional(),
    quantity: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

const SalesOrderPostConfirmationLineAddedSchema = z
  .object({
    lineId: z.string(),
    productId: z.string().nullable().optional(),
    productName: z.string().nullable().optional(),
    quantity: z.union([z.number(), z.string()]),
    taxCategoryId: z.string().nullable().optional(),
    taxCategoryName: z.string().nullable().optional(),
    pricePerUnit: z.union([z.number(), z.string()]),
  })
  .passthrough();

const SalesOrderReturnEventSchema = z
  .object({
    returnId: z.string(),
    returnNumber: z.string().optional(),
    lineCount: z.number().optional(),
    returnLineId: z.string().optional(),
    salesOrderLineId: z.string().optional(),
    quantityReturned: z.union([z.number(), z.string()]).optional(),
    changes: z.record(z.string(), z.unknown()).optional(),
    previousValues: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

// ── Purchase Order Payloads ─────────────────────────────────────────────────

const PurchaseOrderCreatedSchema = z
  .object({
    reason: z.string().optional(),
    purchaseOrderNumber: z.string().optional(),
    supplierId: z.string().optional(),
    supplierName: z.string().nullable().optional(),
    lineCount: z.number().optional(),
  })
  .passthrough();

const PurchaseOrderUpdatedSchema = z
  .object({
    changes: z.record(z.string(), z.unknown()).optional(),
    previousValues: z.record(z.string(), z.unknown()).optional(),
    linesCount: z.number().optional(),
  })
  .passthrough();

const PurchaseOrderInvoiceMatchSchema = z
  .object({
    invoiceId: z.string(),
    invoiceLineId: z.string().optional(),
    purchaseOrderLineId: z.string().optional(),
    matchedCount: z.number().optional(),
    addedCount: z.number().optional(),
  })
  .passthrough();

// ── Invoice Payloads ────────────────────────────────────────────────────────

const SalesInvoiceCreatedSchema = z
  .object({
    action: z.string().optional(),
    invoiceId: z.string(),
    invoiceNumber: z.string(),
    salesOrderId: z.string().nullable().optional(),
    orderNumber: z.string().nullable().optional(),
    projectId: z.string().nullable().optional(),
    projectNumber: z.string().nullable().optional(),
    customerId: z.string().nullable().optional(),
    customerName: z.string().nullable().optional(),
    totalAmount: z.union([z.number(), z.string()]).optional(),
    currency: z.string().optional(),
  })
  .passthrough();

const SalesInvoiceStatusChangedSchema = StateTransitionSchema.extend({
  invoiceNumber: z.string().nullable().optional(),
  isAutomated: z.boolean().nullable().optional(),
  note: z.string().nullable().optional(),
}).passthrough();

const SalesInvoiceCreditNotePostedSchema = z
  .object({
    creditNoteId: z.string().optional(),
    creditNoteNumber: z.string().optional(),
    invoiceId: z.string().optional(),
    totalCredit: z.union([z.number(), z.string()]).optional(),
    currency: z.string().optional(),
  })
  .passthrough();

const PurchaseInvoiceCreatedSchema = z
  .object({
    invoiceId: z.string(),
    invoiceNumber: z.string(),
    vendorId: z.string().nullable().optional(),
    vendorName: z.string().nullable().optional(),
    purchaseOrderId: z.string().nullable().optional(),
    totalAmount: z.union([z.number(), z.string()]).optional(),
    currency: z.string().optional(),
  })
  .passthrough();

const PurchaseInvoiceUpdatedSchema = z
  .object({
    action: z.string().optional(),
    invoiceId: z.string().optional(),
    changes: z.record(z.string(), z.unknown()).optional(),
    previousValues: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const PurchaseInvoiceStatusChangedSchema = StateTransitionSchema.extend({
  invoiceNumber: z.string().nullable().optional(),
  action: z.string().nullable().optional(),
  newState: z.string().nullable().optional(),
  isAutomated: z.boolean().nullable().optional(),
  note: z.string().nullable().optional(),
}).passthrough();

// ── Email Payloads ──────────────────────────────────────────────────────────

const EmailSentSchema = z
  .object({
    emailId: z.string(),
    toAddress: z.string(),
    subject: z.string(),
    attachments: z.array(z.string()).optional(),
  })
  .passthrough();

const EmailFailedSchema = z
  .object({
    emailId: z.string(),
    toAddress: z.string(),
    subject: z.string(),
    error: z.string(),
  })
  .passthrough();

// ── Payment Payloads ────────────────────────────────────────────────────────

const PaymentCreatedSchema = z
  .object({
    paymentId: z.string().optional(),
    paymentNumber: z.string().optional(),
    totalAmount: z.union([z.number(), z.string()]).optional(),
    modeOfPayment: z.string().optional(),
    targetDate: z.string().optional(),
    generatedFromRun: z.boolean().optional(),
  })
  .passthrough();

const PaymentAllocatedSchema = z
  .object({
    allocationId: z.string(),
    referenceType: z.string(),
    referenceId: z.string(),
    allocatedAmount: z.union([z.number(), z.string()]),
    newOutstandingBalance: z.union([z.number(), z.string()]),
  })
  .passthrough();

const PaymentCancelledSchema = z
  .object({
    paymentId: z.string(),
  })
  .passthrough();

const PaymentStatusChangedSchema = StateTransitionSchema.extend({
  paymentNumber: z.string().nullable().optional(),
  totalAmount: z.union([z.number(), z.string()]).nullable().optional(),
  modeOfPayment: z.string().nullable().optional(),
  glAccountBank: z.string().nullable().optional(),
}).passthrough();

// ── Master Data Payloads (Customer / Supplier / Product) ────────────────────

const CustomerCreatedSchema = z
  .object({
    customerName: z.string().nullable().optional(),
    customerNumber: z.string().nullable().optional(),
    organizationId: z.string().nullable().optional(),
  })
  .passthrough();

const SupplierCreatedSchema = z
  .object({
    supplierName: z.string().nullable().optional(),
    supplierNumber: z.string().nullable().optional(),
    organizationId: z.string().nullable().optional(),
  })
  .passthrough();

const SupplierExpirySchema = z
  .object({
    expiryType: z.string().optional(),
    expiryId: z.string().optional(),
    type: z.string().optional(),
  })
  .passthrough();

const ProductCreatedSchema = z
  .object({
    sku: z.string().nullable().optional(),
    productName: z.string().nullable().optional(),
    copiedFromProductId: z.string().nullable().optional(),
  })
  .passthrough();

const ProductUomSchema = z
  .object({
    uomCode: z.string().optional(),
    uomId: z.string().optional(),
  })
  .passthrough();

// ── Shipment & Warehouse Payloads ───────────────────────────────────────────

const ShipmentCreatedSchema = z
  .object({
    shipmentId: z.string().optional(),
    shipmentNumber: z.string(),
    lineCount: z.number().optional(),
    transferOrderId: z.string().optional(),
  })
  .passthrough();

const ShipmentLineOrUpdateSchema = z
  .object({
    shipmentId: z.string(),
    shipmentLineId: z.string().optional(),
    salesOrderLineId: z.string().optional(),
    quantityShipped: z.union([z.number(), z.string()]).optional(),
    changes: z.record(z.string(), z.unknown()).optional(),
    previous: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const WarehouseShipmentDispatchedSchema = z
  .object({
    shipmentId: z.string(),
    shipmentNumber: z.string(),
    salesOrderId: z.string().nullable().optional(),
    cogsDetails: z.unknown().optional(),
  })
  .passthrough();

const WarehouseShipmentStatusChangedSchema = StateTransitionSchema.extend({
  shipmentNumber: z.string().nullable().optional(),
}).passthrough();

const WarehouseReceiptSchema = z
  .object({
    goodsReceivedId: z.string().optional(),
    receiptNumber: z.string().optional(),
    purchaseOrderId: z.string().optional(),
    from: z.string().nullable().optional(),
    to: z.string().nullable().optional(),
    fromState: z.string().nullable().optional(),
    toState: z.string().nullable().optional(),
    reason: z.string().nullable().optional(),
  })
  .passthrough();

const WarehouseMovementOrPickSchema = z
  .object({
    pickId: z.string().optional(),
    salesOrderId: z.string().optional(),
    productId: z.string().optional(),
    productName: z.string().nullable().optional(),
    binId: z.string().nullable().optional(),
    binNumber: z.string().optional(),
    quantity: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

// ── CRM Payloads (Opportunity / CRM Activity / Organization / Contact) ──────

const OpportunityEventSchema = z
  .object({
    action: z.string().optional(),
    opportunityId: z.string().optional(),
    opportunityName: z.string().nullable().optional(),
    noteId: z.string().optional(),
    contactId: z.string().optional(),
    contactName: z.string().nullable().optional(),
    source: z.string().optional(),
  })
  .passthrough();

const CrmActivityCreatedSchema = z
  .object({
    action: z.string().optional(),
    activityId: z.string(),
    activityType: z.string(),
    subject: z.string(),
    status: z.string(),
    priority: z.string().nullable().optional(),
    organizationId: z.string().nullable().optional(),
    contactIds: z.array(z.string()).optional(),
    opportunityId: z.string().nullable().optional(),
    dueDate: z.union([z.string(), z.date()]).nullable().optional(),
    assignedToUserId: z.string().nullable().optional(),
  })
  .passthrough();

const CrmActivityUpdatedSchema = z
  .object({
    action: z.string().optional(),
    activityId: z.string(),
    changes: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const CrmActivityStatusChangedSchema = z
  .object({
    action: z.string().optional(),
    activityId: z.string(),
    previousStatus: z.string().optional(),
    newStatus: z.string().optional(),
  })
  .passthrough();

const CrmActivityDeletedSchema = z
  .object({
    action: z.string().optional(),
    activityId: z.string(),
    type: z.string().optional(),
    subject: z.string().optional(),
  })
  .passthrough();

const OrganizationEventSchema = z
  .object({
    action: z.string().optional(),
    organizationId: z.string().optional(),
    organizationName: z.string().nullable().optional(),
    contactId: z.string().optional(),
    linkId: z.string().optional(),
  })
  .passthrough();

const ContactEventSchema = z
  .object({
    action: z.string().optional(),
    contactId: z.string().optional(),
    contactName: z.string().nullable().optional(),
    activityId: z.string().optional(),
  })
  .passthrough();

/**
 * Strongly-typed core domain event payload schemas matching HeroBM's real outbox emitters.
 */
export const CORE_EVENT_PAYLOAD_SCHEMAS = {
  // Sales Orders
  'sales_order.created': SalesOrderCreatedSchema,
  'sales_order.updated': SalesOrderUpdatedSchema,
  'sales_order.status_changed': SalesOrderStatusSchema,
  'sales_order.archived': SalesOrderStatusSchema,
  'sales_order.unarchived': SalesOrderStatusSchema,
  'sales_order.auto_status_changed': SalesOrderStatusSchema,
  'sales_order.invoiced': SalesOrderSalesInvoicedSchema,
  'sales_order.sales_invoiced': SalesOrderSalesInvoicedSchema,
  'sales_order.credit_note_posted': SalesOrderCreditNotePostedSchema,
  'sales_order.tax_calculated': SalesOrderTaxCalculatedSchema,
  'sales_order.backorders_allocated': SalesOrderBackordersSchema,
  'sales_order.demand_allocated': SalesOrderBackordersSchema,
  'sales_order.demand_reallocated': SalesOrderBackordersSchema,
  'sales_order.demand_unallocated': SalesOrderBackordersSchema,
  'sales_order.post_confirmation_line_added': SalesOrderPostConfirmationLineAddedSchema,
  'sales_order.return_created': SalesOrderReturnEventSchema,
  'sales_order.return_updated': SalesOrderReturnEventSchema,
  'sales_order.return_line_added': SalesOrderReturnEventSchema,
  'sales_order.return_line_removed': SalesOrderReturnEventSchema,
  'sales_order.return_line_updated': SalesOrderReturnEventSchema,

  // Purchase Orders
  'purchase_order.created': PurchaseOrderCreatedSchema,
  'purchase_order.updated': PurchaseOrderUpdatedSchema,
  'purchase_order.status_changed': StateTransitionSchema,
  'purchase_order.archived': StateTransitionSchema,
  'purchase_order.unarchived': StateTransitionSchema,
  'purchase_order.invoice_matched': PurchaseOrderInvoiceMatchSchema,
  'purchase_order.invoice_unmatched': PurchaseOrderInvoiceMatchSchema,
  'purchase_order.demand_allocated': AuxiliaryConfigEventPayloadSchema,
  'purchase_order.demand_unallocated': AuxiliaryConfigEventPayloadSchema,
  'purchase_order.return_created': StateTransitionSchema,
  'purchase_order.debit_note_created': AuxiliaryConfigEventPayloadSchema,
  'purchase_order.debit_note_posted': AuxiliaryConfigEventPayloadSchema,

  // Invoices
  'sales_invoice.created': SalesInvoiceCreatedSchema,
  'sales_invoice.status_changed': SalesInvoiceStatusChangedSchema,
  'sales_invoice.credit_note_posted': SalesInvoiceCreditNotePostedSchema,
  'purchase_invoice.created': PurchaseInvoiceCreatedSchema,
  'purchase_invoice.updated': PurchaseInvoiceUpdatedSchema,
  'purchase_invoice.status_changed': PurchaseInvoiceStatusChangedSchema,

  // Emails
  'email.sent': EmailSentSchema,
  'email.failed': EmailFailedSchema,

  // Payments
  'payment.created': PaymentCreatedSchema,
  'payment.updated': DiffChangesSchema,
  'payment.allocated': PaymentAllocatedSchema,
  'payment.payment_allocated': PaymentAllocatedSchema,
  'payment.cancelled': PaymentCancelledSchema,
  'payment.payment_cancelled': PaymentCancelledSchema,
  'payment.status_changed': PaymentStatusChangedSchema,

  // Customers, Suppliers, Products
  'customer.created': CustomerCreatedSchema,
  'customer.updated': DiffChangesSchema,
  'customer.status_changed': StateTransitionSchema,
  'customer.archived': StateTransitionSchema,
  'customer.unarchived': StateTransitionSchema,

  'supplier.created': SupplierCreatedSchema,
  'supplier.updated': DiffChangesSchema,
  'supplier.status_changed': StateTransitionSchema,
  'supplier.archived': StateTransitionSchema,
  'supplier.unarchived': StateTransitionSchema,
  'supplier.expiry_added': SupplierExpirySchema,
  'supplier.added_expiry': SupplierExpirySchema,
  'supplier.expiry_updated': SupplierExpirySchema,
  'supplier.updated_expiry': SupplierExpirySchema,
  'supplier.expiry_deleted': SupplierExpirySchema,
  'supplier.deleted_expiry': SupplierExpirySchema,
  'supplier.debit_note_posted': AuxiliaryConfigEventPayloadSchema,

  'product.created': ProductCreatedSchema,
  'product.updated': DiffChangesSchema,
  'product.status_changed': StateTransitionSchema,
  'product.archived': StateTransitionSchema,
  'product.unarchived': StateTransitionSchema,
  'product.uom_added': ProductUomSchema,
  'product.uom_removed': ProductUomSchema,

  // Shipments & Warehouse
  'shipment.created': ShipmentCreatedSchema,
  'shipment.shipment_created': ShipmentCreatedSchema,
  'shipment.updated': ShipmentLineOrUpdateSchema,
  'shipment.shipment_updated': ShipmentLineOrUpdateSchema,
  'shipment.line_added': ShipmentLineOrUpdateSchema,
  'shipment.shipment_line_added': ShipmentLineOrUpdateSchema,
  'shipment.line_removed': ShipmentLineOrUpdateSchema,
  'shipment.shipment_line_removed': ShipmentLineOrUpdateSchema,
  'shipment.line_updated': ShipmentLineOrUpdateSchema,
  'shipment.shipment_line_updated': ShipmentLineOrUpdateSchema,

  'goods_received.created': WarehouseReceiptSchema,
  'goods_received.matched': WarehouseReceiptSchema,
  'goods_received.unmatched': WarehouseReceiptSchema,
  'goods_received.status_changed': WarehouseReceiptSchema,

  'warehouse.shipment_dispatched': WarehouseShipmentDispatchedSchema,
  'warehouse.shipment_status_changed': WarehouseShipmentStatusChangedSchema,
  'warehouse.receipt_created': WarehouseReceiptSchema,
  'warehouse.receipt_matched': WarehouseReceiptSchema,
  'warehouse.receipt_unmatched': WarehouseReceiptSchema,
  'warehouse.receipt_status_changed': WarehouseReceiptSchema,
  'warehouse.putaway_completed': WarehouseMovementOrPickSchema,
  'warehouse.stock_moved': WarehouseMovementOrPickSchema,
  'warehouse.pick_created': WarehouseMovementOrPickSchema,
  'warehouse.pick_cancelled': WarehouseMovementOrPickSchema,
  'warehouse.updated': DiffChangesSchema,

  // Manufacturing
  'work_order_pick.cancelled': WarehouseMovementOrPickSchema,
  'work_order_pick.pick_cancelled': WarehouseMovementOrPickSchema,

  // CRM
  'opportunity.created': OpportunityEventSchema,
  'opportunity.updated': OpportunityEventSchema,
  'opportunity.deleted': OpportunityEventSchema,

  'crm_activity.created': CrmActivityCreatedSchema,
  'crm_activity.updated': CrmActivityUpdatedSchema,
  'crm_activity.status_changed': CrmActivityStatusChangedSchema,
  'crm_activity.deleted': CrmActivityDeletedSchema,

  'organization.created': OrganizationEventSchema,
  'organization.updated': OrganizationEventSchema,
  'organization.deleted': OrganizationEventSchema,

  'contact.created': ContactEventSchema,
  'contact.updated': ContactEventSchema,
  'contact.deleted': ContactEventSchema,

  // Synthetic test ping & custom external events
  'webhook.test': WebhookTestPayloadSchema,
  'external.*': ExternalEventPayloadSchema,
} as const satisfies Record<string, z.ZodTypeAny>;

const auxiliarySchemas: Record<string, z.ZodTypeAny> = {};
for (const evt of OUTBOX_EVENT_TYPES) {
  if (!(evt in CORE_EVENT_PAYLOAD_SCHEMAS)) {
    auxiliarySchemas[evt] = AuxiliaryConfigEventPayloadSchema;
  }
}

/**
 * Complete runtime registry of Zod payload schemas for every known outbox event,
 * `webhook.test`, and `external.*`.
 */
export const EVENT_PAYLOAD_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ...auxiliarySchemas,
  ...CORE_EVENT_PAYLOAD_SCHEMAS,
};

/**
 * TypeScript event payload map for typed SDK consumers (`WebhookReceiver.on(...)`).
 */
export type HeroEventPayloadMap = {
  [K in keyof typeof CORE_EVENT_PAYLOAD_SCHEMAS]: z.infer<
    (typeof CORE_EVENT_PAYLOAD_SCHEMAS)[K]
  >;
} & {
  [key: `external.${string}`]: Record<string, unknown>;
};

/**
 * Returns the Zod payload schema for a concrete event type (resolving canonical <-> legacy aliases,
 * with external.* & auxiliary fallback).
 */
export function getEventPayloadSchema(eventType: string): z.ZodTypeAny {
  if (eventType in EVENT_PAYLOAD_SCHEMAS) {
    return EVENT_PAYLOAD_SCHEMAS[eventType];
  }
  for (const candidate of resolveWebhookEventAliases(eventType)) {
    if (candidate in EVENT_PAYLOAD_SCHEMAS) {
      return EVENT_PAYLOAD_SCHEMAS[candidate];
    }
  }
  if (eventType.startsWith('external.')) {
    return ExternalEventPayloadSchema;
  }
  return AuxiliaryConfigEventPayloadSchema;
}

/**
 * Converts a Zod v3 schema into a plain JSON Schema object (without external dependencies).
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = schema._def as Record<string, unknown> & {
    typeName?: string;
    description?: string;
  };
  const withDescription = (obj: Record<string, unknown>): Record<string, unknown> => {
    if (typeof def.description === 'string' && def.description.length > 0) {
      return { ...obj, description: def.description };
    }
    return obj;
  };

  switch (def.typeName) {
    case 'ZodOptional':
    case 'ZodDefault':
      return withDescription(zodToJsonSchema(def.innerType as z.ZodTypeAny));
    case 'ZodNullable': {
      const inner = zodToJsonSchema(def.innerType as z.ZodTypeAny);
      if (Array.isArray(inner.anyOf) && Object.keys(inner).length === 1) {
        return withDescription({
          anyOf: [...inner.anyOf, { type: 'null' }],
        });
      }
      return withDescription({
        anyOf: [inner, { type: 'null' }],
      });
    }
    case 'ZodString': {
      const checks = (def.checks as Array<{ kind?: string; value?: number }>) || [];
      const out: Record<string, unknown> = { type: 'string' };
      for (const c of checks) {
        if (c.kind === 'uuid') out.format = 'uuid';
        if (c.kind === 'datetime') out.format = 'date-time';
        if (c.kind === 'email') out.format = 'email';
        if (c.kind === 'url') out.format = 'uri';
        if (c.kind === 'min' && typeof c.value === 'number') out.minLength = c.value;
        if (c.kind === 'max' && typeof c.value === 'number') out.maxLength = c.value;
      }
      return withDescription(out);
    }
    case 'ZodNumber': {
      const checks = (def.checks as Array<{ kind?: string }>) || [];
      const isInt = checks.some((c) => c.kind === 'int');
      return withDescription({ type: isInt ? 'integer' : 'number' });
    }
    case 'ZodBoolean':
      return withDescription({ type: 'boolean' });
    case 'ZodDate':
      return withDescription({ type: 'string', format: 'date-time' });
    case 'ZodLiteral': {
      const val = def.value;
      const t = typeof val;
      return withDescription({
        ...(t === 'string' || t === 'number' || t === 'boolean' ? { type: t } : {}),
        const: val,
      });
    }
    case 'ZodEnum':
      return withDescription({
        type: 'string',
        enum: [...(def.values as string[])],
      });
    case 'ZodNativeEnum':
      return withDescription({
        enum: Object.values(def.values as Record<string, unknown>),
      });
    case 'ZodArray':
      return withDescription({
        type: 'array',
        items: zodToJsonSchema(def.type as z.ZodTypeAny),
      });
    case 'ZodRecord':
      return withDescription({
        type: 'object',
        additionalProperties: zodToJsonSchema(def.valueType as z.ZodTypeAny),
      });
    case 'ZodObject': {
      const shapeFn = def.shape as () => Record<string, z.ZodTypeAny>;
      const shape = typeof shapeFn === 'function' ? shapeFn() : {};
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [key, fieldSchema] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(fieldSchema);
        const fieldDef = fieldSchema._def as {
          typeName?: string;
          innerType?: z.ZodTypeAny;
        };
        const innerTypeName = (
          fieldDef?.innerType?._def as { typeName?: string } | undefined
        )?.typeName;
        const isOptional =
          fieldSchema instanceof z.ZodOptional ||
          fieldSchema instanceof z.ZodDefault ||
          fieldDef?.typeName === 'ZodOptional' ||
          fieldDef?.typeName === 'ZodDefault' ||
          (fieldDef?.typeName === 'ZodNullable' &&
            (innerTypeName === 'ZodOptional' || innerTypeName === 'ZodDefault'));
        if (!isOptional) {
          required.push(key);
        }
      }
      const out: Record<string, unknown> = {
        type: 'object',
        properties,
        additionalProperties: def.unknownKeys === 'strict' ? false : true,
      };
      if (required.length > 0) {
        out.required = required;
      }
      return withDescription(out);
    }
    case 'ZodUnion': {
      const options = (def.options as z.ZodTypeAny[]) || [];
      return withDescription({
        anyOf: options.map((opt) => zodToJsonSchema(opt)),
      });
    }
    case 'ZodDiscriminatedUnion': {
      const optionsMap = def.options as Map<unknown, z.ZodTypeAny>;
      return withDescription({
        anyOf: Array.from(optionsMap.values()).map((opt) =>
          zodToJsonSchema(opt),
        ),
      });
    }
    case 'ZodUnknown':
    case 'ZodAny':
    default:
      return withDescription({});
  }
}

/**
 * Returns the JSON Schema for a specific event payload, or the full event-to-JSON-Schema map
 * when `eventType` is omitted.
 */
export function getEventPayloadJsonSchema(
  eventType?: string,
): Record<string, unknown> {
  if (eventType) {
    return zodToJsonSchema(getEventPayloadSchema(eventType));
  }
  const result: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(EVENT_PAYLOAD_SCHEMAS)) {
    result[key] = zodToJsonSchema(schema);
  }
  return result;
}

/**
 * Returns the JSON Schema for the top-level WebhookEnvelope.
 */
export function getWebhookEnvelopeJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(WebhookEnvelopeSchema);
}

/**
 * Validates and parses a raw webhook envelope and its event-specific payload.
 */
export function parseWebhookEnvelope(data: unknown): WebhookEnvelope {
  const envelope = WebhookEnvelopeSchema.parse(data);
  const payloadSchema = getEventPayloadSchema(envelope.eventType);
  const parsedPayload = payloadSchema.parse(envelope.payload);
  return {
    ...envelope,
    payload: parsedPayload,
  };
}
