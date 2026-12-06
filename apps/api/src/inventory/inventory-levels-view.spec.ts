import {
  backorders,
  binContents,
  bins,
  customers,
  inventoryLevels,
  locations,
  organizations,
  productDefaultBins,
  products,
  purchaseOrderLineItems,
  purchaseOrders,
  salesOrderLineItems,
  salesOrderPicks,
  salesOrders,
  suppliers,
  uomDictionary,
  zones,
} from '@herobm/db-schema';
import {
  calculateAvailableQuantity,
  CUSTOMER_STATE,
  ORGANIZATION_STATE,
  PRODUCT_STATE,
  PURCHASE_ORDER_STATE,
  SALES_ORDER_STATE,
  SUPPLIER_STATE,
} from '@herobm/shared';
import { Test, TestingModule } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { DataSourcesRegistry } from '../data-sources/data-sources.registry';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { InventoryReportsService } from './inventory-reports.service';

describe('herobm_core.inventory_levels sparse CTE view (ADV-301)', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let reportsService: InventoryReportsService;

  const LOC_1 = '00000000-0000-4000-8000-000000000101';
  const LOC_2 = '00000000-0000-4000-8000-000000000102';
  const ZONE_1 = '00000000-0000-4000-8000-000000000201';
  const BIN_STORAGE = '00000000-0000-4000-8000-000000000301';
  const BIN_PICK = '00000000-0000-4000-8000-000000000302';
  const BIN_BULK = '00000000-0000-4000-8000-000000000303';
  const BIN_STAGING = '00000000-0000-4000-8000-000000000304';
  const BIN_QUARANTINE = '00000000-0000-4000-8000-000000000305';
  const BIN_PROJECT = '00000000-0000-4000-8000-000000000306';
  const BIN_UNAVAILABLE = '00000000-0000-4000-8000-000000000307';
  const PROD_ACTIVE = '00000000-0000-4000-8000-000000000401';
  const PROD_IDLE = '00000000-0000-4000-8000-000000000402';
  const ORG_CUST = '00000000-0000-4000-8000-000000000501';
  const CUST_ID = '00000000-0000-4000-8000-000000000502';
  const ORG_SUPP = '00000000-0000-4000-8000-000000000503';
  const SUPP_ID = '00000000-0000-4000-8000-000000000504';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryReportsService,
        { provide: DRIZZLE, useValue: pg.db },
        { provide: DataSourcesRegistry, useValue: { register: jest.fn() } },
      ],
    }).compile();
    reportsService = module.get(InventoryReportsService);

    await pg.db.insert(uomDictionary).values({
      uomCode: 'EA',
      description: 'Each',
      category: 'goods',
    });

    await pg.db.insert(locations).values([
      { locationId: LOC_1, code: 'WH1', name: 'Warehouse 1', source: 'app' },
      { locationId: LOC_2, code: 'WH2', name: 'Warehouse 2', source: 'app' },
    ]);

    await pg.db.insert(zones).values({
      zoneId: ZONE_1,
      locationId: LOC_1,
      code: 'Z1',
      name: 'Main Zone',
      source: 'app',
    });

    await pg.db.insert(bins).values([
      {
        binId: BIN_STORAGE,
        zoneId: ZONE_1,
        binNumber: 'S-01',
        binType: 'storage',
        source: 'app',
      },
      {
        binId: BIN_PICK,
        zoneId: ZONE_1,
        binNumber: 'P-01',
        binType: 'pick',
        source: 'app',
      },
      {
        binId: BIN_BULK,
        zoneId: ZONE_1,
        binNumber: 'B-01',
        binType: 'bulk',
        source: 'app',
      },
      {
        binId: BIN_STAGING,
        zoneId: ZONE_1,
        binNumber: 'STG-01',
        binType: 'staging',
        source: 'app',
      },
      {
        binId: BIN_QUARANTINE,
        zoneId: ZONE_1,
        binNumber: 'Q-01',
        binType: 'quarantine',
        source: 'app',
      },
      {
        binId: BIN_PROJECT,
        zoneId: ZONE_1,
        binNumber: 'PRJ-01',
        binType: 'project',
        source: 'app',
      },
      {
        binId: BIN_UNAVAILABLE,
        zoneId: ZONE_1,
        binNumber: 'S-UNAV',
        binType: 'storage',
        isUnavailable: true,
        source: 'app',
      },
    ]);

    await pg.db.insert(products).values([
      {
        productId: PROD_ACTIVE,
        productNumber: 'SKU-ACTIVE',
        name: 'Active Widget',
        baseUom: 'EA',
        productType: 'inventory',
        structureType: 'standard',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
        createdBy: 'system',
      },
      {
        productId: PROD_IDLE,
        productNumber: 'SKU-IDLE',
        name: 'Idle Widget',
        baseUom: 'EA',
        productType: 'inventory',
        structureType: 'standard',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
        createdBy: 'system',
      },
    ]);

    await pg.db.insert(organizations).values([
      {
        organizationId: ORG_CUST,
        name: 'Test Customer Org',
        stateCode: ORGANIZATION_STATE.ACTIVE,
        isTaxRegistered: false,
      },
      {
        organizationId: ORG_SUPP,
        name: 'Test Supplier Org',
        stateCode: ORGANIZATION_STATE.ACTIVE,
        isTaxRegistered: false,
      },
    ]);

    await pg.db.insert(customers).values({
      customerId: CUST_ID,
      organizationId: ORG_CUST,
      customerNumber: 'C-1',
      currencyCode: 'AUD',
      stateCode: CUSTOMER_STATE.ACTIVE,
      source: 'app',
      createdBy: 'system',
    });

    await pg.db.insert(suppliers).values({
      vendorId: SUPP_ID,
      organizationId: ORG_SUPP,
      vendorNumber: 'S-1',
      currencyCode: 'AUD',
      isPurchasingBlocked: false,
      isPaymentBlocked: false,
      stateCode: SUPPLIER_STATE.ACTIVE,
      source: 'app',
      createdBy: 'system',
    });
  });

  it('omits zero-activity (product, location) pairs instead of producing a Cartesian product', async () => {
    await pg.db.insert(binContents).values({
      binId: BIN_STORAGE,
      productId: PROD_ACTIVE,
      actualQuantity: '25',
    });

    const rows = await pg.db.select().from(inventoryLevels);
    // 2 products x 2 locations would be 4 rows under CROSS JOIN; sparse view returns only 1
    expect(rows).toHaveLength(1);
    expect(rows[0].productId).toBe(PROD_ACTIVE);
    expect(rows[0].locationId).toBe(LOC_1);
    expect(Number(rows[0].quantityOnHand)).toBe(25);
  });

  it('counts storage, pick, and bulk bins in quantity_on_hand while excluding staging, quarantine, project, and unavailable bins', async () => {
    await pg.db.insert(binContents).values([
      { binId: BIN_STORAGE, productId: PROD_ACTIVE, actualQuantity: '10' },
      { binId: BIN_PICK, productId: PROD_ACTIVE, actualQuantity: '5' },
      { binId: BIN_BULK, productId: PROD_ACTIVE, actualQuantity: '20' },
      { binId: BIN_STAGING, productId: PROD_ACTIVE, actualQuantity: '100' },
      { binId: BIN_QUARANTINE, productId: PROD_ACTIVE, actualQuantity: '50' },
      { binId: BIN_PROJECT, productId: PROD_ACTIVE, actualQuantity: '30' },
      { binId: BIN_UNAVAILABLE, productId: PROD_ACTIVE, actualQuantity: '40' },
    ]);

    const [row] = await pg.db
      .select()
      .from(inventoryLevels)
      .where(
        and(
          eq(inventoryLevels.productId, PROD_ACTIVE),
          eq(inventoryLevels.locationId, LOC_1),
        ),
      );

    expect(row).toBeDefined();
    expect(Number(row.quantityOnHand)).toBe(35); // 10 + 5 + 20 only
  });

  it('preserves Available = On-Hand - Committed across the pick-to-staging lifecycle', async () => {
    const soId = '00000000-0000-4000-8000-000000000601';
    const soLineId = '00000000-0000-4000-8000-000000000602';

    await pg.db.insert(binContents).values({
      binId: BIN_STORAGE,
      productId: PROD_ACTIVE,
      actualQuantity: '100',
    });

    await pg.db.insert(salesOrders).values({
      salesOrderId: soId,
      orderNumber: 'SO-1',
      customerId: CUST_ID,
      fulfillmentLocationId: LOC_1,
      currencyCode: 'AUD',
      exchangeRate: '1',
      discrepanciesAcknowledged: false,
      stateCode: SALES_ORDER_STATE.CONFIRMED,
      source: 'app',
      createdBy: 'system',
    });
    await pg.db.insert(salesOrderLineItems).values({
      salesOrderLineId: soLineId,
      salesOrderId: soId,
      lineNumber: 1,
      productId: PROD_ACTIVE,
      fulfillmentLocationId: LOC_1,
      quantity: '10',
      pricePerUnit: '10.00',
      unitOfMeasure: 'EA',
    });

    // Before picking: On-Hand = 100, Committed = 10, Available = 90
    const [beforePick] = await pg.db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.productId, PROD_ACTIVE));
    expect(Number(beforePick.quantityOnHand)).toBe(100);
    expect(Number(beforePick.quantityCommitted)).toBe(10);
    expect(
      calculateAvailableQuantity(
        beforePick.quantityOnHand,
        beforePick.quantityCommitted,
        beforePick.quantityReserved,
      ),
    ).toBe(90);

    // Pick 10 units from storage -> staging
    await pg.db
      .update(binContents)
      .set({ actualQuantity: '90' })
      .where(eq(binContents.binId, BIN_STORAGE));
    await pg.db.insert(binContents).values({
      binId: BIN_STAGING,
      productId: PROD_ACTIVE,
      actualQuantity: '10',
    });
    await pg.db.insert(salesOrderPicks).values({
      salesOrderId: soId,
      salesOrderLineId: soLineId,
      productId: PROD_ACTIVE,
      binId: BIN_STORAGE,
      quantity: '10',
      stateCode: 'picked',
      createdBy: 'system',
    });

    // After picking: On-Hand = 90 (staging excluded), Committed = 0, Available still = 90
    const [afterPick] = await pg.db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.productId, PROD_ACTIVE));
    expect(Number(afterPick.quantityOnHand)).toBe(90);
    expect(Number(afterPick.quantityCommitted)).toBe(0);
    expect(
      calculateAvailableQuantity(
        afterPick.quantityOnHand,
        afterPick.quantityCommitted,
        afterPick.quantityReserved,
      ),
    ).toBe(90);
  });

  it('clamps over-picked SO lines and over-received PO lines at zero and includes received_reserved backorders', async () => {
    const soId = '00000000-0000-4000-8000-000000000701';
    const soLineId = '00000000-0000-4000-8000-000000000702';
    const poOpenId = '00000000-0000-4000-8000-000000000703';
    const poClosedId = '00000000-0000-4000-8000-000000000704';

    await pg.db.insert(salesOrders).values({
      salesOrderId: soId,
      orderNumber: 'SO-OVER',
      customerId: CUST_ID,
      fulfillmentLocationId: LOC_1,
      currencyCode: 'AUD',
      exchangeRate: '1',
      discrepanciesAcknowledged: false,
      stateCode: SALES_ORDER_STATE.PICKING,
      source: 'app',
      createdBy: 'system',
    });
    await pg.db.insert(salesOrderLineItems).values({
      salesOrderLineId: soLineId,
      salesOrderId: soId,
      lineNumber: 1,
      productId: PROD_ACTIVE,
      fulfillmentLocationId: LOC_1,
      quantity: '5',
      pricePerUnit: '10.00',
      unitOfMeasure: 'EA',
    });
    await pg.db.insert(salesOrderPicks).values({
      salesOrderId: soId,
      salesOrderLineId: soLineId,
      productId: PROD_ACTIVE,
      binId: BIN_STORAGE,
      quantity: '8', // Over-picked -> must clamp SO commitment to 0
      stateCode: 'picked',
      createdBy: 'system',
    });
    await pg.db.insert(backorders).values({
      salesOrderId: soId,
      salesOrderLineId: soLineId,
      productId: PROD_ACTIVE,
      quantity: '3',
      stateCode: 'received_reserved',
    });

    await pg.db.insert(purchaseOrders).values([
      {
        purchaseOrderId: poOpenId,
        orderNumber: 'PO-OPEN',
        vendorId: SUPP_ID,
        deliveryLocationId: LOC_1,
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: PURCHASE_ORDER_STATE.PARTIALLY_RECEIVED,
        createdBy: 'system',
      },
      {
        purchaseOrderId: poClosedId,
        orderNumber: 'PO-CLOSED',
        vendorId: SUPP_ID,
        deliveryLocationId: LOC_1,
        currencyCode: 'AUD',
        exchangeRate: '1',
        stateCode: PURCHASE_ORDER_STATE.INVOICED,
        createdBy: 'system',
      },
    ]);
    await pg.db.insert(purchaseOrderLineItems).values([
      {
        purchaseOrderId: poOpenId,
        lineNumber: 1,
        productId: PROD_ACTIVE,
        quantity: '10',
        quantityReceived: '15', // Over-received -> clamps to 0
        pricePerUnit: '5.00',
        unitOfMeasure: 'EA',
      },
      {
        purchaseOrderId: poOpenId,
        lineNumber: 2,
        productId: PROD_ACTIVE,
        quantity: '20',
        quantityReceived: '6', // Remaining = 14
        pricePerUnit: '5.00',
        unitOfMeasure: 'EA',
      },
      {
        purchaseOrderId: poClosedId,
        lineNumber: 1,
        productId: PROD_ACTIVE,
        quantity: '50',
        quantityReceived: '0', // Invoiced PO -> excluded
        pricePerUnit: '5.00',
        unitOfMeasure: 'EA',
      },
    ]);

    const [row] = await pg.db
      .select()
      .from(inventoryLevels)
      .where(
        and(
          eq(inventoryLevels.productId, PROD_ACTIVE),
          eq(inventoryLevels.locationId, LOC_1),
        ),
      );

    expect(row).toBeDefined();
    expect(Number(row.quantityOnHand)).toBe(0);
    expect(Number(row.quantityCommitted)).toBe(3); // 0 clamped SO + 3 received_reserved backorder
    expect(Number(row.quantityOnOrder)).toBe(14); // 0 clamped + 14 remaining, closed PO excluded
  });

  it('includes zero-stock products in InventoryReportsService.getInventoryReplenishment despite sparse view', async () => {
    await pg.db.insert(productDefaultBins).values({
      productId: PROD_IDLE,
      locationId: LOC_1,
      binId: BIN_STORAGE,
      isPrimaryPerLocation: true,
      minQuantity: '10',
      maxQuantity: '25',
    });

    const rows = await reportsService.getInventoryReplenishment({});
    expect(rows).toHaveLength(1);
    expect(rows[0].productNumber).toBe('SKU-IDLE');
    expect(Number(rows[0].currentQty)).toBe(0);
    expect(Number(rows[0].deficit)).toBe(10);
    expect(Number(rows[0].suggestedOrderQty)).toBe(25);
  });
});
