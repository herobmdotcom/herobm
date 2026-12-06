import {
  customerGroupPdfHooks,
  customerGroups,
  customers,
  glAccounts,
  locations,
  organizations,
  paymentEntries,
  pdfTemplates,
  projects,
  purchaseDebitNotes,
  purchaseOrderReturns,
  purchaseOrders,
  salesCreditNotes,
  salesInvoices,
  salesOrderReturns,
  salesOrders,
  supplierGroupPdfHooks,
  supplierGroups,
  suppliers,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  DATA_SOURCE_CONTEXT,
  ORGANIZATION_STATE,
  PAYMENT_STATE,
  PAYMENT_TYPE,
  PROJECT_BILLING_TYPE,
  PROJECT_STATE,
  PURCHASE_DEBIT_NOTE_STATE,
  PURCHASE_ORDER_STATE,
  PURCHASE_RETURN_STATE,
  RETURN_STATE,
  SALES_CREDIT_NOTE_STATE,
  SALES_INVOICE_STATE,
  SALES_ORDER_STATE,
  SUPPLIER_STATE,
} from '@herobm/shared';
import { Test, TestingModule } from '@nestjs/testing';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { HookPartyResolverService } from './hook-party-resolver.service';

describe('HookPartyResolverService', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let resolver: HookPartyResolverService;

  const CUST_TMPL_ID = '00000000-0000-4000-8000-000000000201';
  const SUP_TMPL_ID = '00000000-0000-4000-8000-000000000202';

  let customerGroupId: string;
  let supplierGroupId: string;
  let customerId: string;
  let ungroupedCustomerId: string;
  let supplierId: string;
  let locationId: string;
  let bankAccountId: string;

  beforeEach(async () => {
    await pg.db.delete(customerGroupPdfHooks);
    await pg.db.delete(supplierGroupPdfHooks);
    await pg.db.delete(pdfTemplates);
    await pg.db.delete(paymentEntries);
    await pg.db.delete(salesCreditNotes);
    await pg.db.delete(salesOrderReturns);
    await pg.db.delete(salesInvoices);
    await pg.db.delete(salesOrders);
    await pg.db.delete(projects);
    await pg.db.delete(purchaseDebitNotes);
    await pg.db.delete(purchaseOrderReturns);
    await pg.db.delete(purchaseOrders);
    await pg.db.delete(customers);
    await pg.db.delete(suppliers);
    await pg.db.delete(customerGroups);
    await pg.db.delete(supplierGroups);
    await pg.db.delete(organizations);
    await pg.db.delete(locations);
    await pg.db.delete(glAccounts);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HookPartyResolverService,
        { provide: DRIZZLE, useValue: pg.db },
      ],
    }).compile();

    resolver = module.get<HookPartyResolverService>(HookPartyResolverService);

    await pg.db.insert(pdfTemplates).values([
      {
        id: CUST_TMPL_ID,
        slug: 'cust-override-tmpl',
        name: 'Customer Override',
        template: 'cust',
      },
      {
        id: SUP_TMPL_ID,
        slug: 'sup-override-tmpl',
        name: 'Supplier Override',
        template: 'sup',
      },
    ]);

    const [cg] = await pg.db
      .insert(customerGroups)
      .values({
        groupCode: 'EXP',
        name: 'Export',
        isOnCreditHold: false,
        stateCode: CUSTOMER_STATE.ACTIVE,
      })
      .returning();
    customerGroupId = cg.customerGroupId;

    const [sg] = await pg.db
      .insert(supplierGroups)
      .values({
        groupCode: 'IMP',
        name: 'Import',
        isPurchasingBlocked: false,
        isPaymentBlocked: false,
      })
      .returning();
    supplierGroupId = sg.supplierGroupId;

    const [org] = await pg.db
      .insert(organizations)
      .values({
        name: 'Shared Org',
        stateCode: ORGANIZATION_STATE.ACTIVE,
        isTaxRegistered: true,
      })
      .returning();

    const [cust] = await pg.db
      .insert(customers)
      .values({
        organizationId: org.organizationId,
        customerNumber: 'CUST-1',
        customerGroupId,
        currencyCode: 'AUD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: false,
        source: 'test',
      })
      .returning();
    customerId = cust.customerId;

    const [ungroupedCust] = await pg.db
      .insert(customers)
      .values({
        organizationId: org.organizationId,
        customerNumber: 'CUST-NO-GRP',
        customerGroupId: null,
        currencyCode: 'AUD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: false,
        source: 'test',
      })
      .returning();
    ungroupedCustomerId = ungroupedCust.customerId;

    const [sup] = await pg.db
      .insert(suppliers)
      .values({
        organizationId: org.organizationId,
        vendorNumber: 'SUP-1',
        supplierGroupId,
        currencyCode: 'USD',
        stateCode: SUPPLIER_STATE.ACTIVE,
        isPurchasingBlocked: false,
        isPaymentBlocked: false,
        source: 'test',
      })
      .returning();
    supplierId = sup.vendorId;

    const [loc] = await pg.db
      .insert(locations)
      .values({ code: 'MAIN', name: 'Main', source: 'test' })
      .returning();
    locationId = loc.locationId;

    const [bank] = await pg.db
      .insert(glAccounts)
      .values({
        accountCode: '1100',
        name: 'Bank',
        accountType: 'asset',
        reportCategory: 'cash_and_bank',
        isGroup: false,
        isSystem: false,
        isBankAccount: true,
        currencyCode: 'AUD',
        isActive: true,
      })
      .returning();
    bankAccountId = bank.glAccountId;
  });

  it('gracefully returns null for non-UUID recordIds and unknown contexts', async () => {
    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-invoice',
        DATA_SOURCE_CONTEXT.SALES_INVOICE,
        'not-a-uuid',
      ),
    ).toBeNull();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'picking-slip',
        DATA_SOURCE_CONTEXT.PICKING_SLIP,
        customerId,
      ),
    ).toBeNull();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'customer-statement',
        DATA_SOURCE_CONTEXT.CUSTOMER_STATEMENT,
        ungroupedCustomerId,
      ),
    ).toBeNull();
  });

  it('resolves sales-order context (quote / confirmation / pro-forma)', async () => {
    await pg.db.insert(customerGroupPdfHooks).values({
      customerGroupId,
      hookSlug: 'sales-order-quote',
      reportId: CUST_TMPL_ID,
    });

    const [so] = await pg.db
      .insert(salesOrders)
      .values({
        orderNumber: 'SO-100',
        customerId,
        fulfillmentLocationId: locationId,
        stateCode: SALES_ORDER_STATE.DRAFT,
        currencyCode: 'AUD',
        exchangeRate: '1',
        discrepanciesAcknowledged: false,
        source: 'test',
      })
      .returning();

    const resolved = await resolver.resolveGroupOverrideReportId(
      'sales-order-quote',
      DATA_SOURCE_CONTEXT.SALES_ORDER,
      so.salesOrderId,
    );
    expect(resolved).toBe(CUST_TMPL_ID);
  });

  it('resolves sales-invoice fallbacks via salesOrderId, projectId, and direct salesOrderId recordId', async () => {
    await pg.db.insert(customerGroupPdfHooks).values({
      customerGroupId,
      hookSlug: 'sales-invoice',
      reportId: CUST_TMPL_ID,
    });

    const [so] = await pg.db
      .insert(salesOrders)
      .values({
        orderNumber: 'SO-INV-1',
        customerId,
        fulfillmentLocationId: locationId,
        stateCode: SALES_ORDER_STATE.CONFIRMED,
        currencyCode: 'AUD',
        exchangeRate: '1',
        discrepanciesAcknowledged: false,
        source: 'test',
      })
      .returning();

    // 1. Invoice with customerId = null, linked via salesOrderId
    const [soInv] = await pg.db
      .insert(salesInvoices)
      .values({
        invoiceNumber: 'INV-SO-1',
        salesOrderId: so.salesOrderId,
        customerId: null,
        totalAmount: '50.00',
        outstandingAmount: '50.00',
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: SALES_INVOICE_STATE.INVOICED,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-invoice',
        DATA_SOURCE_CONTEXT.SALES_INVOICE,
        soInv.invoiceId,
      ),
    ).toBe(CUST_TMPL_ID);

    // 2. Invoice with customerId = null & salesOrderId = null, linked via projectId
    const [proj] = await pg.db
      .insert(projects)
      .values({
        projectNumber: 'PRJ-1',
        name: 'Export Project',
        customerId,
        stateCode: PROJECT_STATE.ACTIVE,
        billingType: PROJECT_BILLING_TYPE.FIXED_PRICE,
        currencyCode: 'AUD',
      })
      .returning();

    const [projInv] = await pg.db
      .insert(salesInvoices)
      .values({
        invoiceNumber: 'INV-PRJ-1',
        projectId: proj.projectId,
        customerId: null,
        totalAmount: '200.00',
        outstandingAmount: '200.00',
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: SALES_INVOICE_STATE.INVOICED,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-invoice',
        DATA_SOURCE_CONTEXT.SALES_INVOICE,
        projInv.invoiceId,
      ),
    ).toBe(CUST_TMPL_ID);

    // 3. Fallback when running sales-invoice hook directly with a salesOrderId
    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-invoice',
        DATA_SOURCE_CONTEXT.SALES_INVOICE,
        so.salesOrderId,
      ),
    ).toBe(CUST_TMPL_ID);
  });

  it('resolves sales-return via salesOrderReturns and standalone salesCreditNotes fallback', async () => {
    await pg.db.insert(customerGroupPdfHooks).values({
      customerGroupId,
      hookSlug: 'sales-return-credit',
      reportId: CUST_TMPL_ID,
    });

    const [so] = await pg.db
      .insert(salesOrders)
      .values({
        orderNumber: 'SO-RET-1',
        customerId,
        fulfillmentLocationId: locationId,
        stateCode: SALES_ORDER_STATE.SHIPPED,
        currencyCode: 'AUD',
        exchangeRate: '1',
        discrepanciesAcknowledged: false,
        source: 'test',
      })
      .returning();

    const [ret] = await pg.db
      .insert(salesOrderReturns)
      .values({
        returnNumber: 'RET-1',
        salesOrderId: so.salesOrderId,
        stateCode: RETURN_STATE.DRAFT,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-return-credit',
        DATA_SOURCE_CONTEXT.SALES_RETURN,
        ret.returnId,
      ),
    ).toBe(CUST_TMPL_ID);

    // Standalone credit note fallback
    const [cn] = await pg.db
      .insert(salesCreditNotes)
      .values({
        creditNoteNumber: 'CN-1',
        customerId,
        totalAmount: '25.00',
        outstandingAmount: '25.00',
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: SALES_CREDIT_NOTE_STATE.POSTED,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'sales-return-credit',
        DATA_SOURCE_CONTEXT.SALES_RETURN,
        cn.creditNoteId,
      ),
    ).toBe(CUST_TMPL_ID);
  });

  it('resolves customer-statement and customer-overdue-notice directly from customerId', async () => {
    await pg.db.insert(customerGroupPdfHooks).values([
      {
        customerGroupId,
        hookSlug: 'customer-statement',
        reportId: CUST_TMPL_ID,
      },
      {
        customerGroupId,
        hookSlug: 'customer-overdue-notice',
        reportId: CUST_TMPL_ID,
      },
    ]);

    expect(
      await resolver.resolveGroupOverrideReportId(
        'customer-statement',
        DATA_SOURCE_CONTEXT.CUSTOMER_STATEMENT,
        customerId,
      ),
    ).toBe(CUST_TMPL_ID);

    expect(
      await resolver.resolveGroupOverrideReportId(
        'customer-overdue-notice',
        DATA_SOURCE_CONTEXT.CUSTOMER_OVERDUE_NOTICE,
        customerId,
      ),
    ).toBe(CUST_TMPL_ID);
  });

  it('resolves customer-payment-receipt and handles nullable partyId on split payments', async () => {
    await pg.db.insert(customerGroupPdfHooks).values({
      customerGroupId,
      hookSlug: 'customer-payment-receipt',
      reportId: CUST_TMPL_ID,
    });

    const [custPay] = await pg.db
      .insert(paymentEntries)
      .values({
        paymentNumber: 'PAY-CUST-1',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        partyId: customerId,
        paymentDate: new Date(),
        modeOfPayment: 'Wire',
        totalAmount: '100.00',
        unallocatedAmount: '0.00',
        glAccountBank: bankAccountId,
        stateCode: PAYMENT_STATE.SUBMITTED,
        currencyCode: 'AUD',
        exchangeRate: '1',
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'customer-payment-receipt',
        DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
        custPay.paymentId,
      ),
    ).toBe(CUST_TMPL_ID);

    const [splitPay] = await pg.db
      .insert(paymentEntries)
      .values({
        paymentNumber: 'PAY-SPLIT-1',
        paymentType: PAYMENT_TYPE.DIRECT_RECEIPT,
        partyId: null,
        paymentDate: new Date(),
        modeOfPayment: 'Wire',
        totalAmount: '50.00',
        unallocatedAmount: '0.00',
        glAccountBank: bankAccountId,
        stateCode: PAYMENT_STATE.SUBMITTED,
        currencyCode: 'AUD',
        exchangeRate: '1',
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'customer-payment-receipt',
        DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
        splitPay.paymentId,
      ),
    ).toBeNull();
  });

  it('resolves purchase-return, purchase-debit-note, and supplier-remittance-advice', async () => {
    await pg.db.insert(supplierGroupPdfHooks).values([
      {
        supplierGroupId,
        hookSlug: 'purchase-return',
        reportId: SUP_TMPL_ID,
      },
      {
        supplierGroupId,
        hookSlug: 'purchase-debit-note',
        reportId: SUP_TMPL_ID,
      },
      {
        supplierGroupId,
        hookSlug: 'supplier-remittance-advice',
        reportId: SUP_TMPL_ID,
      },
    ]);

    const [po] = await pg.db
      .insert(purchaseOrders)
      .values({
        orderNumber: 'PO-RET-1',
        vendorId: supplierId,
        deliveryLocationId: locationId,
        stateCode: PURCHASE_ORDER_STATE.RECEIVED,
        currencyCode: 'USD',
        exchangeRate: '1',
      })
      .returning();

    const [poRet] = await pg.db
      .insert(purchaseOrderReturns)
      .values({
        returnNumber: 'PRET-1',
        purchaseOrderId: po.purchaseOrderId,
        stateCode: PURCHASE_RETURN_STATE.DRAFT,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'purchase-return',
        DATA_SOURCE_CONTEXT.PURCHASE_RETURN,
        poRet.returnId,
      ),
    ).toBe(SUP_TMPL_ID);

    const [dn] = await pg.db
      .insert(purchaseDebitNotes)
      .values({
        debitNoteNumber: 'DN-1',
        vendorId: supplierId,
        totalAmount: '75.00',
        outstandingAmount: '75.00',
        currencyCode: 'USD',
        exchangeRate: '1',
        stateCode: PURCHASE_DEBIT_NOTE_STATE.POSTED,
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'purchase-debit-note',
        DATA_SOURCE_CONTEXT.PURCHASE_DEBIT_NOTE,
        dn.debitNoteId,
      ),
    ).toBe(SUP_TMPL_ID);

    const [supPay] = await pg.db
      .insert(paymentEntries)
      .values({
        paymentNumber: 'PAY-SUP-1',
        paymentType: PAYMENT_TYPE.SUPPLIER_PAYMENT,
        partyId: supplierId,
        paymentDate: new Date(),
        modeOfPayment: 'Wire',
        totalAmount: '300.00',
        unallocatedAmount: '0.00',
        glAccountBank: bankAccountId,
        stateCode: PAYMENT_STATE.SUBMITTED,
        currencyCode: 'USD',
        exchangeRate: '1',
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'supplier-remittance-advice',
        DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE,
        supPay.paymentId,
      ),
    ).toBe(SUP_TMPL_ID);

    const [splitSupPay] = await pg.db
      .insert(paymentEntries)
      .values({
        paymentNumber: 'PAY-SUP-SPLIT-1',
        paymentType: PAYMENT_TYPE.DIRECT_PAYMENT,
        partyId: null,
        paymentDate: new Date(),
        modeOfPayment: 'Wire',
        totalAmount: '50.00',
        unallocatedAmount: '0.00',
        glAccountBank: bankAccountId,
        stateCode: PAYMENT_STATE.SUBMITTED,
        currencyCode: 'USD',
        exchangeRate: '1',
      })
      .returning();

    expect(
      await resolver.resolveGroupOverrideReportId(
        'supplier-remittance-advice',
        DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE,
        splitSupPay.paymentId,
      ),
    ).toBeNull();
  });
});
