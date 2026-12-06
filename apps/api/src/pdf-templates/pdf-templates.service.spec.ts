import {
  customerGroupPdfHooks,
  customerGroups,
  customers,
  locations,
  organizations,
  pdfTemplateContexts,
  pdfTemplateHooks,
  pdfTemplates,
  purchaseOrders,
  salesInvoices,
  salesOrders,
  supplierGroupPdfHooks,
  supplierGroups,
  suppliers,
  tenantSettings,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  ORGANIZATION_STATE,
  PURCHASE_ORDER_STATE,
  SALES_INVOICE_STATE,
  SUPPLIER_STATE,
} from '@herobm/shared';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as child_process from 'child_process';
import { sql } from 'drizzle-orm';
import * as fs from 'fs';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { StorageService } from '../common/storage/storage.service';
import { CustomerGroupsService } from '../customers/customer-groups.service';
import { UpdateCustomerGroupDto } from '../customers/dto';
import { DataSourcesRegistry } from '../data-sources/data-sources.registry';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { UpdateSupplierGroupDto } from '../suppliers/dto';
import { SupplierGroupsService } from '../suppliers/supplier-groups.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { HookPartyResolverService } from './hook-party-resolver.service';
import { PdfTemplatesService } from './pdf-templates.service';

jest.mock('../common/utils/security.util', () => ({
  verifySystemHealth: jest.fn().mockResolvedValue(true),
}));

jest.mock('bcrypt', () => ({
  hash: jest.fn(),
  compare: jest.fn(),
  hashSync: jest.fn(),
}));

// Mock fs and child_process for Typst compilation testing
jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    mkdirSync: jest.fn(),
    mkdtempSync: jest
      .fn()
      .mockImplementation((prefix: string) => `${prefix}mock`),
    rmSync: jest.fn(),
    writeFileSync: jest.fn(),
    readFileSync: jest.fn().mockImplementation((p, opts) => {
      if (p.toString().endsWith('.pdf')) return Buffer.from('fake-pdf-content');
      return actualFs.readFileSync(p, opts);
    }),
    unlinkSync: jest.fn(),
    copyFileSync: jest.fn(),
    readdirSync: jest.fn().mockImplementation((p, opts) => {
      if (p.toString().includes('migrations')) {
        return actualFs.readdirSync(p, opts);
      }
      return [];
    }),
    existsSync: jest.fn().mockImplementation((p) => {
      if (
        p.toString().includes('au_standard') ||
        p.toString().includes('migrations')
      )
        return actualFs.existsSync(p);
      return true;
    }),
  };
});

jest.mock('child_process', () => ({
  execFile: jest.fn((file, args, ...rest) => {
    const cb = rest[rest.length - 1];
    if (
      file?.includes('fail_binary') ||
      (Array.isArray(args) && args.includes('fail_binary'))
    ) {
      const err = new Error('Typst error');
      (err as Error & { stderr?: string }).stderr = 'Compiler failed';
      cb(err, '', 'Compiler failed');
    } else {
      cb(null, 'Compiled', '');
    }
  }),
}));

describe('PdfTemplatesService', () => {
  const pg = setupPgliteSuite({ skipSeeds: true });
  let service: PdfTemplatesService;
  let customerGroupsService: CustomerGroupsService;
  let supplierGroupsService: SupplierGroupsService;
  let mockRegistry: any;
  let mockEnforcer: any;
  let mockStorageService: any;

  const TEST_REPORT_ID = '00000000-0000-4000-8000-000000000001';

  beforeEach(async () => {
    await pg.db.delete(customerGroupPdfHooks);
    await pg.db.delete(supplierGroupPdfHooks);
    await pg.db.delete(pdfTemplateContexts);
    await pg.db.delete(pdfTemplateHooks);
    await pg.db.delete(pdfTemplates);
    await pg.db.delete(tenantSettings);

    mockRegistry = {
      getProvider: jest.fn(),
      getRegisteredContexts: jest
        .fn()
        .mockReturnValue(['sales_order', 'purchase_order']),
    };

    mockEnforcer = {
      enforce: jest.fn().mockResolvedValue(true),
    };

    mockStorageService = {
      resolveFilePath: jest.fn().mockImplementation((relPath: string) => ({
        fullPath: `/data/storage/${relPath}`,
        exists: true,
      })),
      getStorageRoot: jest.fn().mockReturnValue('/data/storage'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PdfTemplatesService,
        HookPartyResolverService,
        CustomerGroupsService,
        SupplierGroupsService,
        { provide: DRIZZLE, useValue: pg.db },
        { provide: DataSourcesRegistry, useValue: mockRegistry },
        { provide: CASBIN_ENFORCER, useValue: mockEnforcer },
        { provide: StorageService, useValue: mockStorageService },
      ],
    }).compile();

    service = module.get<PdfTemplatesService>(PdfTemplatesService);
    customerGroupsService = module.get<CustomerGroupsService>(
      CustomerGroupsService,
    );
    supplierGroupsService = module.get<SupplierGroupsService>(
      SupplierGroupsService,
    );
  });

  describe('runHook', () => {
    it('should throw NotFoundException if hook assignment not found', async () => {
      await expect(
        service.runHook('print_invoice', '1', 'sales_order', {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException if report not found', async () => {
      // Use replica role to bypass FK constraint for this test case
      await pg.db.execute(sql`SET session_replication_role = 'replica'`);
      await pg.db.insert(pdfTemplateHooks).values({
        hookSlug: 'print_invoice',
        reportId: TEST_REPORT_ID,
        contextSlug: 'sales_order',
      });
      await pg.db.execute(sql`SET session_replication_role = 'origin'`);

      mockRegistry.getProvider.mockReturnValue({
        resolveData: jest.fn().mockResolvedValue({}),
      });

      await expect(
        service.runHook('print_invoice', '1', 'sales_order', {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('should compile and return PDF and formatted filename', async () => {
      await pg.db.insert(pdfTemplates).values({
        id: TEST_REPORT_ID,
        slug: 'inv',
        name: 'Invoice',
        template: 'body',
        outputNamePattern: '${orderNo}.pdf',
      });
      await pg.db.insert(pdfTemplateHooks).values({
        hookSlug: 'print_invoice',
        reportId: TEST_REPORT_ID,
        contextSlug: 'sales_order',
      });

      const mockResolver = {
        requiredPermissions: [{ resource: 'sales_order', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ orderNo: 'ORD-123' }),
      };
      mockRegistry.getProvider.mockReturnValue(mockResolver);

      const user = { role: 'admin' };
      const result = await service.runHook(
        'print_invoice',
        '1',
        'sales_order',
        user,
      );

      expect(mockEnforcer.enforce).toHaveBeenCalledWith(
        'admin',
        'sales_order',
        'read',
      );
      expect(result.fileName).toBe('ORD-123.pdf');
      expect(result.pdfBuffer).toBeDefined();
    });

    it('should throw ForbiddenException if user lacks required permission', async () => {
      await pg.db.insert(pdfTemplates).values({
        id: TEST_REPORT_ID,
        slug: 'inv2',
        name: 'Invoice2',
        template: 'body',
      });
      await pg.db.insert(pdfTemplateHooks).values({
        hookSlug: 'print_invoice_2',
        reportId: TEST_REPORT_ID,
        contextSlug: 'sales_order',
      });

      const mockResolver = {
        requiredPermissions: [{ resource: 'sales_order', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ orderNo: 'ORD-123' }),
      };
      mockRegistry.getProvider.mockReturnValue(mockResolver);
      mockEnforcer.enforce.mockResolvedValue(false);

      await expect(
        service.runHook('print_invoice_2', '1', 'sales_order', {
          role: 'guest',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockEnforcer.enforce).toHaveBeenCalledWith(
        'guest',
        'sales_order',
        'read',
      );
    });
  });

  describe('CRUD operations', () => {
    it('should return all reports', async () => {
      await pg.db.insert(pdfTemplates).values({
        id: TEST_REPORT_ID,
        slug: 'r1',
        name: 'R1',
        template: '',
      });
      const res = await service.getReports();
      expect(res).toHaveLength(1);
    });

    it('should get a report by id', async () => {
      await pg.db.insert(pdfTemplates).values({
        id: TEST_REPORT_ID,
        slug: 'r1',
        name: 'R1',
        template: '',
      });
      const res = await service.getReportById(TEST_REPORT_ID);
      expect(res.id).toBe(TEST_REPORT_ID);
    });

    it('should create a report', async () => {
      const res = await service.createReport({
        name: 'Test',
        slug: 'test',
        template: '',
      });
      expect(res.id).toBeDefined();
    });

    it('should update a report', async () => {
      await pg.db.insert(pdfTemplates).values({
        id: TEST_REPORT_ID,
        slug: 'r1',
        name: 'R1',
        template: '',
      });
      const res = await service.updateReport(TEST_REPORT_ID, {
        name: 'New Name',
      });
      expect(res.name).toBe('New Name');
    });
  });

  describe('renderPreview', () => {
    it('should render PDF with raw mock data', async () => {
      const result = await service.renderPreview('body', { test: true });
      expect(result).toBeDefined();
    });

    it('should resolve context data if entityId provided', async () => {
      const mockResolver = {
        requiredPermissions: [{ resource: 'sales_order', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ test: true }),
      };
      mockRegistry.getProvider.mockReturnValue(mockResolver);

      const result = await service.renderPreview(
        'body',
        {},
        'sales_order',
        '1',
        { role: 'admin' },
      );
      expect(mockEnforcer.enforce).toHaveBeenCalledWith(
        'admin',
        'sales_order',
        'read',
      );
      expect(result).toBeDefined();
    });

    it('should throw ForbiddenException if renderPreview lacks permission', async () => {
      const mockResolver = {
        requiredPermissions: [{ resource: 'sales_order', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ test: true }),
      };
      mockRegistry.getProvider.mockReturnValue(mockResolver);
      mockEnforcer.enforce.mockResolvedValue(false);

      await expect(
        service.renderPreview('body', {}, 'sales_order', '1', {
          role: 'guest',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should stage logo file and include _org.logoFile in Typst data when logo is configured', async () => {
      await pg.db.insert(tenantSettings).values({
        name: 'Acme Test Corp',
        logoUrl: 'organization/acme_logo.png',
      });

      const result = await service.renderPreview('body', { test: true });
      expect(result).toBeDefined();

      expect(mockStorageService.resolveFilePath).toHaveBeenCalledWith(
        'organization/acme_logo.png',
      );
      expect(fs.copyFileSync).toHaveBeenCalled();

      // Verify that the written JSON data contains _org with logoFile
      const jsonCalls = (fs.writeFileSync as jest.Mock).mock.calls.filter(
        (call) => typeof call[0] === 'string' && call[0].endsWith('.json'),
      );
      const writeCall = jsonCalls[jsonCalls.length - 1];
      expect(writeCall).toBeDefined();
      const writtenJson = JSON.parse(writeCall[1]);
      expect(writtenJson._org).toBeDefined();
      expect(writtenJson._org.name).toBe('Acme Test Corp');
      expect(writtenJson._org.logoFile).toMatch(/_logo\.png$/);
    });

    it('should not include logoFile when organization has no logoUrl', async () => {
      await pg.db.insert(tenantSettings).values({
        name: 'Plain Corp',
        logoUrl: '',
      });

      const result = await service.renderPreview('body', { test: true });
      expect(result).toBeDefined();

      const jsonCalls = (fs.writeFileSync as jest.Mock).mock.calls.filter(
        (call) => typeof call[0] === 'string' && call[0].endsWith('.json'),
      );
      const writeCall = jsonCalls[jsonCalls.length - 1];
      expect(writeCall).toBeDefined();
      const writtenJson = JSON.parse(writeCall[1]);
      expect(writtenJson._org).toBeDefined();
      expect(writtenJson._org.logoFile).toBeUndefined();
    });

    it('should include address, email, and phone in _org when tenantSettings are configured', async () => {
      await pg.db.insert(tenantSettings).values({
        name: 'HeroBM Test Corp',
        addressLine1: '100 Innovation Way',
        city: 'Melbourne',
        state: 'VIC',
        postCode: '3000',
        country: 'Australia',
        email: 'support@herobm.com',
        phone: '+61 3 9000 0000',
        website: 'https://herobm.com',
      });

      const result = await service.renderPreview('body', { test: true });
      expect(result).toBeDefined();

      const jsonCalls = (fs.writeFileSync as jest.Mock).mock.calls.filter(
        (call) => typeof call[0] === 'string' && call[0].endsWith('.json'),
      );
      const writeCall = jsonCalls[jsonCalls.length - 1];
      expect(writeCall).toBeDefined();
      const writtenJson = JSON.parse(writeCall[1]);
      expect(writtenJson._org).toBeDefined();
      expect(writtenJson._org.addressLine1).toBe('100 Innovation Way');
      expect(writtenJson._org.email).toBe('support@herobm.com');
      expect(writtenJson._org.phone).toBe('+61 3 9000 0000');
    });

    it('should invoke execFile with explicit argument arrays without shell interpolation (BL-062)', async () => {
      await service.renderPreview('test template', { customerName: 'Acme' });

      expect(child_process.execFile).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([
          'compile',
          '--root',
          expect.stringContaining('.typ'),
          expect.stringContaining('.pdf'),
          '--input',
        ]),
        expect.objectContaining({ timeout: 30_000 }),
        expect.any(Function),
      );
    });
  });

  describe('Customer & Supplier Group PDF Template Overrides', () => {
    const SYS_INV_ID = '00000000-0000-4000-8000-000000000101';
    const CUSTOM_INV_ID = '00000000-0000-4000-8000-000000000102';
    const SYS_PO_ID = '00000000-0000-4000-8000-000000000103';
    const CUSTOM_PO_ID = '00000000-0000-4000-8000-000000000104';

    beforeEach(async () => {
      await pg.db.delete(salesInvoices);
      await pg.db.delete(salesOrders);
      await pg.db.delete(purchaseOrders);
      await pg.db.delete(customers);
      await pg.db.delete(suppliers);
      await pg.db.delete(customerGroups);
      await pg.db.delete(supplierGroups);
      await pg.db.delete(organizations);
      await pg.db.delete(locations);

      await pg.db.insert(pdfTemplates).values([
        {
          id: SYS_INV_ID,
          slug: 'sys-sales-invoice',
          name: 'System Sales Invoice',
          template: 'sys-inv',
          outputNamePattern: 'SYS-INV-${orderNo}.pdf',
        },
        {
          id: CUSTOM_INV_ID,
          slug: 'export-sales-invoice',
          name: 'Export Sales Invoice',
          template: 'export-inv',
          outputNamePattern: 'EXPORT-INV-${orderNo}.pdf',
        },
        {
          id: SYS_PO_ID,
          slug: 'sys-po',
          name: 'System PO',
          template: 'sys-po',
          outputNamePattern: 'SYS-PO-${orderNo}.pdf',
        },
        {
          id: CUSTOM_PO_ID,
          slug: 'import-po',
          name: 'Import PO',
          template: 'import-po',
          outputNamePattern: 'IMPORT-PO-${orderNo}.pdf',
        },
      ]);

      await pg.db.insert(pdfTemplateContexts).values([
        { templateId: SYS_INV_ID, context: 'sales-invoice' },
        { templateId: CUSTOM_INV_ID, context: 'sales-invoice' },
        { templateId: SYS_PO_ID, context: 'purchase-order' },
        { templateId: CUSTOM_PO_ID, context: 'purchase-order' },
      ]);

      await pg.db.insert(pdfTemplateHooks).values([
        {
          hookSlug: 'sales-invoice',
          reportId: SYS_INV_ID,
          contextSlug: 'sales-invoice',
        },
        {
          hookSlug: 'purchase-order',
          reportId: SYS_PO_ID,
          contextSlug: 'purchase-order',
        },
      ]);
    });

    it('persists, hydrates, updates, clears, and validates customer group PDF overrides', async () => {
      const created = await customerGroupsService.create({
        groupCode: 'EXP',
        name: 'Export Customers',
        pdfTemplateOverrides: { 'sales-invoice': CUSTOM_INV_ID },
      });
      expect(created.pdfTemplateOverrides).toEqual({
        'sales-invoice': CUSTOM_INV_ID,
      });

      const found = await customerGroupsService.findOne(
        created.customerGroupId,
      );
      expect(found.pdfTemplateOverrides).toEqual({
        'sales-invoice': CUSTOM_INV_ID,
      });

      // PATCH with only pdfTemplateOverrides must not fail with empty update set
      const cleared = await customerGroupsService.update(
        created.customerGroupId,
        { pdfTemplateOverrides: { 'sales-invoice': null } },
      );
      expect(cleared.groupCode).toBe('EXP');
      expect(cleared.pdfTemplateOverrides).toEqual({});

      // Rejects disallowed supplier/internal hook slugs
      await expect(
        customerGroupsService.update(created.customerGroupId, {
          pdfTemplateOverrides: { 'purchase-order': CUSTOM_PO_ID },
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        customerGroupsService.update(created.customerGroupId, {
          pdfTemplateOverrides: { 'picking-slip': CUSTOM_INV_ID },
        }),
      ).rejects.toThrow(BadRequestException);

      // Rejects template with incompatible context
      await expect(
        customerGroupsService.update(created.customerGroupId, {
          pdfTemplateOverrides: { 'sales-invoice': CUSTOM_PO_ID },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('resolves customer group override in runHook, falls back when cleared, and blocks deleteReport while assigned', async () => {
      const group = await customerGroupsService.create({
        groupCode: 'VIP',
        name: 'VIP Export',
      });

      const [org] = await pg.db
        .insert(organizations)
        .values({
          name: 'VIP Org',
          stateCode: ORGANIZATION_STATE.ACTIVE,
          isTaxRegistered: true,
        })
        .returning();

      const [cust] = await pg.db
        .insert(customers)
        .values({
          organizationId: org.organizationId,
          customerNumber: 'CUST-VIP-1',
          customerGroupId: group.customerGroupId,
          currencyCode: 'AUD',
          stateCode: CUSTOMER_STATE.ACTIVE,
          isOnCreditHold: false,
          source: 'test',
        })
        .returning();

      const [inv] = await pg.db
        .insert(salesInvoices)
        .values({
          invoiceNumber: 'INV-VIP-001',
          customerId: cust.customerId,
          totalAmount: '100.00',
          outstandingAmount: '100.00',
          currencyCode: 'AUD',
          exchangeRate: '1',
          stateCode: SALES_INVOICE_STATE.INVOICED,
        })
        .returning();

      mockRegistry.getProvider.mockReturnValue({
        requiredPermissions: [{ resource: 'sales_invoice', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ orderNo: 'INV-VIP-001' }),
      });

      // 1. No override -> uses system default
      const sysRes = await service.runHook(
        'sales-invoice',
        inv.invoiceId,
        'sales-invoice',
        { role: 'admin' },
      );
      expect(sysRes.fileName).toBe('SYS-INV-INV-VIP-001.pdf');

      // 2. Assign group override -> uses custom template
      await customerGroupsService.update(group.customerGroupId, {
        pdfTemplateOverrides: { 'sales-invoice': CUSTOM_INV_ID },
      });
      const customRes = await service.runHook(
        'sales-invoice',
        inv.invoiceId,
        'sales-invoice',
        { role: 'admin' },
      );
      expect(customRes.fileName).toBe('EXPORT-INV-INV-VIP-001.pdf');

      // 3. Cannot delete template while assigned to customer group
      await expect(service.deleteReport(CUSTOM_INV_ID)).rejects.toThrow(
        BadRequestException,
      );

      // 4. Clear override -> falls back to system default and allows deletion
      await customerGroupsService.update(group.customerGroupId, {
        pdfTemplateOverrides: { 'sales-invoice': '' },
      });
      const fallbackRes = await service.runHook(
        'sales-invoice',
        inv.invoiceId,
        'sales-invoice',
        { role: 'admin' },
      );
      expect(fallbackRes.fileName).toBe('SYS-INV-INV-VIP-001.pdf');

      const delRes = await service.deleteReport(CUSTOM_INV_ID);
      expect(delRes).toEqual({ success: true });
    });

    it('resolves supplier group override in runHook and blocks deleteReport while assigned', async () => {
      const group = await supplierGroupsService.create({
        groupCode: 'IMP',
        name: 'Import Suppliers',
        pdfTemplateOverrides: { 'purchase-order': CUSTOM_PO_ID },
      });
      expect(group.pdfTemplateOverrides).toEqual({
        'purchase-order': CUSTOM_PO_ID,
      });

      const [org] = await pg.db
        .insert(organizations)
        .values({
          name: 'Import Org',
          stateCode: ORGANIZATION_STATE.ACTIVE,
          isTaxRegistered: false,
        })
        .returning();

      const [loc] = await pg.db
        .insert(locations)
        .values({
          code: 'MAIN',
          name: 'Main Warehouse',
          source: 'test',
        })
        .returning();

      const [sup] = await pg.db
        .insert(suppliers)
        .values({
          organizationId: org.organizationId,
          vendorNumber: 'SUP-IMP-1',
          supplierGroupId: group.supplierGroupId,
          currencyCode: 'USD',
          stateCode: SUPPLIER_STATE.ACTIVE,
          isPurchasingBlocked: false,
          isPaymentBlocked: false,
          source: 'test',
        })
        .returning();

      const [po] = await pg.db
        .insert(purchaseOrders)
        .values({
          orderNumber: 'PO-IMP-001',
          vendorId: sup.vendorId,
          deliveryLocationId: loc.locationId,
          stateCode: PURCHASE_ORDER_STATE.DRAFT,
          currencyCode: 'USD',
          exchangeRate: '1',
        })
        .returning();

      mockRegistry.getProvider.mockReturnValue({
        requiredPermissions: [{ resource: 'purchase_order', action: 'read' }],
        resolveData: jest.fn().mockResolvedValue({ orderNo: 'PO-IMP-001' }),
      });

      const customRes = await service.runHook(
        'purchase-order',
        po.purchaseOrderId,
        'purchase-order',
        { role: 'admin' },
      );
      expect(customRes.fileName).toBe('IMPORT-PO-PO-IMP-001.pdf');

      await expect(service.deleteReport(CUSTOM_PO_ID)).rejects.toThrow(
        BadRequestException,
      );

      await supplierGroupsService.update(group.supplierGroupId, {
        pdfTemplateOverrides: { 'purchase-order': null },
      });

      const sysRes = await service.runHook(
        'purchase-order',
        po.purchaseOrderId,
        'purchase-order',
        { role: 'admin' },
      );
      expect(sysRes.fileName).toBe('SYS-PO-PO-IMP-001.pdf');
    });

    it('preserves existing overrides on partial updates, hydrates findAll across multiple groups, and validates supplier group overrides', async () => {
      const CUSTOM_QUOTE_ID = '00000000-0000-4000-8000-000000000105';
      await pg.db.insert(pdfTemplates).values({
        id: CUSTOM_QUOTE_ID,
        slug: 'export-quote',
        name: 'Export Quote',
        template: 'export-quote',
      });
      await pg.db.insert(pdfTemplateContexts).values({
        templateId: CUSTOM_QUOTE_ID,
        context: 'sales-order',
      });

      const grpWithOverrides = await customerGroupsService.create({
        groupCode: 'EXP2',
        name: 'Export Two',
        pdfTemplateOverrides: {
          'sales-invoice': CUSTOM_INV_ID,
          'sales-order-quote': CUSTOM_QUOTE_ID,
        },
      });
      const grpEmpty = await customerGroupsService.create({
        groupCode: 'DOM',
        name: 'Domestic',
      });

      // Updating name without pdfTemplateOverrides preserves all existing overrides
      const renamed = await customerGroupsService.update(
        grpWithOverrides.customerGroupId,
        { name: 'Export Two Renamed' },
      );
      expect(renamed.name).toBe('Export Two Renamed');
      expect(renamed.pdfTemplateOverrides).toEqual({
        'sales-invoice': CUSTOM_INV_ID,
        'sales-order-quote': CUSTOM_QUOTE_ID,
      });

      // Partial-merge: clearing one hook leaves the other hook intact
      const partialCleared = await customerGroupsService.update(
        grpWithOverrides.customerGroupId,
        { pdfTemplateOverrides: { 'sales-invoice': null } },
      );
      expect(partialCleared.pdfTemplateOverrides).toEqual({
        'sales-order-quote': CUSTOM_QUOTE_ID,
      });

      // findAll hydrates overrides per group accurately
      const allGroups = await customerGroupsService.findAll();
      const foundExp = allGroups.find(
        (g) => g.customerGroupId === grpWithOverrides.customerGroupId,
      );
      const foundDom = allGroups.find(
        (g) => g.customerGroupId === grpEmpty.customerGroupId,
      );
      expect(foundExp?.pdfTemplateOverrides).toEqual({
        'sales-order-quote': CUSTOM_QUOTE_ID,
      });
      expect(foundDom?.pdfTemplateOverrides).toEqual({});

      // SupplierGroupsService negative validation
      const supGroup = await supplierGroupsService.create({
        groupCode: 'SUPVAL',
        name: 'Supplier Validation',
      });

      await expect(
        supplierGroupsService.update(supGroup.supplierGroupId, {
          pdfTemplateOverrides: { 'sales-invoice': CUSTOM_INV_ID },
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        supplierGroupsService.update(supGroup.supplierGroupId, {
          pdfTemplateOverrides: { 'purchase-order': 'not-a-uuid' },
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        supplierGroupsService.update(supGroup.supplierGroupId, {
          pdfTemplateOverrides: {
            'purchase-order': '00000000-0000-4000-8000-999999999999',
          },
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        supplierGroupsService.update(supGroup.supplierGroupId, {
          pdfTemplateOverrides: { 'purchase-order': CUSTOM_INV_ID },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('preserves pdfTemplateOverrides through NestJS ValidationPipe with whitelist enabled', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const custDto = await pipe.transform(
        {
          pdfTemplateOverrides: {
            'sales-invoice': CUSTOM_INV_ID,
            'sales-order-quote': null,
          },
        },
        { type: 'body', metatype: UpdateCustomerGroupDto },
      );
      expect(custDto.pdfTemplateOverrides).toEqual({
        'sales-invoice': CUSTOM_INV_ID,
        'sales-order-quote': null,
      });

      const supDto = await pipe.transform(
        {
          pdfTemplateOverrides: {
            'purchase-order': CUSTOM_PO_ID,
          },
        },
        { type: 'body', metatype: UpdateSupplierGroupDto },
      );
      expect(supDto.pdfTemplateOverrides).toEqual({
        'purchase-order': CUSTOM_PO_ID,
      });
    });
  });
});
