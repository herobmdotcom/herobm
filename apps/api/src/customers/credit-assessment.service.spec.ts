import {
  customers,
  glAccounts,
  glJournalEntries,
  glJournalLines,
  glSettings,
  locations,
  organizations,
  paymentEntries,
  salesCreditNotes,
  salesInvoices,
  salesOrders,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  ORGANIZATION_STATE,
  PAYMENT_STATE,
  PAYMENT_TYPE,
} from '@herobm/shared';
import { Test, TestingModule } from '@nestjs/testing';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { CreditAssessmentService } from './credit-assessment.service';

describe('CreditAssessmentService', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let service: CreditAssessmentService;
  let testGlAccountId: string;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreditAssessmentService,
        { provide: DRIZZLE, useValue: pg.db },
      ],
    }).compile();

    service = module.get<CreditAssessmentService>(CreditAssessmentService);

    // Seed a standard AR GL Customer
    const [gl] = await pg.db
      .insert(glAccounts)
      .values({
        accountCode: '1200',
        name: 'Customers Receivable',
        accountType: 'asset',
        currencyCode: 'USD',
        isGroup: false,
        isSystem: false,
        isBankAccount: false,
        isActive: true,
      })
      .returning();
    testGlAccountId = gl.glAccountId;
  });

  describe('assessCredit', () => {
    it('should return zero balances if customer is missing', async () => {
      const result = await service.assessCredit(
        '00000000-0000-4000-8000-000000000000',
      );
      expect(result).toEqual({
        totalInvoiceBalance: 0,
        overdueInvoiceBalance: 0,
        totalCreditNoteBalance: 0,
        unallocatedPaymentBalance: 0,
        netOutstandingBalance: 0,
        glBalance: 0,
        isOverdue: false,
      });
    });

    it('should calculate correct balances from invoices, credit notes, and GL', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Test Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'CUST-1',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      // Create GL entry
      const [entry] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-1',
          entryDate: new Date().toISOString(),
          sourceType: 'manual',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(glJournalLines).values([
        {
          journalEntryId: entry.journalEntryId,
          partyId: acc.customerId,
          partyType: 'customer',
          debit: '500',
          credit: '0',
          foreignDebit: '500',
          foreignCredit: '0',
          glAccountId: testGlAccountId,
          exchangeRate: '1',
          isReconciled: false,
        },
        {
          journalEntryId: entry.journalEntryId,
          partyId: acc.customerId,
          partyType: 'customer',
          debit: '0',
          credit: '200',
          foreignDebit: '0',
          foreignCredit: '200',
          glAccountId: testGlAccountId,
          exchangeRate: '1',
          isReconciled: false,
        },
      ]);

      const [loc] = await pg.db
        .insert(locations)
        .values({
          name: 'Main Warehouse',
          code: 'MAIN',
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      // Create Sales Order and Invoices
      const [order] = await pg.db
        .insert(salesOrders)
        .values({
          customerId: acc.customerId,
          orderNumber: 'SO-1',
          currencyCode: 'USD',
          stateCode: 'confirmed',
          baseTotalAmount: '1000',
          fulfillmentLocationId: loc.locationId,
          exchangeRate: '1',
          discrepanciesAcknowledged: false,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);

      await pg.db.insert(salesInvoices).values([
        {
          invoiceNumber: 'INV-1',
          salesOrderId: order.salesOrderId,
          dueDate: yesterday,
          stateCode: 'invoiced',
          totalAmount: '400',
          outstandingAmount: '400',
          currencyCode: 'USD',
          exchangeRate: '1',
          baseTotalAmount: '0',
          taxAmount: '0',
          baseOutstandingAmount: '0',
          createdBy: 'system',
        },
        {
          invoiceNumber: 'INV-2',
          salesOrderId: order.salesOrderId,
          dueDate: tomorrow,
          stateCode: 'invoiced',
          totalAmount: '600',
          outstandingAmount: '600',
          currencyCode: 'USD',
          exchangeRate: '1',
          baseTotalAmount: '0',
          taxAmount: '0',
          baseOutstandingAmount: '0',
          createdBy: 'system',
        },
      ]);

      const result = await service.assessCredit(acc.customerId);
      expect(result.glBalance).toBe(300); // 500 - 200
      expect(result.totalInvoiceBalance).toBe(1000); // 400 + 600
      expect(result.overdueInvoiceBalance).toBe(400); // Only INV-1 is overdue
      expect(result.isOverdue).toBe(true);
      expect(result.totalCreditNoteBalance).toBe(0);
      expect(result.unallocatedPaymentBalance).toBe(0);
      expect(result.netOutstandingBalance).toBe(1000);
    });

    it('should correctly factor sales credit notes into customer net standing (ADV-228)', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Credit Note Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'CUST-CREDIT',
          currencyCode: 'AUD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'abm',
          createdBy: 'system',
        })
        .returning();

      // Customer has a credit balance on GL (credit = 41072.90)
      const [entry] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-OPENING-CREDIT',
          entryDate: new Date().toISOString(),
          sourceType: 'INITIAL_IMPORT',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(glJournalLines).values({
        journalEntryId: entry.journalEntryId,
        partyId: acc.customerId,
        partyType: 'customer',
        debit: '0',
        credit: '41072.90',
        foreignDebit: '0',
        foreignCredit: '41072.90',
        glAccountId: testGlAccountId,
        exchangeRate: '1',
        isReconciled: false,
      });

      // Customer has an open credit note for 41072.90 and 0 open invoices
      await pg.db.insert(salesCreditNotes).values({
        creditNoteNumber: 'SC-1001',
        customerId: acc.customerId,
        totalAmount: '50000.00',
        outstandingAmount: '41072.90',
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: 'partially_paid',
        createdBy: 'system',
      });

      const result = await service.assessCredit(acc.customerId);
      expect(result.totalInvoiceBalance).toBe(0);
      expect(result.overdueInvoiceBalance).toBe(0);
      expect(result.totalCreditNoteBalance).toBe(41072.9);
      expect(result.netOutstandingBalance).toBe(-41072.9);
      expect(result.glBalance).toBe(-41072.9);
      expect(result.isOverdue).toBe(false);

      // Verify batch assessment parity
      const batchResult = await service.assessCreditBatch([acc.customerId]);
      expect(batchResult[acc.customerId]).toBeDefined();
      expect(batchResult[acc.customerId].totalCreditNoteBalance).toBe(41072.9);
      expect(batchResult[acc.customerId].netOutstandingBalance).toBe(-41072.9);
      expect(batchResult[acc.customerId].glBalance).toBe(-41072.9);
    });

    it('should include unallocated submitted customer receipts and net refunds in credit standing (ADV-242)', async () => {
      const [org] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Prepayment Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [cust] = await pg.db
        .insert(customers)
        .values({
          organizationId: org.organizationId,
          customerNumber: 'CUST-PREPAY',
          currencyCode: 'AUD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const [bankGl] = await pg.db
        .insert(glAccounts)
        .values({
          accountCode: '1000',
          name: 'Operating Bank',
          accountType: 'asset',
          currencyCode: 'AUD',
          isGroup: false,
          isSystem: false,
          isBankAccount: true,
          isActive: true,
        })
        .returning();

      // Post GL credit of 400.00 (500 receipt - 100 refund) to customer AR
      const [entry] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-PREPAY',
          entryDate: new Date().toISOString().split('T')[0],
          sourceType: 'payment_entry',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(glJournalLines).values({
        journalEntryId: entry.journalEntryId,
        partyId: cust.customerId,
        partyType: 'customer',
        debit: '0',
        credit: '400.00',
        foreignDebit: '0',
        foreignCredit: '400.00',
        glAccountId: testGlAccountId,
        exchangeRate: '1',
        isReconciled: false,
      });

      // Insert submitted unallocated receipt (500), submitted unallocated refund (100), and draft receipt (999 - must be ignored)
      await pg.db.insert(paymentEntries).values([
        {
          paymentNumber: 'PMT-ADV242-1',
          paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
          partyId: cust.customerId,
          paymentDate: new Date(),
          modeOfPayment: 'Wire',
          totalAmount: '500.00',
          unallocatedAmount: '500.00',
          baseTotalAmount: '500.00',
          baseUnallocatedAmount: '500.00',
          glAccountBank: bankGl.glAccountId,
          stateCode: PAYMENT_STATE.SUBMITTED,
          currencyCode: 'AUD',
          exchangeRate: '1',
          createdBy: 'system',
        },
        {
          paymentNumber: 'PMT-ADV242-2',
          paymentType: PAYMENT_TYPE.CUSTOMER_REFUND,
          partyId: cust.customerId,
          paymentDate: new Date(),
          modeOfPayment: 'Wire',
          totalAmount: '100.00',
          unallocatedAmount: '100.00',
          baseTotalAmount: '100.00',
          baseUnallocatedAmount: '100.00',
          glAccountBank: bankGl.glAccountId,
          stateCode: PAYMENT_STATE.SUBMITTED,
          currencyCode: 'AUD',
          exchangeRate: '1',
          createdBy: 'system',
        },
        {
          paymentNumber: 'PMT-ADV242-DRAFT',
          paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
          partyId: cust.customerId,
          paymentDate: new Date(),
          modeOfPayment: 'Wire',
          totalAmount: '999.00',
          unallocatedAmount: '999.00',
          baseTotalAmount: '999.00',
          baseUnallocatedAmount: '999.00',
          glAccountBank: bankGl.glAccountId,
          stateCode: PAYMENT_STATE.DRAFT,
          currencyCode: 'AUD',
          exchangeRate: '1',
          createdBy: 'system',
        },
      ]);

      const result = await service.assessCredit(cust.customerId);
      expect(result.totalInvoiceBalance).toBe(0);
      expect(result.unallocatedPaymentBalance).toBe(400);
      expect(result.netOutstandingBalance).toBe(-400);
      expect(result.glBalance).toBe(-400);

      const batchResult = await service.assessCreditBatch([cust.customerId]);
      expect(batchResult[cust.customerId].unallocatedPaymentBalance).toBe(400);
      expect(batchResult[cust.customerId].netOutstandingBalance).toBe(-400);
      expect(batchResult[cust.customerId].glBalance).toBe(-400);
    });

    it('should evaluate GL balance in customer currency for foreign-currency customers (ADV-244)', async () => {
      await pg.db.insert(glSettings).values({
        baseCurrency: 'AUD',
        fiscalYearStartMonth: 7,
        bankMatchDateToleranceDays: 5,
        revenueRoutingPrecedence: 'customer_first',
        expenseRoutingPrecedence: 'supplier_first',
        supportedBatchPaymentFormats: ['aba'],
      });

      const [org] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Hotel Oberon EUR',
          headquartersAddressLine1: 'DE',
          isTaxRegistered: false,
        })
        .returning();

      const [cust] = await pg.db
        .insert(customers)
        .values({
          organizationId: org.organizationId,
          customerNumber: 'CUST-EUR-217',
          currencyCode: 'EUR',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'abm',
          createdBy: 'system',
        })
        .returning();

      const [loc] = await pg.db
        .insert(locations)
        .values({
          name: 'EUR Warehouse',
          code: 'EUR-WH',
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const [order] = await pg.db
        .insert(salesOrders)
        .values({
          customerId: cust.customerId,
          orderNumber: 'SO-EUR-1',
          currencyCode: 'EUR',
          stateCode: 'confirmed',
          baseTotalAmount: '715.73',
          fulfillmentLocationId: loc.locationId,
          exchangeRate: '1.40626',
          discrepanciesAcknowledged: false,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(salesInvoices).values({
        invoiceNumber: 'INV-EUR-1',
        salesOrderId: order.salesOrderId,
        customerId: cust.customerId,
        dueDate: new Date(),
        stateCode: 'invoiced',
        totalAmount: '508.96',
        outstandingAmount: '508.96',
        baseTotalAmount: '715.73',
        baseOutstandingAmount: '715.73',
        taxAmount: '0',
        currencyCode: 'EUR',
        exchangeRate: '1.40626',
        createdBy: 'system',
      });

      const [entry] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-EUR-1',
          entryDate: new Date().toISOString().split('T')[0],
          sourceType: 'INITIAL_IMPORT',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      // Base currency (AUD) = 715.73, Customer currency (EUR) = 508.96
      await pg.db.insert(glJournalLines).values({
        journalEntryId: entry.journalEntryId,
        partyId: cust.customerId,
        partyType: 'customer',
        debit: '715.73',
        credit: '0',
        foreignDebit: '508.96',
        foreignCredit: '0',
        foreignCurrencyCode: 'EUR',
        glAccountId: testGlAccountId,
        exchangeRate: '1.40626',
        isReconciled: false,
      });

      const result = await service.assessCredit(cust.customerId);
      expect(result.netOutstandingBalance).toBe(508.96);
      expect(result.glBalance).toBe(508.96);

      const batch = await service.assessCreditBatch([cust.customerId]);
      expect(batch[cust.customerId].netOutstandingBalance).toBe(508.96);
      expect(batch[cust.customerId].glBalance).toBe(508.96);
    });
  });
});
