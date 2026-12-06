import {
  customerGroups,
  customers,
  discountMatrix,
  productGroups,
  products,
  uomDictionary,
} from '@herobm/db-schema';
import { CUSTOMER_STATE, PRODUCT_STATE, SystemResource } from '@herobm/shared';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { JwtUser } from '../auth/auth-user.decorator';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { DiscountControlService } from './discount-control.service';
import { DiscountMatrixService } from './discount-matrix.service';

describe('DiscountMatrixService & DiscountControlService', () => {
  const pg = setupPgliteSuite();
  let matrixService: DiscountMatrixService;
  let controlService: DiscountControlService;
  let mockEnforcer: { enforce: jest.Mock };

  let cgId: string;
  let customerId: string;
  let pgCablesId: string;
  let pgHardwareId: string;
  let cableProductId: string;
  let hardwareProductId: string;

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
    mockEnforcer = {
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DiscountMatrixService,
        DiscountControlService,
        { provide: DRIZZLE, useValue: pg.db },
        { provide: CASBIN_ENFORCER, useValue: mockEnforcer },
      ],
    }).compile();

    matrixService = module.get(DiscountMatrixService);
    controlService = module.get(DiscountControlService);

    await pg.db.delete(discountMatrix);
    await pg.db.delete(products);
    await pg.db.delete(productGroups);
    await pg.db.delete(customers);
    await pg.db.delete(customerGroups);

    await pg.db
      .insert(uomDictionary)
      .values({ uomCode: 'EA', description: 'Each', category: 'unit' })
      .onConflictDoNothing();

    const [cg] = await pg.db
      .insert(customerGroups)
      .values({
        groupCode: 'VIP',
        name: 'VIP Customers',
        stateCode: CUSTOMER_STATE.ACTIVE,
        isOnCreditHold: false,
      })
      .returning();
    cgId = cg.customerGroupId;

    const [cust] = await pg.db
      .insert(customers)
      .values({
        customerNumber: 'CUST-100',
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

    const [pgHardware] = await pg.db
      .insert(productGroups)
      .values({ groupCode: 'HW', name: 'Hardware' })
      .returning();
    pgHardwareId = pgHardware.productGroupId;

    const [p1] = await pg.db
      .insert(products)
      .values({
        productNumber: 'CBL-001',
        name: 'Cat6 Cable',
        productType: 'inventory',
        structureType: 'standard',
        productGroupId: pgCablesId,
        baseUom: 'EA',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
      })
      .returning();
    cableProductId = p1.productId;

    const [p2] = await pg.db
      .insert(products)
      .values({
        productNumber: 'HW-001',
        name: 'Mounting Bracket',
        productType: 'inventory',
        structureType: 'standard',
        productGroupId: pgHardwareId,
        baseUom: 'EA',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
      })
      .returning();
    hardwareProductId = p2.productId;
  });

  describe('DiscountMatrixService CRUD & constraints', () => {
    it('creates global, product-group, and cap-only rules and rejects duplicate global rows', async () => {
      const globalRule = await matrixService.create(
        { maxDiscountPercentage: '15.00' },
        'admin',
      );
      expect(globalRule.customerId).toBeNull();
      expect(globalRule.customerGroupId).toBeNull();
      expect(globalRule.productGroupId).toBeNull();
      expect(globalRule.discountPercentage).toBeNull();
      expect(globalRule.maxDiscountPercentage).toBe('15.00');

      const pgRule = await matrixService.create(
        { productGroupId: pgCablesId, maxDiscountPercentage: '5.00' },
        'admin',
      );
      expect(pgRule.productGroupId).toBe(pgCablesId);

      // Duplicate NULL × NULL × NULL must violate NULL-safe unique index
      await expect(
        matrixService.create({ maxDiscountPercentage: '20.00' }, 'admin'),
      ).rejects.toThrow();
    });

    it('rejects rules where default discount exceeds max discount', async () => {
      await expect(
        matrixService.create({
          customerGroupId: cgId,
          discountPercentage: '25.00',
          maxDiscountPercentage: '20.00',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects empty rules with neither default nor max', async () => {
      await expect(
        matrixService.create({ customerGroupId: cgId }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('DiscountControlService specificity & enforcement', () => {
    it('enforces global fallback when no more specific rule exists', async () => {
      await matrixService.create({ maxDiscountPercentage: '10.00' }, 'admin');

      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [{ productId: hardwareProductId, requestedDiscount: '10' }],
        }),
      ).resolves.toMatchObject({ overridden: false });

      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [{ productId: hardwareProductId, requestedDiscount: '12' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('overrides global fallback with a higher single-axis rule and takes min() across axes', async () => {
      await matrixService.create({ maxDiscountPercentage: '10.00' }, 'admin');
      await matrixService.create(
        { customerGroupId: cgId, maxDiscountPercentage: '25.00' },
        'admin',
      );
      await matrixService.create(
        { productGroupId: pgCablesId, maxDiscountPercentage: '12.00' },
        'admin',
      );

      // Hardware has no PG rule -> VIP 25% overrides Global 10%
      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [{ productId: hardwareProductId, requestedDiscount: '25' }],
        }),
      ).resolves.toMatchObject({ overridden: false });

      // Cables has PG 12% and VIP 25% -> min(25, 12) = 12%
      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [{ productId: cableProductId, requestedDiscount: '15' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows explicit intersection to override single-axis caps', async () => {
      await matrixService.create(
        { productGroupId: pgCablesId, maxDiscountPercentage: '5.00' },
        'admin',
      );
      await matrixService.create(
        {
          customerId,
          productGroupId: pgCablesId,
          maxDiscountPercentage: '18.00',
        },
        'admin',
      );

      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [{ productId: cableProductId, requestedDiscount: '18' }],
        }),
      ).resolves.toMatchObject({ overridden: false });
    });

    it('permits settings:write users to override with a reason and blocks unauthorized overrides', async () => {
      await matrixService.create({ maxDiscountPercentage: '10.00' }, 'admin');

      // Sales user with reason -> 403 Forbidden
      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          overrideReason: 'Special deal',
          lines: [{ productId: hardwareProductId, requestedDiscount: '25' }],
        }),
      ).rejects.toThrow(ForbiddenException);

      // Admin user with restricted API key scope -> 403 Forbidden
      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: {
            ...adminUser,
            authType: 'api_key',
            scopes: [
              { resource: SystemResource.SALES_ORDERS, action: 'write' },
            ],
          },
          overrideReason: 'API key attempt',
          lines: [{ productId: hardwareProductId, requestedDiscount: '25' }],
        }),
      ).rejects.toThrow(ForbiddenException);

      // Admin user with reason -> allowed + returns override record
      const result = await controlService.assertDiscountsWithinLimits({
        customerId,
        user: adminUser,
        overrideReason: 'Strategic renewal',
        lines: [{ productId: hardwareProductId, requestedDiscount: '25' }],
      });
      expect(result.overridden).toBe(true);
      expect(result.overrideBy).toBe('admin');
      expect(result.overrideReason).toBe('Strategic renewal');
      expect(result.violations).toHaveLength(1);
    });

    it('allows non-privileged users to keep or reduce an existing manager-overridden discount', async () => {
      await matrixService.create({ maxDiscountPercentage: '10.00' }, 'admin');

      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [
            {
              productId: hardwareProductId,
              requestedDiscount: '25',
              existingDiscount: '25',
            },
          ],
        }),
      ).resolves.toMatchObject({ overridden: false });

      await expect(
        controlService.assertDiscountsWithinLimits({
          customerId,
          user: salesUser,
          lines: [
            {
              productId: hardwareProductId,
              requestedDiscount: '26',
              existingDiscount: '25',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
