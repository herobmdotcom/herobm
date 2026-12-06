import 'reflect-metadata';
import {
  bankStatementLines,
  bins,
  customers,
  emailOutbox,
  glAccounts,
  goodsReceived,
  goodsReceivedLines,
  inventoryEntries,
  inventoryLedger,
  locations,
  organizations,
  products,
  projects,
  purchaseDebitNotes,
  purchaseOrderReturns,
  purchaseOrders,
  salesInvoices,
  salesInvoiceLines,
  salesOrderLineItems,
  salesOrderReturnLines,
  salesOrderReturns,
  salesOrders,
  salesOrderShipmentLines,
  salesOrderShipments,
  suppliers,
  transferOrders,
  uomDictionary,
  workOrders,
  zones,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  MATCH_STATUS,
  ORGANIZATION_STATE,
  PRODUCT_STATE,
  PROJECT_STATE,
  PUTAWAY_STATUS,
  SUPPLIER_STATE,
  TRANSFER_ORDER_STATE,
  WORK_ORDER_STATE,
} from '@herobm/shared';
import {
  BadRequestException,
  Controller,
  Get,
  INestApplication,
  Query,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import * as http from 'http';
import { PassThrough } from 'stream';
import { SkipCasbin } from '../auth/casbin.guard';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { requestIdMiddleware } from './middleware/request-id.middleware';
import { createGlobalValidationPipe } from './pipes/api-validation.pipe';
import { DataSourcesRegistry } from '../data-sources/data-sources.registry';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { EmailService } from '../email/email.service';
import { BankStatementService } from '../gl/bank-statement.service';
import { GlService } from '../gl/gl.service';
import { GoodsReceivedCoreService } from '../goods-received/goods-received-core.service';
import { InventoryQueryService } from '../inventory/inventory-query.service';
import { UomService } from '../inventory/uom.service';
import { SalesCreditNoteService } from '../invoices/sales-credit-note.service';
import { WorkOrdersQueryService } from '../manufacturing/work-orders-query.service';
import { InventoryMovementService } from '../inventory/inventory-movement.service';
import { GlobalReturnsController } from '../orders/global-returns.controller';
import { OrdersService } from '../orders/orders.service';
import { ReturnsWriteService } from '../orders/returns-write.service';
import { ShipmentsCoreService } from '../orders/shipments/shipments-core.service';
import { TransfersCoreService } from '../orders/transfers/transfers-core.service';
import { ProjectQueryDto } from '../projects/dto';
import { ProjectsService } from '../projects/projects.service';
import { PurchaseDebitNotesService } from '../purchase-debit-notes/purchase-debit-notes.service';
import { PurchaseOrdersQueryService } from '../purchase-orders/purchase-orders-query.service';
import { PurchaseOrdersWriteService } from '../purchase-orders/purchase-orders-write.service';
import { PurchaseReturnsService } from '../purchase-orders/purchase-returns.service';
import { AppConfigService } from '../settings/app-config.service';
import { TaxCategoriesService } from '../tax/tax-categories.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { BasePaginationQuery } from './pagination.dto';
import { parseCursorPagination, parseOffsetPagination } from './pagination';
import { validationExceptionFactory } from './validation-exception.factory';

describe('ADV-296 Pagination Contract & Validation Unit Tests', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    exceptionFactory: validationExceptionFactory,
  });

  it('rejects ?page=2, ?page=0, and ?page=NaN on cursor endpoints with OFFSET_PAGINATION_UNSUPPORTED while allowing ?page=1 and omitted page', async () => {
    const transformedPage2 = (await pipe.transform(
      { page: '2', limit: '10' },
      { type: 'query', metatype: BasePaginationQuery },
    )) as BasePaginationQuery;

    expect(transformedPage2.page).toBe(2);

    try {
      parseCursorPagination(transformedPage2);
      fail('Expected BadRequestException');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).getResponse()).toMatchObject({
        code: 'OFFSET_PAGINATION_UNSUPPORTED',
      });
    }

    expect(() => parseCursorPagination({ page: 0 })).toThrow(
      BadRequestException,
    );
    expect(() => parseCursorPagination({ page: Number.NaN })).toThrow(
      BadRequestException,
    );

    const parsedPage1 = parseCursorPagination({ page: 1, limit: 25 });
    expect(parsedPage1).toMatchObject({ limit: 25 });
    expect(parsedPage1).not.toHaveProperty('page');
    expect(parsedPage1).not.toHaveProperty('offset');

    expect(parseCursorPagination(undefined)).toMatchObject({ limit: 50 });
  });

  it('allows ?page=2 on explicit offset endpoints via parseOffsetPagination', () => {
    expect(parseOffsetPagination({ page: 2, limit: 25 })).toMatchObject({
      page: 2,
      limit: 25,
      offset: 25,
    });
  });

  it('rejects limit=0, limit=5000, direction=sideways, and sortDirection=up via ValidationPipe', async () => {
    await expect(
      pipe.transform(
        { limit: '0' },
        { type: 'query', metatype: BasePaginationQuery },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { limit: '5000' },
        { type: 'query', metatype: BasePaginationQuery },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { direction: 'sideways' },
        { type: 'query', metatype: BasePaginationQuery },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        { sortDirection: 'up' },
        { type: 'query', metatype: BasePaginationQuery },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps projectId and opportunityId completely independent and resolves supplierId ?? vendorId', () => {
    const onlyProject = parseCursorPagination({ projectId: 'proj-123' });
    expect(onlyProject.projectId).toBe('proj-123');
    expect(onlyProject.opportunityId).toBeUndefined();

    const onlyOpportunity = parseCursorPagination({
      opportunityId: 'opp-456',
    });
    expect(onlyOpportunity.opportunityId).toBe('opp-456');
    expect(onlyOpportunity.projectId).toBeUndefined();

    expect(
      parseCursorPagination({ supplierId: 'sup-1', vendorId: 'ven-2' })
        .supplierId,
    ).toBe('sup-1');
    expect(parseCursorPagination({ vendorId: 'ven-2' }).supplierId).toBe(
      'ven-2',
    );
  });

  it('rejects non-base64 / malformed JSON cursor strings in parseCursorPagination with INVALID_CURSOR', () => {
    for (const bad of [
      '!!!not-base64!!!',
      '   ',
      Buffer.from('123').toString('base64'),
      Buffer.from('["a"]').toString('base64'),
      'e30=garbage',
    ]) {
      try {
        parseCursorPagination({ cursor: bad });
        fail(`Expected BadRequestException for cursor "${bad}"`);
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect((err as BadRequestException).getResponse()).toMatchObject({
          code: 'INVALID_CURSOR',
        });
      }
    }

    expect(parseCursorPagination({ cursor: '' }).cursor).toBeNull();
  });

  it('preserves state, stateCode, and status on ProjectQueryDto through ValidationPipe', async () => {
    const withState = (await pipe.transform(
      { state: PROJECT_STATE.DRAFT },
      { type: 'query', metatype: ProjectQueryDto },
    )) as ProjectQueryDto;
    expect(withState.state).toBe(PROJECT_STATE.DRAFT);

    const withStateCode = (await pipe.transform(
      { stateCode: PROJECT_STATE.ACTIVE },
      { type: 'query', metatype: ProjectQueryDto },
    )) as ProjectQueryDto;
    expect(withStateCode.stateCode).toBe(PROJECT_STATE.ACTIVE);

    const withStatus = (await pipe.transform(
      { status: PROJECT_STATE.CLOSED },
      { type: 'query', metatype: ProjectQueryDto },
    )) as ProjectQueryDto;
    expect(withStatus.status).toBe(PROJECT_STATE.CLOSED);
  });
});

describe('ADV-296 Operational List Cursor Pagination & GlobalReturns SQL Pushdown (PGlite)', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });

  const ORG_ID = '10000000-0000-4000-8000-000000000001';
  const CUST_ID = '10000000-0000-4000-8000-000000000002';
  const SUP_ID = '10000000-0000-4000-8000-000000000003';
  const LOC_ID = '10000000-0000-4000-8000-000000000004';
  const PROD_ID = '10000000-0000-4000-8000-000000000005';
  const GL_ACCT_ID = '10000000-0000-4000-8000-000000000006';
  const ZONE_ID = '10000000-0000-4000-8000-000000000007';
  const BIN_ID = '10000000-0000-4000-8000-000000000008';

  let emailService: EmailService;
  let bankStatementService: BankStatementService;
  let workOrdersQueryService: WorkOrdersQueryService;
  let inventoryQueryService: InventoryQueryService;
  let purchaseReturnsService: PurchaseReturnsService;
  let purchaseDebitNotesService: PurchaseDebitNotesService;
  let shipmentsCoreService: ShipmentsCoreService;
  let returnsWriteService: ReturnsWriteService;
  let globalReturnsController: GlobalReturnsController;
  let goodsReceivedCoreService: GoodsReceivedCoreService;
  let ordersService: OrdersService;
  let transfersCoreService: TransfersCoreService;
  let purchaseOrdersQueryService: PurchaseOrdersQueryService;
  let projectsService: ProjectsService;
  let mockCalculateReturnCreditTotal: jest.Mock;

  beforeEach(async () => {
    mockCalculateReturnCreditTotal = jest.fn();

    const mockAppConfig = {
      valuationMethod: () => 'weighted_average',
      inventoryAccountingMode: () => 'perpetual',
      defaultInventoryAccountId: () => 'inv-1',
      defaultGrniAccountId: () => 'grni-1',
      defaultCogsAccountId: () => 'cogs-1',
      defaultShrinkageAccountId: () => 'shr-1',
      defaultPpvAccountId: () => 'ppv-1',
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [GlobalReturnsController],
      providers: [
        EmailService,
        BankStatementService,
        WorkOrdersQueryService,
        InventoryQueryService,
        PurchaseReturnsService,
        PurchaseDebitNotesService,
        ShipmentsCoreService,
        ReturnsWriteService,
        GoodsReceivedCoreService,
        OrdersService,
        TransfersCoreService,
        PurchaseOrdersQueryService,
        ProjectsService,
        { provide: DRIZZLE, useValue: pg.db },
        { provide: DataSourcesRegistry, useValue: { register: jest.fn() } },
        { provide: AppConfigService, useValue: mockAppConfig },
        {
          provide: GlService,
          useValue: {
            getSettings: jest.fn().mockResolvedValue(null),
            postJournalEntry: jest.fn(),
          },
        },
        { provide: UomService, useValue: {} },
        { provide: TaxCategoriesService, useValue: { getById: jest.fn() } },
        { provide: PurchaseOrdersWriteService, useValue: {} },
        {
          provide: SalesCreditNoteService,
          useValue: {
            calculateReturnCreditTotal: mockCalculateReturnCreditTotal,
          },
        },
        {
          provide: InventoryMovementService,
          useValue: {},
        },
      ],
    })
      .overrideProvider(PurchaseReturnsService)
      .useFactory({
        factory: () =>
          new PurchaseReturnsService(
            pg.db as never,
            mockAppConfig as never,
            { postJournalEntry: jest.fn() } as never,
            {} as never,
            {} as never,
          ),
      })
      .overrideProvider(ReturnsWriteService)
      .useFactory({
        factory: () =>
          new ReturnsWriteService(
            pg.db as never,
            { postJournalEntry: jest.fn() } as never,
            mockAppConfig as never,
            {
              calculateReturnCreditTotal: mockCalculateReturnCreditTotal,
            } as never,
            {} as never,
          ),
      })
      .compile();

    emailService = module.get(EmailService);
    bankStatementService = module.get(BankStatementService);
    workOrdersQueryService = module.get(WorkOrdersQueryService);
    inventoryQueryService = module.get(InventoryQueryService);
    purchaseReturnsService = module.get(PurchaseReturnsService);
    purchaseDebitNotesService = module.get(PurchaseDebitNotesService);
    shipmentsCoreService = module.get(ShipmentsCoreService);
    returnsWriteService = module.get(ReturnsWriteService);
    globalReturnsController = module.get(GlobalReturnsController);
    goodsReceivedCoreService = module.get(GoodsReceivedCoreService);
    ordersService = module.get(OrdersService);
    transfersCoreService = module.get(TransfersCoreService);
    purchaseOrdersQueryService = module.get(PurchaseOrdersQueryService);
    projectsService = module.get(ProjectsService);

    await pg.db.insert(organizations).values({
      organizationId: ORG_ID,
      name: 'ADV296 Test Org',
      stateCode: ORGANIZATION_STATE.ACTIVE,
      headquartersAddressLine1: '1 Test St',
      isTaxRegistered: false,
    });
    await pg.db.insert(customers).values({
      customerId: CUST_ID,
      organizationId: ORG_ID,
      customerNumber: 'C-296',
      currencyCode: 'USD',
      stateCode: CUSTOMER_STATE.ACTIVE,
      source: 'app',
      createdBy: 'test',
    });
    await pg.db.insert(suppliers).values({
      vendorId: SUP_ID,
      organizationId: ORG_ID,
      vendorNumber: 'S-296',
      currencyCode: 'USD',
      stateCode: SUPPLIER_STATE.ACTIVE,
      isPurchasingBlocked: false,
      isPaymentBlocked: false,
      source: 'app',
      createdBy: 'test',
    });
    await pg.db.insert(locations).values({
      locationId: LOC_ID,
      code: 'SYD296',
      name: 'Sydney 296',
      source: 'app',
    });
    await pg.db.insert(zones).values({
      zoneId: ZONE_ID,
      locationId: LOC_ID,
      code: 'Z296',
      name: 'Zone 296',
      source: 'app',
    });
    await pg.db.insert(bins).values({
      binId: BIN_ID,
      zoneId: ZONE_ID,
      binNumber: 'B296',
      binType: 'storage',
      source: 'app',
    });
    await pg.db
      .insert(uomDictionary)
      .values({
        uomCode: 'EA',
        description: 'Each',
        category: 'goods',
      })
      .onConflictDoNothing();
    await pg.db.insert(products).values({
      productId: PROD_ID,
      productNumber: 'P-296',
      name: 'Widget 296',
      stateCode: PRODUCT_STATE.ACTIVE,
      baseUom: 'EA',
      productType: 'inventory',
      source: 'app',
      structureType: 'standard',
      createdBy: 'test',
    });
    await pg.db.insert(glAccounts).values({
      glAccountId: GL_ACCT_ID,
      accountCode: '1000-296',
      name: 'Bank 296',
      accountType: 'asset',
      isGroup: false,
      isSystem: false,
      isBankAccount: true,
      currencyCode: 'USD',
      isActive: true,
    });
  });

  it('paginates GET /api/emails with cursor and strips base64 attachment content', async () => {
    await pg.db.insert(emailOutbox).values([
      {
        id: '20000000-0000-4000-8000-000000000001',
        toAddress: 'a@example.com',
        subject: 'First',
        htmlBody: '<p>1</p>',
        status: 'sent',
        retries: 0,
        createdAt: new Date('2026-11-29T10:00:00.100Z'),
        attachments: [
          {
            filename: 'a.pdf',
            contentType: 'application/pdf',
            content: 'BASE64',
          },
        ],
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        toAddress: 'b@example.com',
        subject: 'Second',
        htmlBody: '<p>2</p>',
        status: 'sent',
        retries: 0,
        createdAt: new Date('2026-11-29T10:00:00.200Z'),
      },
    ]);

    const p1 = await emailService.findAll({ limit: 1 });
    expect(p1.total).toBe(2);
    expect(p1.data).toHaveLength(1);
    expect(p1.data[0].subject).toBe('Second');
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await emailService.findAll({ limit: 1, cursor: p1.nextCursor });
    expect(p2.data).toHaveLength(1);
    expect(p2.data[0].subject).toBe('First');
    expect(p2.data[0].attachments).toEqual([
      { filename: 'a.pdf', contentType: 'application/pdf' },
    ]);
    expect(p2.nextCursor).toBeUndefined();
    expect(p2.prevCursor).toBeTruthy();
  });

  it('paginates GET /api/gl/bank-statement/lines by (date, lineId)', async () => {
    await pg.db.insert(bankStatementLines).values([
      {
        lineId: '30000000-0000-4000-8000-000000000001',
        glAccountId: GL_ACCT_ID,
        date: '2026-11-01',
        description: 'Line 1',
        amount: '10.00',
        isReconciled: false,
      },
      {
        lineId: '30000000-0000-4000-8000-000000000002',
        glAccountId: GL_ACCT_ID,
        date: '2026-11-02',
        description: 'Line 2',
        amount: '20.00',
        isReconciled: false,
      },
    ]);

    const p1 = await bankStatementService.getLines({
      glAccountId: GL_ACCT_ID,
      limit: 1,
    });
    expect(p1.total).toBe(2);
    expect(p1.data[0].description).toBe('Line 2');
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await bankStatementService.getLines({
      glAccountId: GL_ACCT_ID,
      limit: 1,
      cursor: p1.nextCursor,
    });
    expect(p2.data).toHaveLength(1);
    expect(p2.data[0].description).toBe('Line 1');
    expect(p2.nextCursor).toBeUndefined();
  });

  it('paginates GET /api/manufacturing/work-orders and supports days="all"', async () => {
    await pg.db.insert(workOrders).values([
      {
        workOrderId: '40000000-0000-4000-8000-000000000001',
        orderNumber: 'WO-001',
        productId: PROD_ID,
        locationId: LOC_ID,
        targetQuantity: '1',
        completedQuantity: '0',
        stateCode: WORK_ORDER_STATE.DRAFT,
        createdOn: new Date('2026-11-28T10:00:00Z'),
      },
      {
        workOrderId: '40000000-0000-4000-8000-000000000002',
        orderNumber: 'WO-002',
        productId: PROD_ID,
        locationId: LOC_ID,
        targetQuantity: '2',
        completedQuantity: '0',
        stateCode: WORK_ORDER_STATE.DRAFT,
        createdOn: new Date('2026-11-29T10:00:00Z'),
      },
    ]);

    const p1 = await workOrdersQueryService.findAll({ days: 'all', limit: 1 });
    expect(p1.total).toBe(2);
    expect(p1.data[0].orderNumber).toBe('WO-002');
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await workOrdersQueryService.findAll({
      days: 'all',
      limit: 1,
      cursor: p1.nextCursor,
    });
    expect(p2.data[0].orderNumber).toBe('WO-001');
  });

  it('paginates GET /api/inventory/ledger while preserving getLedger(30) number-arg compat', async () => {
    const e1 = '50000000-0000-4000-8000-000000000001';
    const e2 = '50000000-0000-4000-8000-000000000002';
    await pg.db.insert(inventoryEntries).values([
      {
        entryId: e1,
        entryNumber: 'ENT-1',
        sourceType: 'MANUAL_ADJUSTMENT',
        entryDate: new Date(Date.now() - 3600_000),
        isReversed: false,
        createdBy: 'tester',
      },
      {
        entryId: e2,
        entryNumber: 'ENT-2',
        sourceType: 'MANUAL_ADJUSTMENT',
        entryDate: new Date(),
        isReversed: false,
        createdBy: 'tester',
      },
    ]);
    await pg.db.insert(inventoryLedger).values([
      {
        ledgerId: '51000000-0000-4000-8000-000000000001',
        entryId: e1,
        productId: PROD_ID,
        binId: BIN_ID,
        locationId: LOC_ID,
        zoneId: ZONE_ID,
        quantity: '5',
      },
      {
        ledgerId: '51000000-0000-4000-8000-000000000002',
        entryId: e2,
        productId: PROD_ID,
        binId: BIN_ID,
        locationId: LOC_ID,
        zoneId: ZONE_ID,
        quantity: '7',
      },
    ]);

    const compat = await inventoryQueryService.getLedger(30);
    expect(compat.total).toBe(2);
    expect(compat.data).toHaveLength(2);

    const p1 = await inventoryQueryService.getLedger({ days: 30, limit: 1 });
    expect(p1.data[0].document).toBe('ENT-2');
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await inventoryQueryService.getLedger({
      days: 30,
      limit: 1,
      cursor: p1.nextCursor,
    });
    expect(p2.data[0].document).toBe('ENT-1');
  });

  it('paginates GET /api/purchase-returns and GET /api/purchase-debit-notes with supplierId & vendorId equivalence and q & search equivalence', async () => {
    const poId = '60000000-0000-4000-8000-000000000001';
    await pg.db.insert(purchaseOrders).values({
      purchaseOrderId: poId,
      orderNumber: 'PO-296',
      name: 'PO 296',
      vendorId: SUP_ID,
      deliveryLocationId: LOC_ID,
      stateCode: 'ordered',
      currencyCode: 'USD',
      exchangeRate: '1',
      createdBy: 'test',
    });
    await pg.db.insert(purchaseOrderReturns).values([
      {
        returnId: '61000000-0000-4000-8000-000000000001',
        returnNumber: 'PR-296-1',
        purchaseOrderId: poId,
        stateCode: 'shipped',
        createdOn: new Date('2026-11-28T10:00:00Z'),
      },
      {
        returnId: '61000000-0000-4000-8000-000000000002',
        returnNumber: 'PR-296-2',
        purchaseOrderId: poId,
        stateCode: 'shipped',
        createdOn: new Date('2026-11-29T10:00:00Z'),
      },
    ]);
    await pg.db.insert(purchaseDebitNotes).values([
      {
        debitNoteId: '62000000-0000-4000-8000-000000000001',
        debitNoteNumber: 'PDN-296-1',
        vendorId: SUP_ID,
        purchaseOrderId: poId,
        totalAmount: '10.00',
        taxAmount: '0.00',
        feeAmount: '0.00',
        outstandingAmount: '10.00',
        currencyCode: 'USD',
        exchangeRate: '1',
        stateCode: 'posted',
        createdOn: new Date('2026-11-28T10:00:00Z'),
      },
      {
        debitNoteId: '62000000-0000-4000-8000-000000000002',
        debitNoteNumber: 'PDN-296-2',
        vendorId: SUP_ID,
        purchaseOrderId: poId,
        totalAmount: '20.00',
        taxAmount: '0.00',
        feeAmount: '0.00',
        outstandingAmount: '20.00',
        currencyCode: 'USD',
        exchangeRate: '1',
        stateCode: 'posted',
        createdOn: new Date('2026-11-29T10:00:00Z'),
      },
    ]);

    const prQ = await purchaseReturnsService.findGlobal({
      q: 'PR-296-1',
      supplierId: SUP_ID,
    });
    const prSearch = await purchaseReturnsService.findGlobal({
      search: 'PR-296-1',
      vendorId: SUP_ID,
    });
    expect(prQ.total).toBe(1);
    expect(prSearch.total).toBe(1);
    expect(prQ.data[0].returnNumber).toBe('PR-296-1');

    const pdnSupplier = await purchaseDebitNotesService.findAll({
      supplierId: SUP_ID,
      limit: 1,
    });
    const pdnVendor = await purchaseDebitNotesService.findAll({
      vendorId: SUP_ID,
      limit: 1,
    });
    expect(pdnSupplier.total).toBe(2);
    expect(pdnVendor.total).toBe(2);
    expect(pdnSupplier.data[0].debitNoteNumber).toBe('PDN-296-2');
    expect(pdnSupplier.nextCursor).toBeTruthy();
  });

  it('paginates GET /api/shipments by (createdOn, shipmentId)', async () => {
    const soId = '70000000-0000-4000-8000-000000000001';
    await pg.db.insert(salesOrders).values({
      salesOrderId: soId,
      orderNumber: 'SO-296',
      name: 'SO 296',
      customerId: CUST_ID,
      fulfillmentLocationId: LOC_ID,
      stateCode: 'confirmed',
      currencyCode: 'USD',
      exchangeRate: '1',
      discrepanciesAcknowledged: false,
      source: 'app',
      createdBy: 'test',
    });
    await pg.db.insert(salesOrderShipments).values([
      {
        shipmentId: '71000000-0000-4000-8000-000000000001',
        shipmentNumber: 'SHP-296-1',
        salesOrderId: soId,
        stateCode: 'dispatched',
        createdOn: new Date(Date.now() - 3600_000),
      },
      {
        shipmentId: '71000000-0000-4000-8000-000000000002',
        shipmentNumber: 'SHP-296-2',
        salesOrderId: soId,
        stateCode: 'dispatched',
        createdOn: new Date(),
      },
    ]);

    const p1 = await shipmentsCoreService.findAll({ days: 30, limit: 1 });
    expect(p1.total).toBe(2);
    expect(p1.data[0].shipmentNumber).toBe('SHP-296-2');
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await shipmentsCoreService.findAll({
      days: 30,
      limit: 1,
      cursor: p1.nextCursor,
    });
    expect(p2.data[0].shipmentNumber).toBe('SHP-296-1');
    expect(p2.nextCursor).toBeUndefined();
  });

  it('pushes requireCredit=true into SQL inside ReturnsWriteService.findGlobal with zero N+1 calls and accurate total/nextCursor', async () => {
    const soId = '80000000-0000-4000-8000-000000000001';
    const solId = '80000000-0000-4000-8000-000000000002';
    const shpId = '80000000-0000-4000-8000-000000000003';
    const invId = '80000000-0000-4000-8000-000000000004';
    const retEligibleId = '80000000-0000-4000-8000-000000000005';
    const retIneligibleId = '80000000-0000-4000-8000-000000000006';

    await pg.db.insert(salesOrders).values({
      salesOrderId: soId,
      orderNumber: 'SO-RET-296',
      name: 'SO Return 296',
      customerId: CUST_ID,
      fulfillmentLocationId: LOC_ID,
      stateCode: 'invoiced',
      currencyCode: 'USD',
      exchangeRate: '1',
      discrepanciesAcknowledged: false,
      source: 'app',
      createdBy: 'test',
    });
    await pg.db.insert(salesOrderLineItems).values({
      salesOrderLineId: solId,
      salesOrderId: soId,
      lineNumber: 1,
      productId: PROD_ID,
      productDescription: 'Widget',
      quantity: '5',
      pricePerUnit: '100.00',
      discountPercentage: '0',
      amount: '500.00',
    });
    await pg.db.insert(salesOrderShipments).values({
      shipmentId: shpId,
      shipmentNumber: 'SHP-RET-296',
      salesOrderId: soId,
      stateCode: 'dispatched',
    });
    await pg.db.insert(salesOrderShipmentLines).values({
      shipmentLineId: '81000000-0000-4000-8000-000000000001',
      shipmentId: shpId,
      salesOrderLineId: solId,
      quantityShipped: '5',
    });
    await pg.db.insert(salesInvoices).values({
      invoiceId: invId,
      invoiceNumber: 'INV-RET-296',
      salesOrderId: soId,
      customerId: CUST_ID,
      totalAmount: '500.00',
      taxAmount: '0.00',
      outstandingAmount: '500.00',
      currencyCode: 'USD',
      exchangeRate: '1',
      stateCode: 'invoiced',
    });
    await pg.db.insert(salesInvoiceLines).values({
      invoiceLineId: '82000000-0000-4000-8000-000000000001',
      invoiceId: invId,
      salesOrderLineId: solId,
      productId: PROD_ID,
      description: 'Widget',
      quantityInvoiced: '5',
      pricePerUnit: '100.00',
      discountPercentage: '0',
      amount: '500.00',
      taxAmount: '0.00',
    });

    // Older return is eligible (refund), newer return is ineligible (replace)
    await pg.db.insert(salesOrderReturns).values([
      {
        returnId: retEligibleId,
        returnNumber: 'RET-ELIGIBLE',
        salesOrderId: soId,
        stateCode: 'received',
        createdOn: new Date('2026-11-28T10:00:00Z'),
      },
      {
        returnId: retIneligibleId,
        returnNumber: 'RET-INELIGIBLE',
        salesOrderId: soId,
        stateCode: 'received',
        createdOn: new Date('2026-11-29T10:00:00Z'),
      },
    ]);
    await pg.db.insert(salesOrderReturnLines).values([
      {
        returnLineId: '83000000-0000-4000-8000-000000000001',
        returnId: retEligibleId,
        salesOrderLineId: solId,
        quantityReturned: '2',
        resolution: 'refund',
        putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
      },
      {
        returnLineId: '83000000-0000-4000-8000-000000000002',
        returnId: retIneligibleId,
        salesOrderLineId: solId,
        quantityReturned: '2',
        resolution: 'replace',
        putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
      },
    ]);

    const res = await globalReturnsController.findGlobalReturns({
      requireCredit: true,
      limit: 1,
    });

    expect(mockCalculateReturnCreditTotal).not.toHaveBeenCalled();
    expect(res.total).toBe(1);
    expect(res.data).toHaveLength(1);
    expect(res.data[0].returnNumber).toBe('RET-ELIGIBLE');
    expect(res.nextCursor).toBeUndefined();

    // Also verify applyWhere preserves filters across cursor pagination
    const allResP1 = await returnsWriteService.findGlobal({
      state: 'received',
      limit: 1,
    });
    expect(allResP1.total).toBe(2);
    expect(allResP1.nextCursor).toBeTruthy();
    const allResP2 = await returnsWriteService.findGlobal({
      state: 'received',
      limit: 1,
      cursor: allResP1.nextCursor,
    });
    expect(allResP2.data).toHaveLength(1);
    expect(allResP2.data[0].returnNumber).toBe('RET-ELIGIBLE');
  });

  it('rejects malformed, empty {}, invalid-date, and invalid-UUID cursors with 400 BadRequestException (INVALID_CURSOR) across all 7 operational & core cursor endpoints', async () => {
    const emptyCursor = 'e30='; // {}
    const garbageCursor = '!!!not-base64!!!';
    const badFieldsCursor = Buffer.from(
      JSON.stringify({
        score: 0,
        createdOn: 'not-a-date',
        createdAt: 'not-a-date',
        date: '2026-02-30',
        id: 'bad',
        lineId: 'bad',
        ledgerId: 'bad',
        workOrderId: 'bad',
        returnId: 'bad',
        debitNoteId: 'bad',
        shipmentId: 'bad',
        projectId: 'bad',
      }),
    ).toString('base64');
    const badTzCursor = Buffer.from(
      JSON.stringify({
        date: '2026-11-29T12:00:00+16:00',
        ledgerId: '10000000-0000-4000-8000-000000000099',
        createdAt: '2026-11-29T12:00:00+16:00',
        id: '10000000-0000-4000-8000-000000000099',
        createdOn: '2026-11-29T12:00:00+16:00',
        workOrderId: '10000000-0000-4000-8000-000000000099',
        returnId: '10000000-0000-4000-8000-000000000099',
        debitNoteId: '10000000-0000-4000-8000-000000000099',
        shipmentId: '10000000-0000-4000-8000-000000000099',
        projectId: '10000000-0000-4000-8000-000000000099',
      }),
    ).toString('base64');

    const calls: Array<() => Promise<unknown>> = [
      () => inventoryQueryService.getLedger({ cursor: garbageCursor }),
      () => inventoryQueryService.getLedger({ cursor: emptyCursor }),
      () => inventoryQueryService.getLedger({ cursor: badFieldsCursor }),
      () => inventoryQueryService.getLedger({ cursor: badTzCursor }),
      () => emailService.findAll({ cursor: garbageCursor }),
      () => emailService.findAll({ cursor: emptyCursor }),
      () => emailService.findAll({ cursor: badFieldsCursor }),
      () => emailService.findAll({ cursor: badTzCursor }),
      () => bankStatementService.getLines({ cursor: garbageCursor }),
      () => bankStatementService.getLines({ cursor: emptyCursor }),
      () => bankStatementService.getLines({ cursor: badFieldsCursor }),
      () => workOrdersQueryService.findAll({ cursor: garbageCursor }),
      () => workOrdersQueryService.findAll({ cursor: emptyCursor }),
      () => workOrdersQueryService.findAll({ cursor: badFieldsCursor }),
      () => purchaseReturnsService.findGlobal({ cursor: garbageCursor }),
      () => purchaseReturnsService.findGlobal({ cursor: emptyCursor }),
      () => purchaseReturnsService.findGlobal({ cursor: badFieldsCursor }),
      () => purchaseDebitNotesService.findAll({ cursor: garbageCursor }),
      () => purchaseDebitNotesService.findAll({ cursor: emptyCursor }),
      () => purchaseDebitNotesService.findAll({ cursor: badFieldsCursor }),
      () => shipmentsCoreService.findAll({ cursor: garbageCursor }),
      () => shipmentsCoreService.findAll({ cursor: emptyCursor }),
      () => shipmentsCoreService.findAll({ cursor: badFieldsCursor }),
      () => goodsReceivedCoreService.findAll({ cursor: emptyCursor }),
      () => goodsReceivedCoreService.findAllLines({ cursor: badFieldsCursor }),
      () => ordersService.findAll({ cursor: badFieldsCursor }),
      () => transfersCoreService.findAll({ cursor: badFieldsCursor }),
      () => purchaseOrdersQueryService.findAll({ cursor: badFieldsCursor }),
      () => projectsService.findAll({ cursor: badFieldsCursor }),
    ];

    for (const invoke of calls) {
      try {
        await invoke();
        fail('Expected BadRequestException');
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect((err as BadRequestException).getResponse()).toMatchObject({
          code: 'INVALID_CURSOR',
        });
      }
    }
  });

  it('paginates goods-received, goods-received/lines, orders, transfers, and purchase-orders without dropping Page 2 in non-UTC session timezone (Etc/GMT-1) and preserves microsecond tie-breaking', async () => {
    const LOC_DEST_ID = '10000000-0000-4000-8000-000000000094';
    await pg.db.insert(locations).values({
      locationId: LOC_DEST_ID,
      code: 'MEL296',
      name: 'Melbourne 296',
      source: 'app',
    });

    const po1Id = '90000000-0000-4000-8000-000000000001';
    const po2Id = '90000000-0000-4000-8000-000000000002';
    await pg.db.insert(purchaseOrders).values([
      {
        purchaseOrderId: po1Id,
        orderNumber: 'PO-TZ-1',
        name: 'PO TZ 1',
        vendorId: SUP_ID,
        deliveryLocationId: LOC_ID,
        stateCode: 'ordered',
        currencyCode: 'USD',
        exchangeRate: '1',
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:01.000Z'),
      },
      {
        purchaseOrderId: po2Id,
        orderNumber: 'PO-TZ-2',
        name: 'PO TZ 2',
        vendorId: SUP_ID,
        deliveryLocationId: LOC_ID,
        stateCode: 'ordered',
        currencyCode: 'USD',
        exchangeRate: '1',
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:02.000Z'),
      },
    ]);

    const gr1Id = '91000000-0000-4000-8000-000000000001';
    const gr2Id = '91000000-0000-4000-8000-000000000002';
    // Same millisecond, distinct microseconds on goods_received
    await pg.db.execute(sql`
      INSERT INTO herobm_core.goods_received (goods_received_id, receipt_number, vendor_id, location_id, state_code, created_by, created_on)
      VALUES
        (${gr1Id}, 'GR-TZ-1', ${SUP_ID}, ${LOC_ID}, 'received', 'test', '2026-11-29T10:00:01.123400Z'::timestamptz),
        (${gr2Id}, 'GR-TZ-2', ${SUP_ID}, ${LOC_ID}, 'received', 'test', '2026-11-29T10:00:01.123800Z'::timestamptz)
    `);
    await pg.db.insert(goodsReceivedLines).values([
      {
        goodsReceivedLineId: '92000000-0000-4000-8000-000000000001',
        goodsReceivedId: gr1Id,
        purchaseOrderId: po1Id,
        productId: PROD_ID,
        quantityReceived: '1',
        unitCost: '10.00',
        matchStatus: MATCH_STATUS.MATCHED,
        putawayStatus: PUTAWAY_STATUS.COMPLETED,
      },
      {
        goodsReceivedLineId: '92000000-0000-4000-8000-000000000002',
        goodsReceivedId: gr2Id,
        purchaseOrderId: po1Id,
        productId: PROD_ID,
        quantityReceived: '2',
        unitCost: '10.00',
        matchStatus: MATCH_STATUS.MATCHED,
        putawayStatus: PUTAWAY_STATUS.COMPLETED,
      },
    ]);

    await pg.db.insert(salesOrders).values([
      {
        salesOrderId: '93000000-0000-4000-8000-000000000001',
        orderNumber: 'SO-TZ-1',
        name: 'SO TZ 1',
        customerId: CUST_ID,
        fulfillmentLocationId: LOC_ID,
        stateCode: 'confirmed',
        currencyCode: 'USD',
        exchangeRate: '1',
        discrepanciesAcknowledged: false,
        source: 'app',
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:01.000Z'),
      },
      {
        salesOrderId: '93000000-0000-4000-8000-000000000002',
        orderNumber: 'SO-TZ-2',
        name: 'SO TZ 2',
        customerId: CUST_ID,
        fulfillmentLocationId: LOC_ID,
        stateCode: 'confirmed',
        currencyCode: 'USD',
        exchangeRate: '1',
        discrepanciesAcknowledged: false,
        source: 'app',
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:02.000Z'),
      },
    ]);

    await pg.db.insert(transferOrders).values([
      {
        transferOrderId: '94000000-0000-4000-8000-000000000001',
        orderNumber: 'TO-TZ-1',
        sourceLocationId: LOC_ID,
        destinationLocationId: LOC_DEST_ID,
        isProjectReturn: false,
        stateCode: TRANSFER_ORDER_STATE.CONFIRMED,
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:01.000Z'),
      },
      {
        transferOrderId: '94000000-0000-4000-8000-000000000002',
        orderNumber: 'TO-TZ-2',
        sourceLocationId: LOC_ID,
        destinationLocationId: LOC_DEST_ID,
        isProjectReturn: false,
        stateCode: TRANSFER_ORDER_STATE.CONFIRMED,
        createdBy: 'test',
        createdOn: new Date('2026-11-29T10:00:02.000Z'),
      },
    ]);

    await pg.db.execute(sql`SET TIME ZONE 'Etc/GMT-1'`);
    try {
      const grP1 = await goodsReceivedCoreService.findAll({ limit: 1 });
      expect(grP1.total).toBe(2);
      expect(grP1.data[0].receiptNumber).toBe('GR-TZ-2');
      const grP2 = await goodsReceivedCoreService.findAll({
        limit: 1,
        cursor: grP1.nextCursor,
      });
      expect(grP2.data).toHaveLength(1);
      expect(grP2.data[0].receiptNumber).toBe('GR-TZ-1');

      const grlP1 = await goodsReceivedCoreService.findAllLines(
        { limit: 1 },
        po1Id,
      );
      expect(grlP1.total).toBe(2);
      expect(grlP1.data[0].receiptNumber).toBe('GR-TZ-2');
      const grlP2 = await goodsReceivedCoreService.findAllLines(
        { limit: 1, cursor: grlP1.nextCursor },
        po1Id,
      );
      expect(grlP2.data).toHaveLength(1);
      expect(grlP2.data[0].receiptNumber).toBe('GR-TZ-1');

      const glP1 = await goodsReceivedCoreService.getLines({
        productId: PROD_ID,
        limit: 1,
      });
      expect(glP1.total).toBe(2);
      const glP2 = await goodsReceivedCoreService.getLines({
        productId: PROD_ID,
        limit: 1,
        cursor: glP1.nextCursor,
      });
      expect(glP2.data).toHaveLength(1);

      const soP1 = await ordersService.findAll({ limit: 1 });
      expect(soP1.total).toBe(2);
      expect(soP1.data[0].orderNumber).toBe('SO-TZ-2');
      const soP2 = await ordersService.findAll({
        limit: 1,
        cursor: soP1.nextCursor,
      });
      expect(soP2.data).toHaveLength(1);
      expect(soP2.data[0].orderNumber).toBe('SO-TZ-1');

      const toP1 = await transfersCoreService.findAll({ limit: 1 });
      expect(toP1.total).toBe(2);
      expect(toP1.data[0].orderNumber).toBe('TO-TZ-2');
      const toP2 = await transfersCoreService.findAll({
        limit: 1,
        cursor: toP1.nextCursor,
      });
      expect(toP2.data).toHaveLength(1);
      expect(toP2.data[0].orderNumber).toBe('TO-TZ-1');

      const poP1 = await purchaseOrdersQueryService.findAll({ limit: 1 });
      expect(poP1.total).toBe(2);
      expect(poP1.data[0].orderNumber).toBe('PO-TZ-2');
      const poP2 = await purchaseOrdersQueryService.findAll({
        limit: 1,
        cursor: poP1.nextCursor,
      });
      expect(poP2.data).toHaveLength(1);
      expect(poP2.data[0].orderNumber).toBe('PO-TZ-1');
    } finally {
      await pg.db.execute(sql`SET TIME ZONE 'UTC'`);
    }
  });

  it('filters GET /api/projects accurately by state, stateCode, and deprecated status', async () => {
    await pg.db.insert(projects).values([
      {
        projectId: '95000000-0000-4000-8000-000000000001',
        projectNumber: 'PRJ-296-DRAFT',
        name: 'Draft Project',
        customerId: CUST_ID,
        stateCode: PROJECT_STATE.DRAFT,
        billingType: 'fixed_price',
        currencyCode: 'USD',
      },
      {
        projectId: '95000000-0000-4000-8000-000000000002',
        projectNumber: 'PRJ-296-ACTIVE',
        name: 'Active Project',
        customerId: CUST_ID,
        stateCode: PROJECT_STATE.ACTIVE,
        billingType: 'fixed_price',
        currencyCode: 'USD',
      },
    ]);

    const byState = await projectsService.findAll({
      state: PROJECT_STATE.DRAFT,
    });
    const byStateCode = await projectsService.findAll({
      stateCode: PROJECT_STATE.DRAFT,
    });
    const byStatus = await projectsService.findAll({
      status: PROJECT_STATE.DRAFT,
    });

    expect(byState.total).toBe(1);
    expect(byState.data[0].projectNumber).toBe('PRJ-296-DRAFT');
    expect(byStateCode.total).toBe(1);
    expect(byStateCode.data[0].projectNumber).toBe('PRJ-296-DRAFT');
    expect(byStatus.total).toBe(1);
    expect(byStatus.data[0].projectNumber).toBe('PRJ-296-DRAFT');
  });

  it('coerces raw string includeArchived safely in parseCursorPagination and emits errorCode=OFFSET_PAGINATION_UNSUPPORTED through AllExceptionsFilter', async () => {
    expect(
      parseCursorPagination({
        includeArchived: 'false' as unknown as boolean,
      }).includeArchived,
    ).toBe(false);
    expect(
      parseCursorPagination({
        includeArchived: 'true' as unknown as boolean,
      }).includeArchived,
    ).toBe(true);

    @SkipCasbin()
    @Controller('accounts-test')
    class TestCursorController {
      @SkipCasbin()
      @Get()
      findAll(@Query() query: BasePaginationQuery) {
        return parseCursorPagination(query);
      }
    }

    const moduleRef = await Test.createTestingModule({
      controllers: [TestCursorController],
    }).compile();
    const app: INestApplication = moduleRef.createNestApplication();
    app.use(requestIdMiddleware);
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(createGlobalValidationPipe());
    await app.init();

    const res = await new Promise<{
      status: number;
      body: Record<string, unknown>;
    }>((resolve, reject) => {
      const expressApp = app.getHttpAdapter().getInstance() as (
        req: http.IncomingMessage,
        res: http.ServerResponse,
      ) => void;
      const reqSocket = new PassThrough();
      const resSocket = new PassThrough();
      const resChunks: Buffer[] = [];
      resSocket.on('data', (chunk: Buffer) => resChunks.push(chunk));

      const req = new http.IncomingMessage(reqSocket as never);
      req.method = 'GET';
      req.url = '/api/accounts-test?page=2&limit=2';
      req.headers = { host: 'localhost' };
      req.push(null);

      const response = new http.ServerResponse(req);
      response.assignSocket(resSocket as never);
      response.on('finish', () => {
        const raw = Buffer.concat(resChunks).toString('utf8');
        const sep = raw.indexOf('\r\n\r\n');
        const bodyStr = sep >= 0 ? raw.slice(sep + 4) : raw;
        try {
          resolve({
            status: response.statusCode,
            body: bodyStr
              ? (JSON.parse(bodyStr) as Record<string, unknown>)
              : {},
          });
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
      response.on('error', (e) =>
        reject(e instanceof Error ? e : new Error(String(e))),
      );
      expressApp(req, response);
    });

    await app.close();

    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('OFFSET_PAGINATION_UNSUPPORTED');
  });
});
