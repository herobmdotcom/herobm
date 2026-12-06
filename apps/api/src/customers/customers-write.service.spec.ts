import * as fs from 'fs';
import * as path from 'path';
import { customers, organizations } from '@herobm/db-schema';
import { CUSTOMER_STATE, ORGANIZATION_STATE } from '@herobm/shared';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { CustomersWriteService } from './customers-write.service';

describe('CustomersWriteService', () => {
  const pg = setupPgliteSuite();
  let service: CustomersWriteService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersWriteService,
        { provide: DRIZZLE, useValue: pg.db },
        {
          provide: AppConfigService,
          useValue: {
            homeCurrency: () => 'EUR',
            taxProviderMappings: () => ({}),
          },
        },
        {
          provide: 'CASBIN_ENFORCER',
          useValue: { enforce: jest.fn().mockResolvedValue(true) },
        },
      ],
    }).compile();

    service = module.get<CustomersWriteService>(CustomersWriteService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('create', () => {
    it('should create a new customer', async () => {
      const result = await service.create(
        {
          customerNumber: 'TEST001',
          name: 'Test',
          currencyCode: 'EUR',
          billingAddressCountry: 'AU',
        },
        'actor',
      );

      expect(result.customerNumber).toBe('TEST001');

      const rows = await pg.db
        .select()
        .from(customers)
        .where(eq(customers.customerNumber, 'TEST001'));
      expect(rows).toHaveLength(1);
    });

    it('should throw BadRequestException if customerNumber exists (manual check)', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Existing',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'TEST001',
        currencyCode: 'EUR',
        stateCode: CUSTOMER_STATE.DRAFT,
        source: 'app',
        createdBy: 'system',
      });

      await expect(
        service.create(
          {
            customerNumber: 'TEST001',
            name: 'Test',
            currencyCode: 'EUR',
            billingAddressCountry: 'AU',
          },
          'actor',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw native PG unique violation error (23505) if manual check is bypassed', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'First',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'UNQ-001',
        currencyCode: 'EUR',
        stateCode: CUSTOMER_STATE.DRAFT,
        source: 'app',
        createdBy: 'system',
      });

      // Directly call DB to bypass service's manual existence check
      try {
        const [act2] = await pg.db
          .insert(organizations)
          .values({
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name: 'Duplicate',
            headquartersAddressLine1: 'AU',
            isTaxRegistered: false,
          })
          .returning();

        await pg.db.insert(customers).values({
          organizationId: act2.organizationId,
          customerNumber: 'UNQ-001',
          currencyCode: 'EUR',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        });
        fail('Should have thrown unique violation');
      } catch (e: unknown) {
        const code =
          (e as { code?: string; cause?: { code?: string } }).code ||
          (e as { code?: string; cause?: { code?: string } }).cause?.code;
        expect(code).toBe('23505');
      }
    });

    it('should propagate native unique violation error when manual check is bypassed', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'First',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(customers).values({
        organizationId: act.organizationId,
        customerNumber: 'CONFLICT-001',
        currencyCode: 'EUR',
        stateCode: CUSTOMER_STATE.DRAFT,
        source: 'app',
        createdBy: 'system',
      });

      // Let's spy on the select and return nothing to bypass manual check
      jest.spyOn(pg.db, 'select').mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            limit: jest.fn().mockResolvedValueOnce([]),
          }),
        }),
      } as never);

      try {
        await service.create(
          {
            customerNumber: 'CONFLICT-001',
            name: 'Duplicate',
            currencyCode: 'EUR',
            billingAddressCountry: 'AU',
          },
          'actor',
        );
        fail('Should have thrown unique violation');
      } catch (e: unknown) {
        const code =
          (e as { code?: string; cause?: { code?: string } }).code ||
          (e as { code?: string; cause?: { code?: string } }).cause?.code;
        expect(code).toBe('23505');
      }
    });
  });

  describe('update', () => {
    it('should update an existing customer', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Old',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'TEST001',
          currencyCode: 'EUR',
          stateCode: CUSTOMER_STATE.DRAFT,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const result = await service.update(
        acc.customerId,
        { name: 'New' },
        'actor',
        'admin',
      );

      const updatedActor = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, act.organizationId));
      expect(updatedActor[0].name).toBe('New');
    });

    it('should persist all organization-backed contact and billing fields (emailAddress1, telephone1, fax, address)', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Acme Pty Ltd',
          headquartersAddressLine1: '1 Old Rd',
          headquartersCountry: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [acc] = await pg.db
        .insert(customers)
        .values({
          organizationId: act.organizationId,
          customerNumber: 'TEST-ORG-001',
          currencyCode: 'AUD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          source: 'app',
          createdBy: 'system',
        })
        .returning();

      const updated = await service.update(
        acc.customerId,
        {
          name: 'Acme Industrial Pty Ltd',
          businessNumber: '12 345 678 901',
          isTaxRegistered: true,
          billingAddressLine1: '42 Hydraulic Way',
          billingAddressLine2: 'Suite 3',
          billingAddressCity: 'Melbourne',
          billingAddressStateOrProvince: 'VIC',
          billingAddressPostalCode: '3000',
          billingAddressCountry: 'AU',
          telephone1: ' +61 3 9000 1234 ',
          fax: ' +61 3 9000 1235 ',
          emailAddress1: ' billing@acme.example.com ',
        },
        'actor',
        'admin',
      );

      expect(updated.emailAddress1).toBe('billing@acme.example.com');
      expect(updated.telephone1).toBe('+61 3 9000 1234');
      expect(updated.fax).toBe('+61 3 9000 1235');
      expect(updated.billingAddressLine1).toBe('42 Hydraulic Way');

      const [orgRow] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, act.organizationId));

      expect(orgRow.name).toBe('Acme Industrial Pty Ltd');
      expect(orgRow.businessNumber).toBe('12 345 678 901');
      expect(orgRow.isTaxRegistered).toBe(true);
      expect(orgRow.headquartersAddressLine1).toBe('42 Hydraulic Way');
      expect(orgRow.headquartersAddressLine2).toBe('Suite 3');
      expect(orgRow.headquartersCity).toBe('Melbourne');
      expect(orgRow.headquartersStateOrProvince).toBe('VIC');
      expect(orgRow.headquartersPostalCode).toBe('3000');
      expect(orgRow.headquartersCountry).toBe('AU');
      expect(orgRow.telephone).toBe('+61 3 9000 1234');
      expect(orgRow.fax).toBe('+61 3 9000 1235');
      expect(orgRow.email).toBe('billing@acme.example.com');

      // Clearing emailAddress1 to empty string/null should persist null and return null
      const cleared = await service.update(
        acc.customerId,
        { emailAddress1: '' },
        'actor',
        'admin',
      );
      expect(cleared.emailAddress1).toBeNull();

      const [orgRowAfterClear] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, act.organizationId));
      expect(orgRowAfterClear.email).toBeNull();
    });

    it('should cover and persist every scalar/org property declared on UpdateCustomerDto in OpenAPI', async () => {
      const openapiPath = path.resolve(
        __dirname,
        '../../../../docs/developers/openapi.json',
      );
      const spec = JSON.parse(fs.readFileSync(openapiPath, 'utf8'));
      const dtoProps = Object.keys(
        spec.components?.schemas?.UpdateCustomerDto?.properties || {},
      );
      expect(dtoProps.length).toBeGreaterThan(0);

      const created = await service.create(
        {
          customerNumber: 'RT-CUST-001',
          name: 'Initial Customer',
          currencyCode: 'AUD',
          billingAddressCountry: 'AU',
        },
        'actor',
      );

      // Relational FK fields tested as null here (no FK target needed); immutable org link excluded
      const immutableOrFkKeys = new Set([
        'organizationId',
        'customerGroupId',
        'taxPositionId',
        'tradingTermsId',
        'parentCustomerId',
      ]);

      const fullPayload = {
        customerNumber: 'RT-CUST-001-UPDATED',
        name: 'RoundTrip Customer Ltd',
        billingAddressLine1: '10 RoundTrip Ave',
        billingAddressLine2: 'Level 2',
        billingAddressCity: 'Brisbane',
        billingAddressStateOrProvince: 'QLD',
        billingAddressPostalCode: '4000',
        billingAddressCountry: 'AU',
        telephone1: '+61 7 3000 1111',
        fax: '+61 7 3000 1112',
        emailAddress1: 'roundtrip@customer.example.com',
        currencyCode: 'USD',
        notes: 'Round trip note',
        bankAccountName: 'RT Bank',
        bankBsb: '062-000',
        bankAccountNumber: '12345678',
        businessNumber: '55 666 777 888',
        isTaxRegistered: true,
        creditLimit: '25000.00',
        isOnCreditHold: true,
        overrideCreditHoldUntil: new Date('2027-01-15T00:00:00.000Z'),
        earlyPaymentDiscount: '2.50',
        earlyPaymentDiscountDays: 10,
        stateCode: CUSTOMER_STATE.INACTIVE,
        metadata: { tier: 'gold' },
      };

      const uncovered = dtoProps.filter(
        (p) => !immutableOrFkKeys.has(p) && !(p in fullPayload),
      );
      expect(uncovered).toEqual([]);

      const updated = await service.update(
        created.customerId,
        fullPayload,
        'actor',
        'admin',
      );

      const [custRow] = await pg.db
        .select()
        .from(customers)
        .where(eq(customers.customerId, created.customerId));
      const [orgRow] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, created.organizationId!));

      expect(updated.emailAddress1).toBe(fullPayload.emailAddress1);
      expect(orgRow.email).toBe(fullPayload.emailAddress1);
      expect(orgRow.telephone).toBe(fullPayload.telephone1);
      expect(orgRow.fax).toBe(fullPayload.fax);
      expect(orgRow.name).toBe(fullPayload.name);
      expect(orgRow.businessNumber).toBe(fullPayload.businessNumber);
      expect(orgRow.isTaxRegistered).toBe(fullPayload.isTaxRegistered);
      expect(orgRow.headquartersAddressLine1).toBe(
        fullPayload.billingAddressLine1,
      );
      expect(orgRow.headquartersAddressLine2).toBe(
        fullPayload.billingAddressLine2,
      );
      expect(orgRow.headquartersCity).toBe(fullPayload.billingAddressCity);
      expect(orgRow.headquartersStateOrProvince).toBe(
        fullPayload.billingAddressStateOrProvince,
      );
      expect(orgRow.headquartersPostalCode).toBe(
        fullPayload.billingAddressPostalCode,
      );
      expect(orgRow.headquartersCountry).toBe(
        fullPayload.billingAddressCountry,
      );

      expect(custRow.customerNumber).toBe(fullPayload.customerNumber);
      expect(custRow.currencyCode).toBe(fullPayload.currencyCode);
      expect(custRow.notes).toBe(fullPayload.notes);
      expect(custRow.bankAccountName).toBe(fullPayload.bankAccountName);
      expect(custRow.bankBsb).toBe(fullPayload.bankBsb);
      expect(custRow.bankAccountNumber).toBe(fullPayload.bankAccountNumber);
      expect(Number(custRow.creditLimit)).toBe(25000);
      expect(custRow.isOnCreditHold).toBe(true);
      expect(custRow.overrideCreditHoldUntil?.toISOString()).toBe(
        fullPayload.overrideCreditHoldUntil.toISOString(),
      );
      expect(Number(custRow.earlyPaymentDiscount)).toBe(2.5);
      expect(custRow.earlyPaymentDiscountDays).toBe(10);
      expect(custRow.stateCode).toBe(CUSTOMER_STATE.INACTIVE);
      expect(custRow.metadata).toEqual({ tier: 'gold' });
    });

    it('should throw NotFoundException if customer does not exist', async () => {
      await expect(
        service.update(
          '00000000-0000-4000-8000-000000000999',
          { name: 'Updated' },
          'actor',
          'admin',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('bulkUpdate', () => {
    it('should bulk update fields across multiple customers', async () => {
      const c1 = await service.create(
        {
          customerNumber: 'BCUST001',
          name: 'Bulk Cust 1',
          currencyCode: 'EUR',
          billingAddressCountry: 'AU',
        },
        'actor',
      );
      const c2 = await service.create(
        {
          customerNumber: 'BCUST002',
          name: 'Bulk Cust 2',
          currencyCode: 'EUR',
          billingAddressCountry: 'AU',
        },
        'actor',
      );

      const res = await service.bulkUpdate(
        {
          ids: [c1.customerId, c2.customerId],
          priceTier: 'tier_2',
        },
        'actor',
        'admin',
      );

      expect(res).toEqual({ updatedCount: 2, skippedCount: 0 });

      const updated = await pg.db
        .select()
        .from(customers)
        .where(eq(customers.customerId, c1.customerId));
      expect(updated[0].priceTier).toBe('tier_2');
    });

    it('should skip customers when field values are identical', async () => {
      const c = await service.create(
        {
          customerNumber: 'BCUST003',
          name: 'Bulk Cust 3',
          currencyCode: 'EUR',
          billingAddressCountry: 'AU',
        },
        'actor',
      );

      const res1 = await service.bulkUpdate(
        { ids: [c.customerId], priceTier: 'tier_3' },
        'actor',
        'admin',
      );
      expect(res1.updatedCount).toBe(1);

      const res2 = await service.bulkUpdate(
        { ids: [c.customerId], priceTier: 'tier_3' },
        'actor',
        'admin',
      );
      expect(res2).toEqual({ updatedCount: 0, skippedCount: 1 });
    });

    it('should throw ForbiddenException if credit fields modified without permission', async () => {
      const c = await service.create(
        {
          customerNumber: 'BCUST004',
          name: 'Bulk Cust 4',
          currencyCode: 'EUR',
          billingAddressCountry: 'AU',
        },
        'actor',
      );

      // Enforce false for credit control
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CustomersWriteService,
          { provide: DRIZZLE, useValue: pg.db },
          {
            provide: AppConfigService,
            useValue: {
              homeCurrency: () => 'EUR',
              taxProviderMappings: () => ({}),
            },
          },
          {
            provide: 'CASBIN_ENFORCER',
            useValue: { enforce: jest.fn().mockResolvedValue(false) },
          },
        ],
      }).compile();

      const restrictedService = module.get<CustomersWriteService>(
        CustomersWriteService,
      );

      await expect(
        restrictedService.bulkUpdate(
          { ids: [c.customerId], isOnCreditHold: true },
          'actor',
          'viewer',
        ),
      ).rejects.toThrow();
    });
  });
});
