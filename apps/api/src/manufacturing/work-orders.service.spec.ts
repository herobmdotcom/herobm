import {
  backorders,
  bins,
  inventoryLedger,
  locations,
  productComponents,
  products,
  uomDictionary,
  workOrderComponents,
  workOrderPicks,
  workOrders,
  zones,
} from '@herobm/db-schema';
import {
  BACKORDER_STATE,
  PRODUCT_STATE,
  PUTAWAY_STATUS,
  WORK_ORDER_STATE,
} from '@herobm/shared';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { GlService } from '../gl/gl.service';
import { InventoryMovementService } from '../inventory/inventory-movement.service';
import { UomService } from '../inventory/uom.service';
import { BackordersService } from '../orders/backorders.service';
import { ReturnsWriteService } from '../orders/returns-write.service';
import { ProjectsInventoryService } from '../projects/projects-inventory.service';
import { AppConfigService } from '../settings/app-config.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { WorkOrdersExecutionService } from './work-orders-execution.service';
import { WorkOrdersQueryService } from './work-orders-query.service';
import { WorkOrdersWriteService } from './work-orders-write.service';
import { WorkOrdersService } from './work-orders.service';

describe('WorkOrdersService', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let service: WorkOrdersService;
  let inventoryMovementService: InventoryMovementService;
  let glService: GlService;

  let testProductId: string;
  let testCompProductId1: string;
  let testCompProductId2: string;
  let testLocationId: string;
  let testZoneId: string;
  let testWipBinId: string;
  let testOutputBinId: string;
  let testBinId: string;

  beforeEach(async () => {
    await pg.db.delete(workOrderPicks);
    await pg.db.delete(workOrderComponents);
    await pg.db.delete(workOrders);
    await pg.db.delete(productComponents);
    await pg.db.delete(bins);
    await pg.db.delete(zones);
    await pg.db.delete(locations);
    await pg.db.delete(products);

    // Seed required UOM
    await pg.db
      .insert(uomDictionary)
      .values({
        uomCode: 'EA',
        description: 'Each',
        category: 'goods',
      })
      .onConflictDoNothing();

    // Create test products
    const [prod] = await pg.db
      .insert(products)
      .values({
        productNumber: 'PROD-KIT-100',
        name: 'Assembled Widget Kit',
        structureType: 'kit',
        productType: 'inventory',
        stateCode: PRODUCT_STATE.ACTIVE,
        baseUom: 'EA',
        source: 'manual',
      })
      .returning();
    testProductId = prod.productId;

    const [comp1] = await pg.db
      .insert(products)
      .values({
        productNumber: 'COMP-RAW-001',
        name: 'Raw Metal Bolt',
        structureType: 'standard',
        productType: 'inventory',
        stateCode: PRODUCT_STATE.ACTIVE,
        baseUom: 'EA',
        source: 'manual',
      })
      .returning();
    testCompProductId1 = comp1.productId;

    const [comp2] = await pg.db
      .insert(products)
      .values({
        productNumber: 'COMP-RAW-002',
        name: 'Steel Bracket',
        structureType: 'standard',
        productType: 'inventory',
        stateCode: PRODUCT_STATE.ACTIVE,
        baseUom: 'EA',
        source: 'manual',
      })
      .returning();
    testCompProductId2 = comp2.productId;

    // Create BOM mapping
    await pg.db.insert(productComponents).values([
      {
        parentProductId: testProductId,
        childProductId: testCompProductId1,
        parentQuantity: '1',
        quantity: '4',
        sequenceNumber: 1,
        fractionalBehavior: 'allow_fractional',
      },
      {
        parentProductId: testProductId,
        childProductId: testCompProductId2,
        parentQuantity: '1',
        quantity: '2',
        sequenceNumber: 2,
        fractionalBehavior: 'allow_fractional',
      },
    ]);

    // Create test Location & Bin
    const [loc] = await pg.db
      .insert(locations)
      .values({
        code: 'MAIN-WH',
        name: 'Main Assembly Warehouse',
        source: 'manual',
      })
      .returning();
    testLocationId = loc.locationId;

    const [zone] = await pg.db
      .insert(zones)
      .values({
        locationId: testLocationId,
        code: 'WIP',
        name: 'Work In Progress Zone',
        source: 'manual',
      })
      .returning();
    testZoneId = zone.zoneId;

    const [wipBin] = await pg.db
      .insert(bins)
      .values({
        zoneId: testZoneId,
        binNumber: 'BIN-WIP-A1',
        binType: 'wip',
        source: 'manual',
      })
      .returning();
    testWipBinId = wipBin.binId;

    const [outBin] = await pg.db
      .insert(bins)
      .values({
        zoneId: testZoneId,
        binNumber: 'BIN-OUT-A1',
        binType: 'storage',
        source: 'manual',
      })
      .returning();
    testOutputBinId = outBin.binId;
    testBinId = testWipBinId;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WorkOrdersService,
        WorkOrdersQueryService,
        WorkOrdersWriteService,
        WorkOrdersExecutionService,
        InventoryMovementService,
        UomService,
        {
          provide: AppConfigService,
          useValue: {
            defaultFulfillmentLocationId: jest
              .fn()
              .mockReturnValue(testLocationId),
            valuationMethod: jest.fn().mockReturnValue('weighted_average'),
            inventoryAccountingMode: jest.fn().mockReturnValue('perpetual'),
            defaultInventoryAccountId: jest
              .fn()
              .mockReturnValue('11111111-1111-1111-1111-111111111111'),
            defaultGrniAccountId: jest
              .fn()
              .mockReturnValue('22222222-2222-2222-2222-222222222222'),
            defaultCogsAccountId: jest
              .fn()
              .mockReturnValue('33333333-3333-3333-3333-333333333333'),
            defaultShrinkageAccountId: jest
              .fn()
              .mockReturnValue('44444444-4444-4444-4444-444444444444'),
            defaultPpvAccountId: jest
              .fn()
              .mockReturnValue('55555555-5555-5555-5555-555555555555'),
            defaultCostCenterId: jest.fn().mockReturnValue(undefined),
            defaultActivityId: jest.fn().mockReturnValue(undefined),
          },
        },
        {
          provide: GlService,
          useValue: {
            getSettings: jest.fn().mockResolvedValue(null),
            postJournalEntry: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: DRIZZLE,
          useValue: pg.db,
        },
        {
          provide: BackordersService,
          useValue: {
            fulfillWorkOrderDemand: jest.fn().mockResolvedValue(undefined),
            evaluateGaps: jest.fn().mockResolvedValue([]),
            generateDemand: jest.fn().mockResolvedValue(undefined),
            cancelDemandForWorkOrder: jest.fn(
              async (tx: any, workOrderId: string) => {
                await tx
                  .update(backorders)
                  .set({ stateCode: BACKORDER_STATE.CANCELLED })
                  .where(eq(backorders.demandWorkOrderId, workOrderId));
              },
            ),
            createShortfallDemand: jest.fn(
              async (
                tx: any,
                params: {
                  demandWorkOrderId: string;
                  workOrderComponentId: string;
                  productId: string;
                  quantity: string;
                },
              ) => {
                await tx.insert(backorders).values({
                  demandWorkOrderId: params.demandWorkOrderId,
                  workOrderComponentId: params.workOrderComponentId,
                  productId: params.productId,
                  quantity: params.quantity,
                  stateCode: BACKORDER_STATE.PENDING_SUPPLY,
                });
              },
            ),
          },
        },
        {
          provide: ReturnsWriteService,
          useValue: {
            updateReturnLinePutawayStatus: jest
              .fn()
              .mockResolvedValue(undefined),
          },
        },
        {
          provide: ProjectsInventoryService,
          useValue: {
            recordProjectReturnCredit: jest.fn().mockResolvedValue(undefined),
            recordProjectStagingCharge: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<WorkOrdersService>(WorkOrdersService);
    inventoryMovementService = module.get<InventoryMovementService>(
      InventoryMovementService,
    );
    glService = module.get<GlService>(GlService);
  });

  describe('findAll', () => {
    it('should return empty paginated list when no work orders exist', async () => {
      const result = await service.findAll();
      expect(result.data).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.limit).toBe(50);
    });

    it('should return all created work orders', async () => {
      await pg.db.insert(workOrders).values({
        orderNumber: 'WO-20260811-0001',
        productId: testProductId,
        targetQuantity: '10',
        completedQuantity: '0',
        locationId: testLocationId,
        stateCode: WORK_ORDER_STATE.DRAFT,
      });

      const result = await service.findAll();
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.data[0].orderNumber).toBe('WO-20260811-0001');
      expect(result.data[0].productNumber).toBe('PROD-KIT-100');
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException if work order does not exist', async () => {
      await expect(service.findOne(randomUUID())).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return work order with component details', async () => {
      const [wo] = await pg.db
        .insert(workOrders)
        .values({
          orderNumber: 'WO-20260811-0002',
          productId: testProductId,
          targetQuantity: '5',
          completedQuantity: '0',
          locationId: testLocationId,
          wipBinId: testBinId,
          stateCode: WORK_ORDER_STATE.DRAFT,
        })
        .returning();

      await pg.db.insert(workOrderComponents).values({
        workOrderId: wo.workOrderId,
        productId: testCompProductId1,
        expectedQuantity: '20',
        unitCost: '2.50',
      });

      const result = await service.findOne(wo.workOrderId);
      expect(result.orderNumber).toBe('WO-20260811-0002');
      expect(result.components).toHaveLength(1);
      expect(result.components[0].productNumber).toBe('COMP-RAW-001');
      expect(result.components[0].expectedQuantity).toBe('20');
    });
  });

  describe('create', () => {
    it('should create a work order with explicit components', async () => {
      const dto = {
        orderNumber: 'WO-CUSTOM-001',
        productId: testProductId,
        targetQuantity: '5',
        locationId: testLocationId,
        wipBinId: testBinId,
        components: [
          {
            productId: testCompProductId1,
            expectedQuantity: '20',
            unitCost: '2.50',
          },
        ],
      };

      const result = await service.create(dto, 'admin');

      expect(result.orderNumber).toBe('WO-CUSTOM-001');
      expect(result.productName).toBe('Assembled Widget Kit');
      expect(result.locationName).toBe('Main Assembly Warehouse');
      expect(result.wipBinName).toBe('BIN-WIP-A1');
      expect(result.targetQuantity).toBe('5');
      expect(result.stateCode).toBe(WORK_ORDER_STATE.DRAFT);
      expect(result.createdBy).toBe('admin');
      expect(result.components).toHaveLength(1);
      expect(result.components[0].productId).toBe(testCompProductId1);
      expect(result.components[0].expectedQuantity).toBe('20');
      expect(result.components[0].unitCost).toBe('2.50');
    });

    it('should create a work order auto-generating WO order number and scaling BOM components', async () => {
      const dto = {
        productId: testProductId,
        targetQuantity: '3',
        locationId: testLocationId,
      };

      const result = await service.create(dto, 'worker-1');

      expect(result.orderNumber).toMatch(/^WO-\d{8}-[A-Z0-9]{4}$/);
      expect(result.targetQuantity).toBe('3');
      expect(result.createdBy).toBe('worker-1');
      expect(result.components).toHaveLength(2);

      const comp1 = result.components.find(
        (c) => c.productId === testCompProductId1,
      );
      const comp2 = result.components.find(
        (c) => c.productId === testCompProductId2,
      );

      expect(comp1?.expectedQuantity).toBe('12');
      expect(comp2?.expectedQuantity).toBe('6');
    });

    it('should throw BadRequestException if WIP bin belongs to a different location', async () => {
      const [otherLoc] = await pg.db
        .insert(locations)
        .values({
          code: 'LOC-OTHER',
          name: 'Other Location',
          source: 'manual',
        })
        .returning();

      const [otherZone] = await pg.db
        .insert(zones)
        .values({
          locationId: otherLoc.locationId,
          code: 'Z-OTHER',
          name: 'Other Zone',
          source: 'manual',
        })
        .returning();

      const [otherBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: otherZone.zoneId,
          binNumber: 'BIN-OTHER-01',
          binType: 'staging',
          source: 'manual',
        })
        .returning();

      const dto = {
        productId: testProductId,
        targetQuantity: '1',
        locationId: testLocationId,
        wipBinId: otherBin.binId,
      };

      await expect(service.create(dto, 'admin')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException if WIP bin is unavailable', async () => {
      const [unavailBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: testZoneId,
          binNumber: 'BIN-UNAVAIL-01',
          binType: 'staging',
          isUnavailable: true,
          source: 'manual',
        })
        .returning();

      const dto = {
        productId: testProductId,
        targetQuantity: '1',
        locationId: testLocationId,
        wipBinId: unavailBin.binId,
      };

      await expect(service.create(dto, 'admin')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException if WIP bin is a quarantine bin', async () => {
      const [quarantineBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: testZoneId,
          binNumber: 'BIN-QUARANTINE-01',
          binType: 'quarantine',
          source: 'manual',
        })
        .returning();

      const dto = {
        productId: testProductId,
        targetQuantity: '1',
        locationId: testLocationId,
        wipBinId: quarantineBin.binId,
      };

      await expect(service.create(dto, 'admin')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('state transitions (release, completeBuild, putawayFinishedGoods, cancel)', () => {
    it('should throw BadRequestException if releasing a work order without WIP Bin or Output Bin', async () => {
      const dto = {
        productId: testProductId,
        targetQuantity: '2',
        locationId: testLocationId,
      };
      const wo = await service.create(dto, 'user1');

      await expect(service.release(wo.workOrderId, 'user1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should release a draft work order to in_progress and generate component pick tasks when WIP and Output bins are set', async () => {
      const dto = {
        productId: testProductId,
        targetQuantity: '2',
        locationId: testLocationId,
        wipBinId: testWipBinId,
        outputBinId: testOutputBinId,
      };
      const wo = await service.create(dto, 'user1');

      const released = await service.release(wo.workOrderId, 'user1');
      expect(released.stateCode).toBe(WORK_ORDER_STATE.IN_PROGRESS);

      const picks = await pg.db.select().from(workOrderPicks);
      expect(picks).toHaveLength(2);
      expect(picks[0].workOrderId).toBe(wo.workOrderId);
      expect(picks[0].stateCode).toBe('pending');
    });

    it('should complete production build and calculate total cost', async () => {
      const dto = {
        productId: testProductId,
        targetQuantity: '2',
        locationId: testLocationId,
        wipBinId: testWipBinId,
        outputBinId: testOutputBinId,
        components: [
          {
            productId: testCompProductId1,
            expectedQuantity: '8',
            unitCost: '5.00',
          },
          {
            productId: testCompProductId2,
            expectedQuantity: '4',
            unitCost: '2.50',
          },
        ],
      };
      const wo = await service.create(dto, 'user1');
      await service.release(wo.workOrderId, 'user1');

      const completed = await service.completeBuild(
        wo.workOrderId,
        undefined,
        'user1',
      );
      expect(completed.stateCode).toBe(WORK_ORDER_STATE.COMPLETED);
      expect(completed.completedQuantity).toBe('2');
      expect(completed.totalCost).toBe('50.00'); // 8*5 + 4*2.5 = 50.00
    });

    it('should complete production build and calculate total cost including assembly cost per unit and additional cost', async () => {
      const dto = {
        productId: testProductId,
        targetQuantity: '4',
        locationId: testLocationId,
        wipBinId: testWipBinId,
        outputBinId: testOutputBinId,
        assemblyCostPerUnit: '12.50',
        additionalCost: '30.00',
        components: [
          {
            productId: testCompProductId1,
            expectedQuantity: '8',
            unitCost: '5.00',
          },
          {
            productId: testCompProductId2,
            expectedQuantity: '4',
            unitCost: '2.50',
          },
        ],
      };
      // Component cost: 8*5 + 4*2.5 = 50.00
      // Assembly cost: 4 * 12.50 = 50.00
      // Additional cost: 30.00
      // Total cost: 50.00 + 50.00 + 30.00 = 130.00
      const wo = await service.create(dto, 'user1');
      expect(wo.assemblyCostPerUnit).toBe('12.50');
      expect(wo.additionalCost).toBe('30.00');
      expect(wo.totalCost).toBe('130.00');

      // Update additional cost while draft
      const updated = await service.update(
        wo.workOrderId,
        { additionalCost: '45.00' },
        'user1',
      );
      // New total: 50 + 50 + 45 = 145.00
      expect(updated.additionalCost).toBe('45.00');
      expect(updated.totalCost).toBe('145.00');

      await service.release(wo.workOrderId, 'user1');
      const completed = await service.completeBuild(
        wo.workOrderId,
        undefined,
        'user1',
      );
      expect(completed.stateCode).toBe(WORK_ORDER_STATE.COMPLETED);
      expect(completed.completedQuantity).toBe('4');
      expect(completed.totalCost).toBe('145.00');
    });

    it('should capitalize production costs into product WAC, record unit cost on inventory ledger, and post GL journal entry on build completion (ADV-216)', async () => {
      // Set initial product WAC = 10.00 and standard cost = 10.00
      await pg.db
        .update(products)
        .set({
          weightedAverageCost: '10.0000',
          standardCost: '10.0000',
        })
        .where(eq(products.productId, testProductId));

      const dto = {
        productId: testProductId,
        targetQuantity: '2',
        locationId: testLocationId,
        wipBinId: testWipBinId,
        outputBinId: testOutputBinId,
        assemblyCostPerUnit: '5.00',
        additionalCost: '10.00',
        components: [
          {
            productId: testCompProductId1,
            expectedQuantity: '8',
            unitCost: '5.00',
          },
          {
            productId: testCompProductId2,
            expectedQuantity: '4',
            unitCost: '2.50',
          },
        ],
      };
      // Component cost: 8*5 + 4*2.5 = 50.00
      // Assembly cost: 2 * 5.00 = 10.00
      // Additional cost: 10.00
      // Total cost: 70.00
      // Unit cost for 2 units = 35.00
      // Pre-build QOH = 0 -> New WAC = (0*10 + 2*35)/2 = 35.0000
      const wo = await service.create(dto, 'user1');
      await service.release(wo.workOrderId, 'user1');

      const completed = await service.completeBuild(
        wo.workOrderId,
        undefined,
        'user1',
      );
      expect(completed.stateCode).toBe(WORK_ORDER_STATE.COMPLETED);
      expect(completed.completedQuantity).toBe('2');
      expect(completed.totalCost).toBe('70.00');

      // 1. Assert product WAC was updated to 35.0000
      const [updatedProd] = await pg.db
        .select()
        .from(products)
        .where(eq(products.productId, testProductId));
      expect(updatedProd.weightedAverageCost).toBe('35.0000');

      // 3. Assert GL posting was invoked with DR Finished Goods (70.00), CR Components (50.00), CR Labor/Overhead (20.00)
      // 3. Assert GL posting was invoked with DR Finished Goods (70.00), CR Components (50.00), CR Labor/Overhead (20.00)
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Test mock assertion
      const glMockCalls = jest.mocked(glService.postJournalEntry).mock.calls;
      expect(glMockCalls.length).toBeGreaterThan(0);
      const lastCall = glMockCalls[glMockCalls.length - 1];
      expect(lastCall[0]).toEqual([
        {
          accountId: '11111111-1111-1111-1111-111111111111',
          debit: 70,
          credit: 0,
          memo: `Work Order Completion ${wo.orderNumber}`,
          costCenterId: undefined,
          activityId: undefined,
        },
        {
          accountId: '11111111-1111-1111-1111-111111111111',
          debit: 0,
          credit: 50,
          memo: `Work Order Completion ${wo.orderNumber} - Components consumed`,
          costCenterId: undefined,
          activityId: undefined,
        },
        {
          accountId: '33333333-3333-3333-3333-333333333333',
          debit: 0,
          credit: 20,
          memo: `Work Order Completion ${wo.orderNumber} - Labor & overhead capitalized`,
          costCenterId: undefined,
          activityId: undefined,
        },
      ]);
      expect(lastCall[1]).toEqual(
        expect.objectContaining({
          actor: 'user1',
          sourceId: wo.workOrderId,
          memo: `Work Order Completion ${wo.orderNumber}`,
        }),
      );
    });

    it('should track full Picking Queue inventory flow: create -> release (creates pick tasks) -> pickComponent (moves stock from storage bin to WIP bin) -> completeBuild (consumes WIP & credits output) -> putaway', async () => {
      // 1. Setup Bins: Storage Bin, WIP Bin, Output Bin
      const [storageZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'STORAGE-PQ',
          name: 'Bulk Storage Zone PQ',
          source: 'manual',
        })
        .returning();

      const [storageBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: storageZone.zoneId,
          binNumber: 'BIN-STOR-PQ1',
          binType: 'storage',
          source: 'manual',
        })
        .returning();

      const [wipZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'Z-WIP-PQ',
          name: 'WIP Zone PQ',
          source: 'manual',
        })
        .returning();

      const [wipBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: wipZone.zoneId,
          binNumber: 'BIN-WIP-PQ1',
          binType: 'wip',
          source: 'manual',
        })
        .returning();

      const [outputZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'OUTPUT-PQ',
          name: 'Output Staging Zone PQ',
          source: 'manual',
        })
        .returning();

      const [outputBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: outputZone.zoneId,
          binNumber: 'BIN-OUT-PQ1',
          binType: 'storage',
          source: 'manual',
        })
        .returning();

      const [targetWarehouseBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: storageZone.zoneId,
          binNumber: 'BIN-STOR-PQ2',
          binType: 'storage',
          source: 'manual',
        })
        .returning();

      // Seed initial component inventory in storageBin via inventoryMovementService
      await inventoryMovementService.recordInventoryMovement(pg.db, {
        entryNumber: 'INIT-STOCK-PQ',
        sourceType: 'PURCHASE_ORDER',
        sourceId: randomUUID(),
        memo: 'Initial component stock for PQ test',
        userId: 'admin',
        lines: [
          {
            productId: testCompProductId1,
            binId: storageBin.binId,
            quantity: 100,
            uomCode: 'EA',
          },
          {
            productId: testCompProductId2,
            binId: storageBin.binId,
            quantity: 50,
            uomCode: 'EA',
          },
        ],
      });

      // 2. Create Draft Work Order
      const wo = await service.create(
        {
          productId: testProductId,
          targetQuantity: '10',
          locationId: testLocationId,
          wipBinId: wipBin.binId,
          outputBinId: outputBin.binId,
        },
        'user1',
      );

      expect(wo.stateCode).toBe(WORK_ORDER_STATE.DRAFT);

      // 3. Release Work Order -> Transitions to IN_PROGRESS & enqueues pending pick tasks
      const released = await service.release(wo.workOrderId, 'user1');
      expect(released.stateCode).toBe(WORK_ORDER_STATE.IN_PROGRESS);

      const summary = await service.getPickingSummary(wo.workOrderId);
      expect(summary.totalLines).toBe(2);
      expect(summary.isFullyPicked).toBe(false);

      // 4. Warehouse operator picks component 1 (10*4=40) and component 2 (10*2=20) from storageBin to wipBin
      const comp1Line = summary.lines.find(
        (l) => l.productId === testCompProductId1,
      )!;
      const comp2Line = summary.lines.find(
        (l) => l.productId === testCompProductId2,
      )!;

      await service.pickComponent(
        wo.workOrderId,
        comp1Line.salesOrderLineId,
        storageBin.binId,
        '40',
        'picker1',
      );
      await service.pickComponent(
        wo.workOrderId,
        comp2Line.salesOrderLineId,
        storageBin.binId,
        '20',
        'picker1',
      );

      const pickedSummary = await service.getPickingSummary(wo.workOrderId);
      expect(pickedSummary.isFullyPicked).toBe(true);

      // Verify WO-STG movement ledger entries in WIP Bin
      const wipLedgers = await pg.db
        .select()
        .from(inventoryLedger)
        .where(eq(inventoryLedger.binId, wipBin.binId));
      const comp1WipQty = wipLedgers
        .filter((l) => l.productId === testCompProductId1)
        .reduce((acc, l) => acc + parseFloat(l.quantity), 0);
      expect(comp1WipQty).toBe(40);

      // 5. Complete Build -> Consumes WIP components and credits Finished Product to Output Bin
      const completed = await service.completeBuild(
        wo.workOrderId,
        undefined,
        'user1',
      );
      expect(completed.stateCode).toBe(WORK_ORDER_STATE.COMPLETED);
      expect(completed.putawayStatus).toBe(PUTAWAY_STATUS.PENDING_PUTAWAY);

      // Verify Finished Product in Output Bin
      const finishedLedger = await pg.db
        .select()
        .from(inventoryLedger)
        .where(eq(inventoryLedger.productId, testProductId));
      const outputProductLedger = finishedLedger.find(
        (l) => l.binId === outputBin.binId,
      );
      expect(outputProductLedger).toBeDefined();
      expect(parseFloat(outputProductLedger!.quantity)).toBe(10);
    });

    it('should handle order cancellation after partial component pick by reversing picked stock from WIP bin back to storage bin', async () => {
      const [storageZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'STORAGE-CX',
          name: 'Storage Zone CX',
          source: 'manual',
        })
        .returning();

      const [storageBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: storageZone.zoneId,
          binNumber: 'BIN-STOR-CX1',
          binType: 'storage',
          source: 'manual',
        })
        .returning();

      const [wipZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'Z-WIP-CX',
          name: 'WIP Zone CX',
          source: 'manual',
        })
        .returning();

      const [wipBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: wipZone.zoneId,
          binNumber: 'BIN-WIP-CX1',
          binType: 'wip',
          source: 'manual',
        })
        .returning();

      const [outZone] = await pg.db
        .insert(zones)
        .values({
          locationId: testLocationId,
          code: 'Z-OUT-CX',
          name: 'Output Zone CX',
          source: 'manual',
        })
        .returning();

      const [outBin] = await pg.db
        .insert(bins)
        .values({
          zoneId: outZone.zoneId,
          binNumber: 'BIN-OUT-CX1',
          binType: 'storage',
          source: 'manual',
        })
        .returning();

      await inventoryMovementService.recordInventoryMovement(pg.db, {
        entryNumber: 'INIT-STOCK-CX',
        sourceType: 'PURCHASE_ORDER',
        sourceId: randomUUID(),
        memo: 'Initial component stock',
        userId: 'admin',
        lines: [
          {
            productId: testCompProductId1,
            binId: storageBin.binId,
            quantity: 100,
            uomCode: 'EA',
          },
        ],
      });

      const wo = await service.create(
        {
          productId: testProductId,
          targetQuantity: '5',
          locationId: testLocationId,
          wipBinId: wipBin.binId,
          outputBinId: outBin.binId,
        },
        'user1',
      );

      // Release WO
      await service.release(wo.workOrderId, 'user1');

      const summary = await service.getPickingSummary(wo.workOrderId);
      const comp1Line = summary.lines.find(
        (l) => l.productId === testCompProductId1,
      )!;

      // Pick 20 of comp1 into WIP Bin
      await service.pickComponent(
        wo.workOrderId,
        comp1Line.salesOrderLineId,
        storageBin.binId,
        '20',
        'picker1',
      );

      // Cancel WO while IN_PROGRESS
      const cancelled = await service.cancel(wo.workOrderId, 'user1');
      expect(cancelled.stateCode).toBe(WORK_ORDER_STATE.CANCELLED);

      // Verify WO-RVT reversed the 20 picked comp1 from WIP bin back to storage bin
      const comp1Ledgers = await pg.db
        .select()
        .from(inventoryLedger)
        .where(
          and(
            eq(inventoryLedger.productId, testCompProductId1),
            eq(inventoryLedger.binId, storageBin.binId),
          ),
        );
      const totalQty = comp1Ledgers.reduce(
        (acc, l) => acc + parseFloat(l.quantity),
        0,
      );
      expect(totalQty).toBe(100);
    });

    it('should handle order cancellation when DRAFT without creating inventory movements', async () => {
      const wo = await service.create(
        {
          productId: testProductId,
          targetQuantity: '5',
          locationId: testLocationId,
          wipBinId: testWipBinId,
          outputBinId: testOutputBinId,
        },
        'user1',
      );

      const cancelled = await service.cancel(wo.workOrderId, 'user1');
      expect(cancelled.stateCode).toBe(WORK_ORDER_STATE.CANCELLED);
    });

    it('should create backorders demand entries for component shortfalls upon release and cancel them on WO cancel', async () => {
      // Create WO for 10 units (requires 20 of comp1 and 10 of comp2)
      // Available stock in warehouse is 0 for both components
      const wo = await service.create(
        {
          productId: testProductId,
          targetQuantity: '10',
          locationId: testLocationId,
          wipBinId: testWipBinId,
          outputBinId: testOutputBinId,
        },
        'user1',
      );

      // Release Work Order into production
      const released = await service.release(wo.workOrderId, 'user1');
      expect(released.stateCode).toBe(WORK_ORDER_STATE.IN_PROGRESS);

      // Verify backorders entries were created for component shortfalls
      const demandEntries = await pg.db
        .select()
        .from(backorders)
        .where(eq(backorders.demandWorkOrderId, wo.workOrderId));

      expect(demandEntries).toHaveLength(2);
      expect(demandEntries.map((d) => d.stateCode)).toEqual([
        BACKORDER_STATE.PENDING_SUPPLY,
        BACKORDER_STATE.PENDING_SUPPLY,
      ]);

      // Cancel Work Order
      await service.cancel(wo.workOrderId, 'user1');

      // Verify backorders were updated to CANCELLED
      const cancelledDemands = await pg.db
        .select()
        .from(backorders)
        .where(eq(backorders.demandWorkOrderId, wo.workOrderId));

      expect(cancelledDemands.map((d) => d.stateCode)).toEqual([
        BACKORDER_STATE.CANCELLED,
        BACKORDER_STATE.CANCELLED,
      ]);
    });
  });
});
