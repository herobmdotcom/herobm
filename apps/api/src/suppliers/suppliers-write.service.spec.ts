import * as fs from 'fs';
import * as path from 'path';
import { masterDataEvents, organizations, suppliers } from '@herobm/db-schema';
import { ORGANIZATION_STATE, SUPPLIER_STATE } from '@herobm/shared';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { SuppliersWriteService } from './suppliers-write.service';

describe('SuppliersWriteService', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let service: SuppliersWriteService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SuppliersWriteService,
        { provide: DRIZZLE, useValue: pg.db },
        {
          provide: AppConfigService,
          useValue: { homeCurrency: jest.fn().mockReturnValue('EUR') },
        },
        {
          provide: 'CASBIN_ENFORCER',
          useValue: { enforce: jest.fn().mockResolvedValue(true) },
        },
      ],
    }).compile();

    service = module.get<SuppliersWriteService>(SuppliersWriteService);

    // Clean transactional data
    await pg.db.delete(masterDataEvents);
    await pg.db.delete(suppliers);
    await pg.db.delete(organizations);
  });

  describe('create', () => {
    it('should create a supplier if vendor number is unique', async () => {
      const dto = {
        vendorNumber: 'V-001',
        name: 'Vendor 1',
        address1Country: 'AU',
      };
      const result = await service.create(dto, 'test-actor');
      expect(result.vendorNumber).toBe('V-001');

      const rows = await pg.db
        .select()
        .from(suppliers)
        .where(eq(suppliers.vendorNumber, 'V-001'));
      expect(rows).toHaveLength(1);
    });

    it('should throw if vendor number already exists', async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Existing',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      await pg.db.insert(suppliers).values({
        organizationId: act.organizationId,
        vendorNumber: 'V-001',
        currencyCode: 'EUR',
        stateCode: SUPPLIER_STATE.ACTIVE,
        source: 'app',
        isPurchasingBlocked: false,
        createdBy: 'system',
      });

      const dto = {
        vendorNumber: 'V-001',
        name: 'Duplicate',
        address1Country: 'AU',
      };
      await expect(service.create(dto, 'test-actor')).rejects.toThrow();
    });
  });

  describe('update', () => {
    let existingId: string;
    let existingOrgId: string;

    beforeEach(async () => {
      const [act] = await pg.db
        .insert(organizations)
        .values({
          stateCode: ORGANIZATION_STATE.ACTIVE,
          name: 'Old Name',
          headquartersAddressLine1: 'AU',
          isTaxRegistered: false,
        })
        .returning();

      const [s] = await pg.db
        .insert(suppliers)
        .values({
          organizationId: act.organizationId,
          vendorNumber: 'V-EX',
          currencyCode: 'EUR',
          stateCode: SUPPLIER_STATE.ACTIVE,
          source: 'app',
          isPurchasingBlocked: false,
          createdBy: 'system',
        })
        .returning();
      existingOrgId = act.organizationId;
      existingId = s.vendorId;
    });

    it('should update an existing supplier', async () => {
      const result = await service.update(
        existingId,
        { name: 'New Name' },
        'test-actor',
      );
      const [updatedOrg] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, existingOrgId));
      expect(updatedOrg.name).toBe('New Name');
    });

    it('should persist all organization-backed address and contact fields on supplier update', async () => {
      const updated = await service.update(
        existingId,
        {
          name: 'Supplier Updated Ltd',
          businessNumber: '98 765 432 109',
          isTaxRegistered: true,
          address1Line1: '100 Supply Blvd',
          address1Line2: 'Unit 5',
          address1City: 'Sydney',
          address1StateOrProvince: 'NSW',
          address1PostalCode: '2000',
          address1Country: 'AU',
          telephone1: ' +61 2 8000 5555 ',
          fax: ' +61 2 8000 5556 ',
          emailAddress1: ' accounts@supplier.example.com ',
        },
        'test-actor',
      );

      expect(updated.address1Line1).toBe('100 Supply Blvd');
      expect(updated.address1City).toBe('Sydney');
      expect(updated.emailAddress1).toBe('accounts@supplier.example.com');
      expect(updated.telephone1).toBe('+61 2 8000 5555');
      expect(updated.fax).toBe('+61 2 8000 5556');

      const [updatedOrg] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, existingOrgId));

      expect(updatedOrg.name).toBe('Supplier Updated Ltd');
      expect(updatedOrg.businessNumber).toBe('98 765 432 109');
      expect(updatedOrg.isTaxRegistered).toBe(true);
      expect(updatedOrg.headquartersAddressLine1).toBe('100 Supply Blvd');
      expect(updatedOrg.headquartersAddressLine2).toBe('Unit 5');
      expect(updatedOrg.headquartersCity).toBe('Sydney');
      expect(updatedOrg.headquartersStateOrProvince).toBe('NSW');
      expect(updatedOrg.headquartersPostalCode).toBe('2000');
      expect(updatedOrg.headquartersCountry).toBe('AU');
      expect(updatedOrg.telephone).toBe('+61 2 8000 5555');
      expect(updatedOrg.fax).toBe('+61 2 8000 5556');
      expect(updatedOrg.email).toBe('accounts@supplier.example.com');
    });

    it('should cover and persist every scalar/org property declared on UpdateSupplierDto in OpenAPI', async () => {
      const openapiPath = path.resolve(
        __dirname,
        '../../../../docs/developers/openapi.json',
      );
      const spec = JSON.parse(fs.readFileSync(openapiPath, 'utf8'));
      const dtoProps = Object.keys(
        spec.components?.schemas?.UpdateSupplierDto?.properties || {},
      );
      expect(dtoProps.length).toBeGreaterThan(0);

      const immutableOrFkKeys = new Set([
        'organizationId',
        'supplierGroupId',
        'tradingTermsId',
        'taxPositionId',
      ]);

      const fullPayload = {
        vendorNumber: 'V-EX-UPDATED',
        name: 'RoundTrip Supplier Ltd',
        address1Line1: '55 Vendor Way',
        address1Line2: 'Warehouse B',
        address1City: 'Perth',
        address1StateOrProvince: 'WA',
        address1PostalCode: '6000',
        address1Country: 'AU',
        telephone1: '+61 8 9000 2222',
        fax: '+61 8 9000 2223',
        emailAddress1: 'ap@supplier.example.com',
        earlyPaymentDiscount: '1.50',
        earlyPaymentDiscountDays: 14,
        creditLimit: '50000.00',
        isPurchasingBlocked: true,
        purchasingBlockReason: 'quality_issues' as const,
        isPaymentBlocked: true,
        paymentBlockReason: 'invoice_dispute' as const,
        blockNotes: 'On hold pending review',
        currencyCode: 'USD',
        notes: 'Supplier round trip note',
        bankAccountName: 'Vendor Bank',
        bankBsb: '012-000',
        bankAccountNumber: '87654321',
        businessNumber: '11 222 333 444',
        isTaxRegistered: true,
        stateCode: SUPPLIER_STATE.INACTIVE,
        metadata: { preferred: true },
      };

      const uncovered = dtoProps.filter(
        (p) => !immutableOrFkKeys.has(p) && !(p in fullPayload),
      );
      expect(uncovered).toEqual([]);

      const updated = await service.update(
        existingId,
        fullPayload,
        'test-actor',
      );

      const [suppRow] = await pg.db
        .select()
        .from(suppliers)
        .where(eq(suppliers.vendorId, existingId));
      const [orgRow] = await pg.db
        .select()
        .from(organizations)
        .where(eq(organizations.organizationId, existingOrgId));

      expect(updated.emailAddress1).toBe(fullPayload.emailAddress1);
      expect(orgRow.email).toBe(fullPayload.emailAddress1);
      expect(orgRow.telephone).toBe(fullPayload.telephone1);
      expect(orgRow.fax).toBe(fullPayload.fax);
      expect(orgRow.name).toBe(fullPayload.name);
      expect(orgRow.businessNumber).toBe(fullPayload.businessNumber);
      expect(orgRow.isTaxRegistered).toBe(fullPayload.isTaxRegistered);
      expect(orgRow.headquartersAddressLine1).toBe(fullPayload.address1Line1);
      expect(orgRow.headquartersAddressLine2).toBe(fullPayload.address1Line2);
      expect(orgRow.headquartersCity).toBe(fullPayload.address1City);
      expect(orgRow.headquartersStateOrProvince).toBe(
        fullPayload.address1StateOrProvince,
      );
      expect(orgRow.headquartersPostalCode).toBe(
        fullPayload.address1PostalCode,
      );
      expect(orgRow.headquartersCountry).toBe(fullPayload.address1Country);

      expect(suppRow.vendorNumber).toBe(fullPayload.vendorNumber);
      expect(suppRow.currencyCode).toBe(fullPayload.currencyCode);
      expect(suppRow.notes).toBe(fullPayload.notes);
      expect(suppRow.bankAccountName).toBe(fullPayload.bankAccountName);
      expect(suppRow.bankBsb).toBe(fullPayload.bankBsb);
      expect(suppRow.bankAccountNumber).toBe(fullPayload.bankAccountNumber);
      expect(Number(suppRow.creditLimit)).toBe(50000);
      expect(Number(suppRow.earlyPaymentDiscount)).toBe(1.5);
      expect(suppRow.earlyPaymentDiscountDays).toBe(14);
      expect(suppRow.isPurchasingBlocked).toBe(true);
      expect(suppRow.purchasingBlockReason).toBe('quality_issues');
      expect(suppRow.isPaymentBlocked).toBe(true);
      expect(suppRow.paymentBlockReason).toBe('invoice_dispute');
      expect(suppRow.blockNotes).toBe(fullPayload.blockNotes);
      expect(suppRow.stateCode).toBe(SUPPLIER_STATE.INACTIVE);
      expect(suppRow.metadata).toEqual({ preferred: true });
    });

    it('should throw NotFoundException if supplier not found', async () => {
      const unknownId = '00000000-0000-4000-8000-000000000999';
      await expect(
        service.update(unknownId, { name: 'New' }, 'test-actor'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('bulkUpdate', () => {
    it('should bulk update fields across multiple suppliers', async () => {
      const s1 = await service.create(
        { vendorNumber: 'BSUP-001', name: 'Bulk Sup 1', address1Country: 'AU' },
        'admin',
      );
      const s2 = await service.create(
        { vendorNumber: 'BSUP-002', name: 'Bulk Sup 2', address1Country: 'AU' },
        'admin',
      );

      const res = await service.bulkUpdate(
        {
          ids: [s1.vendorId, s2.vendorId],
          isPurchasingBlocked: true,
        },
        'admin',
      );

      expect(res).toEqual({ updatedCount: 2, skippedCount: 0 });

      const updated = await pg.db
        .select()
        .from(suppliers)
        .where(eq(suppliers.vendorId, s1.vendorId));
      expect(updated[0].isPurchasingBlocked).toBe(true);
    });

    it('should skip suppliers when no changes are detected', async () => {
      const s = await service.create(
        { vendorNumber: 'BSUP-003', name: 'Bulk Sup 3', address1Country: 'AU' },
        'admin',
      );

      const res1 = await service.bulkUpdate(
        { ids: [s.vendorId], isPaymentBlocked: true },
        'admin',
      );
      expect(res1.updatedCount).toBe(1);

      const res2 = await service.bulkUpdate(
        { ids: [s.vendorId], isPaymentBlocked: true },
        'admin',
      );
      expect(res2).toEqual({ updatedCount: 0, skippedCount: 1 });
    });
  });
});
