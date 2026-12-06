import {
  customerGroups,
  customers,
  discountMatrix,
  locations,
  productGroups,
  products,
  projectBudgetLines,
  projects,
  projectTasks,
  salesEvents,
  salesOrderLineItems,
  salesOrders,
  taxCategories,
  uomDictionary,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  LineType,
  PRODUCT_STATE,
  PROJECT_BILLING_TYPE,
  PROJECT_LINE_TYPE,
  PROJECT_TASK_STATE,
  SystemResource,
} from '@herobm/shared';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { JwtUser } from '../auth/auth-user.decorator';
import { OrderCreationService } from '../orders/order-creation.service';
import { OrderLinesService } from '../orders/order-lines.service';
import { OrderStateService } from '../orders/order-state.service';
import { OrdersCoreService } from '../orders/orders-core.service';
import { OrdersQueryService } from '../orders/orders-query.service';
import { ProjectsBudgetService } from '../projects/projects-budget.service';
import { ProjectsService } from '../projects/projects.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { DiscountControlService } from './discount-control.service';
import { DiscountMatrixService } from './discount-matrix.service';

describe('Discount Limit Enforcement Integration (Orders & Projects)', () => {
  const pg = setupPgliteSuite();

  let matrixService: DiscountMatrixService;
  let controlService: DiscountControlService;
  let orderCreationService: OrderCreationService;
  let orderLinesService: OrderLinesService;
  let projectsService: ProjectsService;
  let projectsBudgetService: ProjectsBudgetService;

  let cgId: string;
  let customerId: string;
  let pgCablesId: string;
  let cableProductId: string;
  let hardwareProductId: string;
  let taxCategoryId: string;
  const locationId = '10000000-0000-4000-8000-000000000001';

  const adminUser: JwtUser = {
    userId: 'u-admin',
    username: 'admin',
    email: 'admin@test.local',
    role: 'admin',
  };

  const salesUser: JwtUser = {
    userId: 'u-sales',
    username: 'salesrep',
    email: 'sales@test.local',
    role: 'sales',
  };

  beforeEach(async () => {
    const mockEnforcer = {
      enforce: jest.fn(
        async (role: string, resource: string, action: string) => {
          const settingsResource: string = SystemResource.SETTINGS;
          return (
            role === 'admin' &&
            resource === settingsResource &&
            action === 'write'
          );
        },
      ),
    };

    matrixService = new DiscountMatrixService(pg.db);
    controlService = new DiscountControlService(
      pg.db,
      matrixService,
      mockEnforcer as never,
    );

    const [gst] = await pg.db.select().from(taxCategories).limit(1);
    taxCategoryId = gst.taxCategoryId;

    await pg.db
      .insert(locations)
      .values({
        locationId,
        code: 'MAIN',
        name: 'Main Warehouse',
        source: 'app',
        createdBy: 'system',
      })
      .onConflictDoNothing();

    await pg.db
      .insert(uomDictionary)
      .values({ uomCode: 'EA', description: 'Each', category: 'unit' })
      .onConflictDoNothing();

    const mockTaxResolution = {
      resolveTaxCategory: jest.fn().mockResolvedValue(taxCategoryId),
      resolveTaxForLine: jest.fn().mockResolvedValue({
        taxCategoryId,
        rate: 10,
        taxProvider: 'internal',
      }),
      resolve: jest.fn().mockResolvedValue({
        taxCategoryId,
        rate: 10,
      }),
    };
    const mockAppConfig = {
      defaultFulfillmentLocationId: () => locationId,
      getAppSettingsRaw: () => ({ creditLimitBehavior: 'soft' }),
      homeCurrency: () => 'AUD',
      taxProviderMappings: () => ({}),
      defaultSalesTaxCategoryId: () => taxCategoryId,
    };
    const mockCreditAssessment = {
      evaluateOrderRisk: jest.fn().mockResolvedValue({
        isBlocked: false,
        reasons: [],
      }),
    };

    const mockCustomersService = {
      findOne: jest.fn(async (id: string) => ({
        customerId: id,
        customerGroupId: cgId,
        stateCode: CUSTOMER_STATE.ACTIVE,
        currencyCode: 'AUD',
        name: 'Test Customer',
        creditLimit: null,
        isOnCreditHold: false,
        tradingTermsId: null,
      })),
      assessRisk: jest.fn().mockResolvedValue({ allowed: true }),
    };
    const mockProductsService = {
      findOne: jest.fn(async (id: string) => ({
        productId: id,
        stateCode: PRODUCT_STATE.ACTIVE,
        structureType: 'standard',
        productType: 'inventory',
        baseUom: 'EA',
        name: 'Test Product',
      })),
    };

    const sharedOrderArgs = [
      pg.db,
      {
        findOne: jest.fn().mockResolvedValue({ taxCategoryId, rate: '10' }),
        getById: jest.fn().mockResolvedValue({ taxCategoryId, rate: '10' }),
      },
      mockTaxResolution,
      {},
      mockCustomersService,
      mockCreditAssessment,
      mockProductsService,
      { deleteDemandsForLineIds: jest.fn() },
      mockAppConfig,
      {},
      {},
      {},
      {},
    ] as const;

    const coreService = new (OrdersCoreService as unknown as new (
      ...a: unknown[]
    ) => OrdersCoreService)(...sharedOrderArgs);
    const queryService = new (OrdersQueryService as unknown as new (
      ...a: unknown[]
    ) => OrdersQueryService)(...sharedOrderArgs, coreService);
    const stateService = new (OrderStateService as unknown as new (
      ...a: unknown[]
    ) => OrderStateService)(...sharedOrderArgs, coreService, queryService);

    orderCreationService = new (OrderCreationService as unknown as new (
      ...a: unknown[]
    ) => OrderCreationService)(
      ...sharedOrderArgs,
      coreService,
      queryService,
      stateService,
      controlService,
    );
    orderLinesService = new (OrderLinesService as unknown as new (
      ...a: unknown[]
    ) => OrderLinesService)(
      ...sharedOrderArgs,
      coreService,
      queryService,
      controlService,
    );

    projectsService = new ProjectsService(pg.db, controlService);
    projectsBudgetService = new ProjectsBudgetService(pg.db, controlService);

    await pg.db.delete(discountMatrix);
    await pg.db.delete(projectBudgetLines);
    await pg.db.delete(projectTasks);
    await pg.db.delete(projects);
    await pg.db.delete(salesEvents);
    await pg.db.delete(salesOrderLineItems);
    await pg.db.delete(salesOrders);
    await pg.db.delete(products);
    await pg.db.delete(productGroups);
    await pg.db.delete(customers);
    await pg.db.delete(customerGroups);

    const [cg] = await pg.db
      .insert(customerGroups)
      .values({
        groupCode: 'TRADE',
        name: 'Trade',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: false,
      })
      .returning();
    cgId = cg.customerGroupId;

    const [cust] = await pg.db
      .insert(customers)
      .values({
        customerNumber: 'CUST-DISC-1',
        customerGroupId: cgId,
        stateCode: CUSTOMER_STATE.ACTIVE,
        currencyCode: 'AUD',
        source: 'app',
      })
      .returning();
    customerId = cust.customerId;

    const [pgCables] = await pg.db
      .insert(productGroups)
      .values({ groupCode: 'CABLES', name: 'Cables' })
      .returning();
    pgCablesId = pgCables.productGroupId;

    const [p1] = await pg.db
      .insert(products)
      .values({
        productNumber: 'CBL-100',
        name: 'Cat6 Cable',
        productType: 'inventory',
        structureType: 'standard',
        productGroupId: pgCablesId,
        listPrice: '100.00',
        baseUom: 'EA',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
      })
      .returning();
    cableProductId = p1.productId;

    const [p2] = await pg.db
      .insert(products)
      .values({
        productNumber: 'HW-100',
        name: 'General Hardware',
        productType: 'inventory',
        structureType: 'standard',
        productGroupId: null,
        listPrice: '50.00',
        baseUom: 'EA',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
      })
      .returning();
    hardwareProductId = p2.productId;
  });

  describe('Sales Orders (OrderCreationService & OrderLinesService)', () => {
    it('blocks over-cap order creation for sales, allows admin override with audit fields, and lets sales edit qty on overridden line', async () => {
      // Global fallback 15%, Cables product group cap 5%
      await matrixService.create({ maxDiscountPercentage: '15.00' }, 'admin');
      await matrixService.create(
        { productGroupId: pgCablesId, maxDiscountPercentage: '5.00' },
        'admin',
      );

      // 1. Sales user blocked on 10% for Cables (cap 5%)
      await expect(
        orderCreationService.create(
          {
            customerId,
            fulfillmentLocationId: locationId,
            lines: [
              {
                lineType: LineType.PRODUCT,
                productId: cableProductId,
                quantity: '2',
                pricePerUnit: '100.00',
                discountPercentage: '10',
              },
            ],
          },
          salesUser.username,
          salesUser,
        ),
      ).rejects.toThrow(BadRequestException);

      // 2. Sales user attempting override -> 403 Forbidden
      await expect(
        orderCreationService.create(
          {
            customerId,
            fulfillmentLocationId: locationId,
            discountOverrideReason: 'Trying to bypass',
            lines: [
              {
                lineType: LineType.PRODUCT,
                productId: cableProductId,
                quantity: '2',
                pricePerUnit: '100.00',
                discountPercentage: '10',
              },
            ],
          },
          salesUser.username,
          salesUser,
        ),
      ).rejects.toThrow(ForbiddenException);

      // 3. Admin overrides with reason -> succeeds and stamps override metadata + audit event
      const order = await orderCreationService.create(
        {
          customerId,
          fulfillmentLocationId: locationId,
          discountOverrideReason: 'Approved strategic quote',
          lines: [
            {
              lineType: LineType.PRODUCT,
              productId: cableProductId,
              quantity: '2',
              pricePerUnit: '100.00',
              discountPercentage: '12',
            },
          ],
        },
        adminUser.username,
        adminUser,
      );

      expect(order.discountLimitOverrideAt).toBeTruthy();
      expect(order.discountLimitOverrideBy).toBe('admin');
      expect(order.discountLimitOverrideReason).toBe(
        'Approved strategic quote',
      );

      const events = await pg.db
        .select()
        .from(salesEvents)
        .where(eq(salesEvents.entityId, order.salesOrderId));
      expect(
        (events[0]?.payload as Record<string, unknown>)
          ?.discountLimitOverrideReason,
      ).toBe('Approved strategic quote');

      // 4. Sales user can still edit quantity on the manager-overridden line (leaving discount at 12%)
      const [line] = await pg.db
        .select()
        .from(salesOrderLineItems)
        .where(eq(salesOrderLineItems.salesOrderId, order.salesOrderId));

      await expect(
        orderLinesService.updateLine(
          order.salesOrderId,
          line.salesOrderLineId,
          { quantity: '5' },
          salesUser.username,
          salesUser,
        ),
      ).resolves.toMatchObject({ quantity: '5', discountPercentage: '12' });

      // 5. Sales user CANNOT raise discount from 12% to 13%
      await expect(
        orderLinesService.updateLine(
          order.salesOrderId,
          line.salesOrderLineId,
          { discountPercentage: '13' },
          salesUser.username,
          salesUser,
        ),
      ).rejects.toThrow(BadRequestException);

      // 6. Adding another line within global fallback (15%) succeeds for sales
      await expect(
        orderLinesService.addLine(
          order.salesOrderId,
          {
            lineType: LineType.PRODUCT,
            productId: hardwareProductId,
            quantity: '1',
            pricePerUnit: '50.00',
            discountPercentage: '15',
          },
          salesUser.username,
          salesUser,
        ),
      ).resolves.toMatchObject({ discountPercentage: '15' });
    });
  });

  describe('Projects (ProjectsService & ProjectsBudgetService)', () => {
    it('clamps auto-resolved project default discount and enforces caps + overrides on project header and budget lines', async () => {
      // Customer group default 20%, Global max 10% (customer group has no max -> global fallback 10% clamps default to 10%)
      await matrixService.create({ maxDiscountPercentage: '10.00' }, 'admin');
      await matrixService.create(
        { customerGroupId: cgId, discountPercentage: '20.00' },
        'admin',
      );
      await matrixService.create(
        { productGroupId: pgCablesId, maxDiscountPercentage: '5.00' },
        'admin',
      );

      // 1. Omitting discountPercentage auto-resolves default clamped to global max 10%
      const autoProject = await projectsService.createProject(
        {
          name: 'Auto-Clamped Project',
          customerId,
          currencyCode: 'AUD',
          billingType: PROJECT_BILLING_TYPE.TIME_AND_MATERIALS,
        },
        salesUser.username,
        undefined,
        salesUser,
      );
      expect(Number(autoProject.discountPercentage)).toBe(10);

      // 2. Explicit over-cap project creation rejected for sales
      await expect(
        projectsService.createProject(
          {
            name: 'Over-Cap Project',
            customerId,
            currencyCode: 'AUD',
            billingType: PROJECT_BILLING_TYPE.TIME_AND_MATERIALS,
            discountPercentage: 18,
          },
          salesUser.username,
          undefined,
          salesUser,
        ),
      ).rejects.toThrow(BadRequestException);

      // 3. Admin overrides project header cap with reason
      const overriddenProject = await projectsService.createProject(
        {
          name: 'Admin Override Project',
          customerId,
          currencyCode: 'AUD',
          billingType: PROJECT_BILLING_TYPE.TIME_AND_MATERIALS,
          discountPercentage: 18,
          discountOverrideReason: 'VIP fixed-bid agreement',
        },
        adminUser.username,
        undefined,
        adminUser,
      );
      expect(Number(overriddenProject.discountPercentage)).toBe(18);
      expect(overriddenProject.discountLimitOverrideBy).toBe('admin');
      expect(overriddenProject.discountLimitOverrideReason).toBe(
        'VIP fixed-bid agreement',
      );

      // 4. Budget line for Cables product enforces 5% product-group cap
      const [task] = await pg.db
        .insert(projectTasks)
        .values({
          projectId: autoProject.projectId,
          taskCode: '1.0',
          name: 'Cabling',
          stateCode: PROJECT_TASK_STATE.NOT_STARTED,
          isMilestone: false,
          isBillable: true,
        })
        .returning();

      await expect(
        projectsBudgetService.createBudgetLine(
          autoProject.projectId,
          {
            projectTaskId: task.projectTaskId,
            lineType: PROJECT_LINE_TYPE.ITEM,
            productId: cableProductId,
            plannedQuantity: 10,
            unitCost: 40,
            unitPrice: 100,
            discountPercentage: 8,
          },
          salesUser.username,
          undefined,
          salesUser,
        ),
      ).rejects.toThrow(BadRequestException);

      // 5. Admin overrides budget line cap -> stamps override on project, and sales can still update plannedQuantity
      const budgetLine = await projectsBudgetService.createBudgetLine(
        autoProject.projectId,
        {
          projectTaskId: task.projectTaskId,
          lineType: PROJECT_LINE_TYPE.ITEM,
          productId: cableProductId,
          plannedQuantity: 10,
          unitCost: 40,
          unitPrice: 100,
          discountPercentage: 8,
          discountOverrideReason: 'Bulk cable discount',
        },
        adminUser.username,
        undefined,
        adminUser,
      );

      await expect(
        projectsBudgetService.updateBudgetLine(
          autoProject.projectId,
          budgetLine.budgetLineId,
          { plannedQuantity: 12 },
          salesUser.username,
          undefined,
          salesUser,
        ),
      ).resolves.toMatchObject({
        plannedQuantity: '12',
        discountPercentage: '8.00',
      });
    });
  });
});
