import {
  customerGroups,
  customers,
  glAccounts,
  glJournalEntries,
  glJournalLines,
  masterDataEvents,
  organizations,
  paymentEntries,
  salesInvoices,
  salesOrders,
  taxPositions,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  ORGANIZATION_STATE,
  PAYMENT_STATE,
  PAYMENT_TYPE,
  SALES_INVOICE_STATE,
  SALES_ORDER_STATE,
} from '@herobm/shared';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { CustomersService } from './customers.service';

import { AppConfigService } from '../settings/app-config.service';
import { CreditAssessmentService } from './credit-assessment.service';

describe('CustomersService', () => {
  const pg = setupPgliteSuite();
  let service: CustomersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: DRIZZLE, useValue: pg.db },
        {
          provide: CreditAssessmentService,
          useValue: {
            assessCreditBatch: jest.fn().mockResolvedValue({}),
            assessCredit: jest.fn().mockResolvedValue({
              glBalance: 0,
              totalInvoiceBalance: 0,
              overdueInvoiceBalance: 0,
              isOverdue: false,
            }),
          },
        },
        {
          provide: AppConfigService,
          useValue: {
            creditLimitBehavior: jest.fn().mockReturnValue('hard'),
          },
        },
      ],
    }).compile();

    service = module.get<CustomersService>(CustomersService);

    // Clean tables
    await pg.db.delete(masterDataEvents);
    await pg.db.delete(customers);
    await pg.db.delete(customerGroups);
    await pg.db.delete(taxPositions);
  });

  describe('findAll', () => {
    it('should return paginated customers', async () => {
      const acts = await pg.db
        .insert(organizations)
        .values([
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Customer A',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Customer B',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
        ])
        .returning();

      await pg.db.insert(customers).values([
        {
          organizationId: acts[0].organizationId,
          customerNumber: 'A1',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        },
        {
          organizationId: acts[1].organizationId,
          customerNumber: 'B1',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        },
      ]);

      const result = await service.findAll();
      expect(result.data).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result).not.toHaveProperty('page');
      expect(result.limit).toBe(50);
    });

    it('should apply search filter (ilike)', async () => {
      const acts = await pg.db
        .insert(organizations)
        .values([
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Acme Corp',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Other Inc',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
        ])
        .returning();

      await pg.db.insert(customers).values([
        {
          organizationId: acts[0].organizationId,
          customerNumber: 'ACME',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        },
        {
          organizationId: acts[1].organizationId,
          customerNumber: 'OTHER',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        },
      ]);

      const result = await service.findAll({ q: 'acme' });
      expect(result.data).toHaveLength(1);
      expect(result.data[0].name).toBe('Acme Corp');
    });

    it('should join with customer groups and tax positions', async () => {
      const [tc] = await pg.db
        .insert(taxPositions)
        .values({
          code: 'GST',
          title: 'GST',
        })
        .returning();

      const [ag] = await pg.db
        .insert(customerGroups)
        .values({
          name: 'VIP',
          groupCode: 'VIP01',
          isOnCreditHold: false,
          stateCode: CUSTOMER_STATE.DRAFT,
        })
        .returning();

      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'VIP Client',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'VIP-001',
        currencyCode: 'AUD',
        customerGroupId: ag.customerGroupId,
        taxPositionId: tc.taxPositionId,
        stateCode: CUSTOMER_STATE.DRAFT,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findAll();
      expect(result.data[0]).toMatchObject({
        customerGroupName: 'VIP',
        gstCategoryName: 'GST',
      });
    });

    it('should exclude archived customers by default', async () => {
      const acts = await pg.db
        .insert(organizations)
        .values([
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Active',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
          {
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Archived',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          },
        ])
        .returning();

      await pg.db.insert(customers).values([
        {
          organizationId: acts[0].organizationId,
          customerNumber: 'ACT',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        },
        {
          organizationId: acts[1].organizationId,
          customerNumber: 'ARC',
          currencyCode: 'USD',
          stateCode: CUSTOMER_STATE.ARCHIVED,
          source: 'app',
          createdBy: 'system',
        },
      ]);

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].name).toBe('Active');

      const resultWithArchived = await service.findAll({
        includeArchived: true,
      });
      expect(resultWithArchived.data).toHaveLength(2);
    });

    it('should resolve isSalesBlocked: true when customer is on manual credit hold', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Hold Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'HOLD-01',
        currencyCode: 'USD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: true,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].isSalesBlocked).toBe(true);
      expect(result.data[0].salesBlockReasons).toContain(
        'customer_credit_hold',
      );
    });

    it('should resolve isSalesBlocked: true when customer group is on credit hold', async () => {
      const [ag] = await pg.db
        .insert(customerGroups)
        .values({
          name: 'Blocked Group',
          groupCode: 'BLK01',
          isOnCreditHold: true,
          stateCode: CUSTOMER_STATE.ACTIVE,
        })
        .returning();

      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Group Hold Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'GHOLD-01',
        currencyCode: 'USD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        customerGroupId: ag.customerGroupId,
        isOnCreditHold: false,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].isSalesBlocked).toBe(true);
      expect(result.data[0].salesBlockReasons).toContain('group_credit_hold');
    });

    it('should resolve isSalesBlocked: false when customer has a valid future override', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Override Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 7);

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'OVR-01',
        currencyCode: 'USD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: true,
        overrideCreditHoldUntil: futureDate,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].isSalesBlocked).toBe(false);
    });

    it('should include customer group early payment discount and stateCode in findAll', async () => {
      const [ag] = await pg.db
        .insert(customerGroups)
        .values({
          name: 'Discounted Group',
          groupCode: 'DISC01',
          earlyPaymentDiscount: '2.5',
          earlyPaymentDiscountDays: 14,
          isOnCreditHold: false,
          stateCode: CUSTOMER_STATE.ACTIVE,
        })
        .returning();

      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Discounted Customer Org',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'DISC-CUST-01',
        currencyCode: 'USD',
        stateCode: CUSTOMER_STATE.ACTIVE,
        customerGroupId: ag.customerGroupId,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].customerGroupEarlyPaymentDiscount).toBe('2.5');
      expect(result.data[0].customerGroupEarlyPaymentDiscountDays).toBe(14);
      expect(result.data[0].customerGroupStateCode).toBe(CUSTOMER_STATE.ACTIVE);
    });
  });

  describe('findOne', () => {
    it('should return customer by UUID with its events', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Main Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'MAIN',
          currencyCode: 'GBP',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(masterDataEvents).values({
        entityType: 'customer',
        entityId: acc.customerId,
        eventType: 'created',
        payload: { created: true },
        actor: 'user',
      });

      const result = await service.findOne(acc.customerId);
      expect(result.name).toBe('Main Customer');
      expect(result.events).toHaveLength(1);
      expect(result.events[0].eventType).toBe('created');
    });

    it('should return customer by sourceId (legacy)', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Legacy Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'LEG1',
        currencyCode: 'USD',
        sourceId: 'ABM-999',
        stateCode: CUSTOMER_STATE.DRAFT,
        source: 'app',
        createdBy: 'system',
      });

      const result = await service.findOne('ABM-999');
      expect(result.name).toBe('Legacy Customer');
    });

    it('should return customerGroupTaxPositionId when customer belongs to a group with a tax position', async () => {
      const [tp] = await pg.db
        .insert(taxPositions)
        .values({
          code: 'GST-POS',
          title: 'GST Tax Position',
        })
        .returning();

      const [ag] = await pg.db
        .insert(customerGroups)
        .values({
          name: 'Group with Tax Position',
          groupCode: 'GRP-TP',
          taxPositionId: tp.taxPositionId,
          isOnCreditHold: false,
          stateCode: CUSTOMER_STATE.ACTIVE,
        })
        .returning();

      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Group Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: true,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'GRP-CUST-1',
          currencyCode: 'AUD',
          customerGroupId: ag.customerGroupId,
          taxPositionId: null,
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const result = await service.findOne(acc.customerId);
      expect(result.customerGroupTaxPositionId).toBe(tp.taxPositionId);
    });

    it('should throw NotFoundException if not found', async () => {
      await expect(service.findOne('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getAgedBalances', () => {
    it('should compute total outstanding, GL balance, discrepancy, and credit metrics', async () => {
      // 1. Seed Customer
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Balance Test Customer',
          headquartersAddressLine1: 'US',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'BAL1',
          currencyCode: 'USD',
          isOnCreditHold: true,
          creditLimit: '5000.00',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const locRes = await pg.db.execute(
        sql`SELECT location_id FROM herobm_core.locations WHERE code = 'MAIN' LIMIT 1`,
      );
      const locId = (locRes as any).rows
        ? (locRes as any).rows[0].location_id
        : (locRes as any)[0].location_id;

      // 2. Seed Sales Order
      const [so] = await pg.db
        .insert(salesOrders)
        .values({
          orderNumber: 'SO-123',
          name: 'Test Order',
          customerId: acc.customerId,
          fulfillmentLocationId: locId,
          currencyCode: 'USD',
          stateCode: SALES_ORDER_STATE.DRAFT,
          baseTotalAmount: '0',
          exchangeRate: '1',
          discrepanciesAcknowledged: false,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      // 3. Seed Sales Invoices (AR)
      // One current invoice (100) and one overdue invoice (300)
      const now = new Date();
      const currentDue = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000); // 10 days future
      const overdueDue = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000); // 40 days past

      await pg.db.insert(salesInvoices).values([
        {
          invoiceNumber: 'INV-1',
          salesOrderId: so.salesOrderId,
          stateCode: SALES_INVOICE_STATE.INVOICED,
          outstandingAmount: '100.00',
          totalAmount: '100.00',
          currencyCode: 'USD',
          dueDate: currentDue,
          exchangeRate: '1',
          baseTotalAmount: '0',
          taxAmount: '0',
          baseOutstandingAmount: '0',
          createdBy: 'system',
        },
        {
          invoiceNumber: 'INV-2',
          salesOrderId: so.salesOrderId,
          stateCode: SALES_INVOICE_STATE.INVOICED,
          outstandingAmount: '300.00',
          totalAmount: '300.00',
          currencyCode: 'USD',
          dueDate: overdueDue,
          exchangeRate: '1',
          baseTotalAmount: '0',
          taxAmount: '0',
          baseOutstandingAmount: '0',
          createdBy: 'system',
        },
      ]);

      // 4. Seed GL Journal (GL)
      // Simulating a GL balance of 350.00 (discrepancy of 50.00 vs the 400.00 in AR)
      const [je] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-1',
          entryDate: new Date().toISOString().split('T')[0],
          sourceType: 'manual',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      const [glAcc] = await pg.db
        .insert(glAccounts)
        .values({
          accountCode: '8888-AR',
          name: 'Test AR',
          accountType: 'asset',
          currencyCode: 'USD',
          isGroup: false,
          isSystem: false,
          isBankAccount: false,
          isActive: true,
        })
        .returning();

      await pg.db.insert(glJournalLines).values({
        journalEntryId: je.journalEntryId,
        glAccountId: glAcc.glAccountId,
        partyType: 'customer',
        partyId: acc.customerId,
        debit: '350.00',
        credit: '0.00',
        foreignDebit: '350.00',
        foreignCredit: '0.00',
        exchangeRate: '1',
        isReconciled: false,
      });

      // 5. Assert getAgedBalances
      const results = await service.getAgedBalances('dueDate');

      expect(results.data).toHaveLength(1);
      const row = results.data[0];
      expect(row.customerName).toBe('Balance Test Customer');
      expect(row.isOnCreditHold).toBe(true);
      expect(row.creditLimit).toBe('5000.00');

      // Totals
      expect(row.totalOutstanding).toBe(400); // 100 + 300
      expect(row.glBalance).toBe(350);
      expect(row.discrepancyAmount).toBe(50); // |400 - 350|

      // Buckets
      expect(row.current).toBe(100);
      expect(row.days31To60).toBe(300); // 40 days past
      expect(row.days1To30).toBe(0);
      expect(row.days61To90).toBe(0);
      expect(row.days90Plus).toBe(0);
    });

    it('should reflect unallocated submitted customer receipts as credit balance with zero GL discrepancy (ADV-242)', async () => {
      const [org] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Unallocated Receipt Customer',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [cust] = await pg.db
        .insert(customers)
        .values({
          organizationId: org.organizationId,
          customerNumber: 'CUST-UNALLOC',
          currencyCode: 'AUD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const [arGl] = await pg.db
        .insert(glAccounts)
        .values({
          accountCode: '8889-AR',
          name: 'Test AR Unalloc',
          accountType: 'asset',
          currencyCode: 'AUD',
          isGroup: false,
          isSystem: false,
          isBankAccount: false,
          isActive: true,
        })
        .returning();

      const [bankGl] = await pg.db
        .insert(glAccounts)
        .values({
          accountCode: '8889-BANK',
          name: 'Test Bank Unalloc',
          accountType: 'asset',
          currencyCode: 'AUD',
          isGroup: false,
          isSystem: false,
          isBankAccount: true,
          isActive: true,
        })
        .returning();

      const [je] = await pg.db
        .insert(glJournalEntries)
        .values({
          entryNumber: 'JE-UNALLOC-1',
          entryDate: new Date().toISOString().split('T')[0],
          sourceType: 'payment_entry',
          isReversed: false,
          createdBy: 'system',
        })
        .returning();

      await pg.db.insert(glJournalLines).values({
        journalEntryId: je.journalEntryId,
        glAccountId: arGl.glAccountId,
        partyType: 'customer',
        partyId: cust.customerId,
        debit: '0.00',
        credit: '500.00',
        foreignDebit: '0.00',
        foreignCredit: '500.00',
        exchangeRate: '1',
        isReconciled: false,
      });

      await pg.db.insert(paymentEntries).values({
        paymentNumber: 'PMT-UNALLOC-1',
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
      });

      const aged = await service.getAgedBalances('dueDate');
      const row = aged.data.find((r) => r.customerId === cust.customerId);
      expect(row).toBeDefined();
      expect(row!.totalOutstanding).toBe(-500);
      expect(row!.current).toBe(-500);
      expect(row!.glBalance).toBe(-500);
      expect(row!.discrepancyAmount).toBe(0);

      // Also verify findAll (uses calculateCustomerBalances)
      const listRes = await service.findAll({});
      const custRow = listRes.data.find(
        (r) => r.customerId === cust.customerId,
      );
      expect(custRow).toBeDefined();
      expect(custRow!.totalOutstanding).toBe(-500);
    });
  });
});
