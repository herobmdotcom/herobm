import { OUTBOX_EVENT_TYPES } from './event-types';
import {
  EVENT_PAYLOAD_SCHEMAS,
  WebhookEnvelopeSchema,
  getEventPayloadJsonSchema,
  getEventPayloadSchema,
  getWebhookEnvelopeJsonSchema,
  parseWebhookEnvelope,
  zodToJsonSchema,
} from './event-schemas';

describe('event-schemas', () => {
  it('validates WebhookEnvelopeSchema and parseWebhookEnvelope for core events', () => {
    const raw = {
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'sales_order.created',
      entityId: 'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
      entityType: 'sales_order',
      entityDisplayName: 'SO-2026-001',
      timestamp: '2026-11-29T12:00:00.000Z',
      payload: {
        orderNumber: 'SO-2026-001',
        customerId: 'c1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
        lineCount: 3,
      },
    };

    expect(WebhookEnvelopeSchema.parse(raw)).toEqual(raw);
    const parsed = parseWebhookEnvelope(raw);
    expect(parsed.eventType).toBe('sales_order.created');
    expect((parsed.payload as { orderNumber: string }).orderNumber).toBe('SO-2026-001');
  });

  it('provides schemas for every OUTBOX_EVENT_TYPES entry plus webhook.test and external.*', () => {
    for (const evt of OUTBOX_EVENT_TYPES) {
      expect(EVENT_PAYLOAD_SCHEMAS[evt]).toBeDefined();
    }
    expect(EVENT_PAYLOAD_SCHEMAS['webhook.test']).toBeDefined();
    expect(EVENT_PAYLOAD_SCHEMAS['external.*']).toBeDefined();

    // Ensure webhook.test is NOT in OUTBOX_EVENT_TYPES (test_outbox_events_sync invariant)
    expect(OUTBOX_EVENT_TYPES.has('webhook.test')).toBe(false);
  });

  it('validates representative payloads across core domain families', () => {
    expect(
      getEventPayloadSchema('payment.payment_allocated').parse({
        allocationId: 'alloc-1',
        referenceType: 'sales_invoice',
        referenceId: 'inv-1',
        allocatedAmount: '150.00',
        newOutstandingBalance: '0.00',
      }),
    ).toMatchObject({ allocationId: 'alloc-1' });

    expect(
      getEventPayloadSchema('crm_activity.created').parse({
        action: 'crm_activity_logged',
        activityId: 'act-1',
        activityType: 'meeting',
        subject: 'Kickoff',
        status: 'scheduled',
        contactIds: ['c-1', 'c-2'],
      }),
    ).toMatchObject({ activityId: 'act-1' });

    expect(
      getEventPayloadSchema('warehouse.shipment_dispatched').parse({
        shipmentId: 'ship-1',
        shipmentNumber: 'SHP-001',
        salesOrderId: 'so-1',
      }),
    ).toMatchObject({ shipmentNumber: 'SHP-001' });

    expect(
      getEventPayloadSchema('webhook.test').parse({
        webhookId: 'wh-1',
        message: 'HeroBM webhook test event',
      }),
    ).toMatchObject({ webhookId: 'wh-1' });

    expect(
      getEventPayloadSchema('external.custom_sync').parse({
        leadId: 'lead-42',
      }),
    ).toEqual({ leadId: 'lead-42' });
  });

  it('rejects invalid core payloads when required fields are missing', () => {
    expect(() =>
      getEventPayloadSchema('payment.payment_cancelled').parse({}),
    ).toThrow();
    expect(() =>
      getEventPayloadSchema('webhook.test').parse({}),
    ).toThrow();
  });

  it('serializes envelope and event payload schemas to valid JSON Schema', () => {
    const envJson = getWebhookEnvelopeJsonSchema();
    expect(envJson.type).toBe('object');
    expect(envJson.required).toEqual(
      expect.arrayContaining([
        'eventId',
        'eventType',
        'entityId',
        'entityType',
        'timestamp',
      ]),
    );

    const soInvoicedJson = getEventPayloadJsonSchema('sales_order.sales_invoiced') as {
      type: string;
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(soInvoicedJson.type).toBe('object');
    expect(soInvoicedJson.properties).toHaveProperty('invoiceId');
    expect(soInvoicedJson.properties).toHaveProperty('totalRevenue');
    expect(soInvoicedJson.required).toContain('invoiceId');

    const allSchemas = getEventPayloadJsonSchema();
    expect(Object.keys(allSchemas).length).toBeGreaterThanOrEqual(
      OUTBOX_EVENT_TYPES.size + 2,
    );
    expect(zodToJsonSchema(getEventPayloadSchema('sales_order.created'))).toHaveProperty(
      'type',
      'object',
    );
  });

  it('accepts nullable state transition fields such as purchase_invoice.status_changed from: null and exports valid JSON Schema', () => {
    const parsed = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'purchase_invoice.status_changed',
      entityId: 'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
      entityType: 'purchase_invoice',
      entityDisplayName: 'PI-2026-001',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        entity: 'purchase_invoice',
        entityId: 'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
        from: null,
        to: 'draft',
        note: null,
      },
    });

    expect(parsed.eventType).toBe('purchase_invoice.status_changed');
    expect(parsed.payload).toMatchObject({
      entity: 'purchase_invoice',
      from: null,
      to: 'draft',
      note: null,
    });

    const jsonSchema = zodToJsonSchema(
      getEventPayloadSchema('purchase_invoice.status_changed'),
    ) as {
      type: string;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(jsonSchema.type).toBe('object');
    expect(jsonSchema.properties.from).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
    });
    expect(jsonSchema.properties.to).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
    });
    expect(jsonSchema.required ?? []).not.toContain('from');
    expect(jsonSchema.required ?? []).not.toContain('to');
  });

  it('accepts lifecycle rule trigger objects across transition events and exports trigger union JSON Schema', () => {
    const trigger = {
      entity: 'shipment',
      id: 'ship-1',
      action: 'dispatched',
    };

    for (const [eventType, entityType, entityId, extra] of [
      [
        'sales_order.auto_status_changed',
        'sales_order',
        'so-1',
        { rule: 'auto-ship-when-fully-shipped' },
      ],
      [
        'sales_invoice.status_changed',
        'sales_invoice',
        'si-1',
        { isAutomated: true, rule: 'auto-transition-sales-invoice-outstanding-amount' },
      ],
      [
        'purchase_invoice.status_changed',
        'purchase_invoice',
        'pi-1',
        { isAutomated: true, rule: 'auto-transition-purchase-invoice-outstanding-amount' },
      ],
      [
        'purchase_order.status_changed',
        'purchase_order',
        'po-1',
        { rule: 'auto-receive-when-fully-received' },
      ],
    ] as const) {
      const parsed = parseWebhookEnvelope({
        eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
        eventType,
        entityId,
        entityType,
        timestamp: '2026-11-29T19:00:00.000Z',
        payload: {
          ...extra,
          trigger,
          from: 'picking',
          to: 'shipped',
          reason: 'Automated lifecycle transition',
        },
      });
      expect(parsed.payload).toMatchObject({ trigger });
    }

    const jsonSchema = zodToJsonSchema(
      getEventPayloadSchema('purchase_order.status_changed'),
    ) as {
      type: string;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(jsonSchema.properties.trigger).toEqual({
      anyOf: [
        { type: 'string' },
        { type: 'object', additionalProperties: {} },
        { type: 'null' },
      ],
    });
    expect(jsonSchema.required ?? []).not.toContain('trigger');
  });

  it('accepts nullable FK fields (customerId, productId, binId) in domain event payloads', () => {
    const invoiced = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'sales_order.sales_invoiced',
      entityId: 'so-1',
      entityType: 'sales_order',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        invoiceId: 'inv-1',
        invoiceNumber: 'SI-001',
        salesOrderId: 'so-1',
        orderNumber: 'SO-001',
        customerId: null,
        customerName: null,
        totalRevenue: '100.00',
        totalTax: '10.00',
        totalAccountsReceivable: '110.00',
        currency: 'USD',
      },
    });
    expect((invoiced.payload as { customerId: string | null }).customerId).toBeNull();

    const creditNote = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'sales_order.credit_note_posted',
      entityId: 'so-1',
      entityType: 'sales_order',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        creditNoteId: 'cn-1',
        creditNoteNumber: 'CN-001',
        salesOrderId: 'so-1',
        orderNumber: 'SO-001',
        customerId: null,
        customerName: null,
        totalCredit: '50.00',
        totalTax: '5.00',
        totalFees: '0.00',
        netCredit: '55.00',
        currency: 'USD',
      },
    });
    expect((creditNote.payload as { customerId: string | null }).customerId).toBeNull();

    const lineAdded = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'sales_order.post_confirmation_line_added',
      entityId: 'so-1',
      entityType: 'sales_order',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        lineId: 'line-1',
        productId: null,
        productName: null,
        quantity: '2',
        pricePerUnit: '25.00',
      },
    });
    expect((lineAdded.payload as { productId: string | null }).productId).toBeNull();

    const pickCancelled = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'warehouse.pick_cancelled',
      entityId: 'pick-1',
      entityType: 'warehouse',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        pickId: 'pick-1',
        salesOrderId: 'so-1',
        productId: 'prod-1',
        binId: null,
      },
    });
    expect((pickCancelled.payload as { binId: string | null }).binId).toBeNull();
  });

  it('validates new lifecycle events (sales_invoice.created, purchase_invoice.created, email.sent, email.failed)', () => {
    expect(
      getEventPayloadSchema('sales_invoice.created').parse({
        invoiceId: 'si-1',
        invoiceNumber: 'SI-2026-001',
        salesOrderId: 'so-1',
        orderNumber: 'SO-2026-001',
        customerId: 'cust-1',
        customerName: 'Acme Pty Ltd',
        totalAmount: '1250.00',
        currency: 'AUD',
      }),
    ).toMatchObject({ invoiceNumber: 'SI-2026-001' });

    expect(
      getEventPayloadSchema('purchase_invoice.created').parse({
        invoiceId: 'pi-1',
        invoiceNumber: 'BILL-2026-001',
        vendorId: 'sup-1',
        vendorName: 'Steel Corp',
        purchaseOrderId: 'po-1',
        totalAmount: '800.00',
        currency: 'AUD',
      }),
    ).toMatchObject({ invoiceNumber: 'BILL-2026-001' });

    expect(
      getEventPayloadSchema('email.sent').parse({
        emailId: 'email-1',
        toAddress: 'buyer@example.com',
        subject: 'Invoice SI-2026-001',
        attachments: ['SI-2026-001.pdf'],
      }),
    ).toMatchObject({ emailId: 'email-1' });

    expect(
      getEventPayloadSchema('email.failed').parse({
        emailId: 'email-2',
        toAddress: 'buyer@example.com',
        subject: 'Invoice SI-2026-002',
        error: 'SMTP Connection Failed',
      }),
    ).toMatchObject({ error: 'SMTP Connection Failed' });

    expect(() => getEventPayloadSchema('sales_invoice.created').parse({})).toThrow();
    expect(() => getEventPayloadSchema('purchase_invoice.created').parse({})).toThrow();
    expect(() => getEventPayloadSchema('email.sent').parse({ emailId: 'e-1' })).toThrow();
    expect(() => getEventPayloadSchema('email.failed').parse({ emailId: 'e-1' })).toThrow();
  });

  it('resolves canonical and legacy webhook event aliases to identical Zod and JSON schemas', () => {
    expect(getEventPayloadSchema('payment.allocated')).toBe(
      getEventPayloadSchema('payment.payment_allocated'),
    );
    expect(getEventPayloadSchema('goods_received.created')).toBe(
      getEventPayloadSchema('warehouse.receipt_created'),
    );
    expect(getEventPayloadSchema('sales_order.invoiced')).toBe(
      getEventPayloadSchema('sales_order.sales_invoiced'),
    );
    expect(getEventPayloadSchema('supplier.expiry_added')).toBe(
      getEventPayloadSchema('supplier.added_expiry'),
    );
    expect(getEventPayloadSchema('work_order_pick.cancelled')).toBe(
      getEventPayloadSchema('work_order_pick.pick_cancelled'),
    );

    const parsedCanonical = parseWebhookEnvelope({
      eventId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      eventType: 'payment.allocated',
      entityId: 'pay-1',
      entityType: 'payment',
      timestamp: '2026-11-29T19:00:00.000Z',
      payload: {
        allocationId: 'alloc-1',
        referenceType: 'sales_invoice',
        referenceId: 'inv-1',
        allocatedAmount: '50.00',
        newOutstandingBalance: '50.00',
      },
    });
    expect(parsedCanonical.payload).toMatchObject({ allocationId: 'alloc-1' });

    expect(getEventPayloadJsonSchema('payment.allocated')).toEqual(
      getEventPayloadJsonSchema('payment.payment_allocated'),
    );
    expect(getEventPayloadJsonSchema('shipment.created')).toEqual(
      getEventPayloadJsonSchema('shipment.shipment_created'),
    );
  });
});
