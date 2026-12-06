import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import { createE2eModule } from './utils/e2e-module';

import request from 'supertest';

describe('API E2E — Sales Invoices', () => {
  let app: INestApplication;
  let adminToken: string;
  let locationId: string;

  let validCustomerId: string;
  let validProductId1: string;
  let validProductId2: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await (
      await createE2eModule()
    ).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');

    // Login as admin
    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'admin', password: process.env.ADMIN_PASSWORD })
      .expect(200);
    adminToken = adminLogin.body.access_token;
    const locRes = await request(app.getHttpServer())
      .get('/api/inventory/locations')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    locationId = locRes.body[0].locationId;

    // Create a fresh dedicated customer to avoid state/credit conflicts with seed data
    const custRes = await request(app.getHttpServer())
      .post('/api/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        billingAddressCountry: 'AU',
        customerNumber: `CUST-INV-${Date.now()}`,
        name: 'Sales Invoices E2E Customer',
        currencyCode: 'AUD',
        creditLimit: '100000',
      })
      .expect(201);
    validCustomerId = custRes.body.customerId;

    // Create explicit inventory products to test physical goods logic
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productNumber: `INV-TEST-001-${Date.now()}`,
        name: 'Inventory Test Product',
        productType: 'inventory',
        listPrice: 10,
        isArchived: false,
        baseUom: 'EA',
      })
      .expect(201);

    validProductId1 = prodRes.body.productId;

    const prodRes2 = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productNumber: `INV-TEST-002-${Date.now()}`,
        name: 'Inventory Test Product 2',
        productType: 'inventory',
        listPrice: 15,
        isArchived: false,
        baseUom: 'EA',
      })
      .expect(201);

    validProductId2 = prodRes2.body.productId;

    // Create supplier and receive inventory to avoid inventory gaps on confirmation
    const createVendorRes = await request(app.getHttpServer())
      .post('/api/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        address1Country: 'AU',
        vendorNumber: `VEND-INV-${Date.now()}`,
        name: 'Invoice Test Vendor',
        currencyCode: 'AUD',
      })
      .expect(201);
    const vendorId = createVendorRes.body.vendorId;

    await request(app.getHttpServer())
      .post('/api/goods-received')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        vendorId,
        locationId,
        packingSlipNumber: `RCV-INV-${Date.now()}`,
        lines: [
          { productId: validProductId1, quantityReceived: '50' },
          { productId: validProductId2, quantityReceived: '50' },
        ],
      })
      .expect(201);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  describe('Invoice Fetching', () => {
    let orderId: string;
    let createdInvoiceId: string;

    let orderLineId1: string;
    let orderLineId2: string;

    it('creates a multi-line order and partially invoices it', async () => {
      // 1. Create order
      const createRes = await request(app.getHttpServer())
        .post('/api/sales-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fulfillmentLocationId: locationId,
          customerId: validCustomerId,
          name: 'E2E Partial Invoice Test',
          deliveryAddressLine1: 'Test Address',
          lines: [
            {
              productId: validProductId1,
              quantity: '4',
              pricePerUnit: '10.00',
            },
            {
              productId: validProductId2,
              quantity: '2',
              pricePerUnit: '15.00',
            },
          ],
        });
      expect(createRes.status).toBe(201);
      orderId = createRes.body.salesOrderId;

      const linesRes = await request(app.getHttpServer())
        .get(`/api/sales-orders/${orderId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      orderLineId1 = linesRes.body.lines[0].salesOrderLineId;
      orderLineId2 = linesRes.body.lines[1].salesOrderLineId;

      // 2. Transition to picking state
      for (const state of ['quoted', 'confirmed', 'picking']) {
        await request(app.getHttpServer())
          .patch(`/api/sales-orders/${orderId}/state`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ stateCode: state, generateBackorders: false })
          .expect(200);
      }

      // Pick all lines and create + dispatch shipment
      const binsRes = await request(app.getHttpServer())
        .get('/api/inventory/bins?binType=storage')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const validBin = binsRes.body.data.find(
        (b: { binNumber: string; binId: string; isUnavailable?: boolean }) =>
          b.binNumber !== 'SHIPPING' && !b.isUnavailable,
      );
      const binId = validBin?.binId || '00000000-0000-4000-8000-000000000003';

      await request(app.getHttpServer())
        .post(`/api/sales-orders/${orderId}/picking/lines/${orderLineId1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ binId, quantity: '4' })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/sales-orders/${orderId}/picking/lines/${orderLineId2}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ binId, quantity: '2' })
        .expect(200);

      const shipRes = await request(app.getHttpServer())
        .post(`/api/sales-orders/${orderId}/shipments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          lines: [
            { salesOrderLineId: orderLineId1, quantityShipped: '4' },
            { salesOrderLineId: orderLineId2, quantityShipped: '2' },
          ],
        })
        .expect(201);

      // 3. Generate Partial Invoice #1
      const partialInvoiceRes = await request(app.getHttpServer())
        .post(`/api/sales-orders/${orderId}/invoice`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          notes: 'Test partial',
          lines: [{ salesOrderLineId: orderLineId1, quantityToInvoice: 2 }],
        });

      if (partialInvoiceRes.status !== 201) {
        console.log('PARTIAL INVOICE ERROR:', partialInvoiceRes.body);
      }
      expect(partialInvoiceRes.status).toBe(201);

      createdInvoiceId = partialInvoiceRes.body.invoiceId;
      expect(createdInvoiceId).toBeDefined();

      // Check state is STILL 'shipped' (not fully invoiced)
      const checkState1 = await request(app.getHttpServer())
        .get(`/api/sales-orders/${orderId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(checkState1.body.stateCode).toBe('shipped');

      // 4. Generate Final Invoice #2 for the rest
      const finalInvoiceRes = await request(app.getHttpServer())
        .post(`/api/sales-orders/${orderId}/invoice`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          notes: 'Test final',
          lines: [
            { salesOrderLineId: orderLineId1, quantityToInvoice: 2 },
            { salesOrderLineId: orderLineId2, quantityToInvoice: 2 },
          ],
        })
        .expect(201);

      expect(finalInvoiceRes.body.invoiceId).toBeDefined();

      // Check state transitioned to 'invoiced' natively
      const checkState2 = await request(app.getHttpServer())
        .get(`/api/sales-orders/${orderId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(checkState2.body.stateCode).toBe('invoiced');
    });

    it('rejects invoicing more than the shipped quantity (demonstrably impossible)', async () => {
      // 1. Create order
      const createRes = await request(app.getHttpServer())
        .post('/api/sales-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fulfillmentLocationId: locationId,
          customerId: validCustomerId,
          name: 'E2E Unshipped Invoice Test',
          deliveryAddressLine1: 'Test Address',
          lines: [
            {
              productId: validProductId1,
              quantity: '4',
              pricePerUnit: '10.00',
            },
          ],
        });
      const testOrderId = createRes.body.salesOrderId;

      const linesRes = await request(app.getHttpServer())
        .get(`/api/sales-orders/${testOrderId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const testLineId = linesRes.body.lines[0].salesOrderLineId;

      // 2. Transition to picking
      for (const state of ['quoted', 'confirmed', 'picking']) {
        await request(app.getHttpServer())
          .patch(`/api/sales-orders/${testOrderId}/state`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ stateCode: state, generateBackorders: false })
          .expect(200);
      }

      // 3. Pick it fully via the new sub-ledger endpoint (but NO SHIPMENT created!)
      const binsRes2 = await request(app.getHttpServer())
        .get('/api/inventory/bins?binType=storage')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const validBin2 = binsRes2.body.data.find(
        (b: { binNumber: string; binId: string; isUnavailable?: boolean }) =>
          b.binNumber !== 'SHIPPING' && !b.isUnavailable,
      );
      await request(app.getHttpServer())
        .post(`/api/sales-orders/${testOrderId}/picking/lines/${testLineId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          binId: validBin2?.binId || '00000000-0000-4000-8000-000000000003',
          quantity: '4',
        })
        .expect(200);

      // 4. Try to invoice it - this should FAIL securely because 0 shipped
      const badInvoiceRes = await request(app.getHttpServer())
        .post(`/api/sales-orders/${testOrderId}/invoice`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          notes: 'Testing invalid unshipped logic',
          lines: [{ salesOrderLineId: testLineId, quantityToInvoice: 2 }],
        });

      expect(badInvoiceRes.status).toBe(400);
      expect(badInvoiceRes.body.message).toMatch(
        /exceeds available invoice quantity/,
      );
    });

    it('GET /api/sales-invoices — retrieves the global invoice list', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/sales-invoices?days=30&limit=50')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);

      const found = res.body.data.find(
        (inv: {
          invoiceId: string;
          salesOrderId: string;
          customerId: string;
          customerName: string;
          orderNumber: string;
          totalAmount: string;
        }) => inv.invoiceId === createdInvoiceId,
      );
      expect(found).toBeDefined();
      expect(found.salesOrderId).toBe(orderId);
      expect(found.customerId).toBe(validCustomerId);
      expect(found.customerName).toBeDefined();
      expect(found.orderNumber).toBeDefined();
      expect(parseFloat(found.totalAmount)).toBeGreaterThan(19.0); // Line 1 qty 2 * 10 = 20
    });

    it('GET /api/sales-invoices?customerId=... — filters by account strictly', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/sales-invoices?customerId=${validCustomerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body.data)).toBe(true);
      expect(
        res.body.data.every(
          (inv: { customerId: string }) => inv.customerId === validCustomerId,
        ),
      ).toBe(true);
    });

    it('GET /api/sales-invoices?customerId=BOGUS — returns empty', async () => {
      const res = await request(app.getHttpServer())
        .get(
          '/api/sales-invoices?customerId=00000000-0000-4000-8000-000000000000',
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(0);
    });

    it('GL Integration — posted a journal entry for the invoice', async () => {
      // Find the journal entries filtered by this sourceType
      const glRes = await request(app.getHttpServer())
        .get(`/api/gl/journal-entries?sourceType=sales_invoice&limit=1000`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const je = glRes.body.data.find(
        (j: { sourceId: string; journalEntryId: string }) =>
          j.sourceId === createdInvoiceId,
      );
      if (!je) {
        console.error('FAILED TO FIND JE. ID:', createdInvoiceId);
        console.error('ALL JEs:', JSON.stringify(glRes.body.data, null, 2));
      }

      expect(je).toBeDefined();

      // Fetch the full details to inspect lines
      const detailRes = await request(app.getHttpServer())
        .get(`/api/gl/journal-entries/${je.journalEntryId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const lines = detailRes.body.lines;
      expect(lines.length).toBeGreaterThanOrEqual(2);

      const arLine = lines.find(
        (l: { partyId: string; partyType: string; debit: string }) =>
          l.partyId === validCustomerId,
      );
      expect(arLine).toBeDefined();
      expect(arLine.partyType).toBe('customer');
      expect(parseFloat(arLine.debit)).toBeGreaterThan(19.0); // 20 + tax
    });

    it('GET /api/sales-invoices/:id — hydrates line items with snapshot discount, tax, and product info', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/sales-invoices/${createdInvoiceId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.invoiceId).toBe(createdInvoiceId);
      expect(res.body.salesOrderId).toBe(orderId);
      expect(res.body.customerId).toBe(validCustomerId);
      expect(Array.isArray(res.body.lines)).toBe(true);
      expect(res.body.lines.length).toBeGreaterThan(0);

      const line = res.body.lines[0];
      expect(line.productId).toBe(validProductId1);
      expect(line.quantityInvoiced).toBe('2');
      expect(parseFloat(line.pricePerUnit)).toBe(10);
      expect(line.discountPercentage).toBeDefined();
      expect(line.taxAmount).toBeDefined();
      expect(line.amount).toBeDefined();
    });

    it('Cancels the AR invoice via PATCH /api/sales-invoices/:id/state and verifies the GL reversal is posted', async () => {
      // 1. Cancel the invoice
      const cancelRes = await request(app.getHttpServer())
        .patch(`/api/sales-invoices/${createdInvoiceId}/state`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stateCode: 'cancelled' })
        .expect(200);

      expect(cancelRes.body.stateCode).toBe('cancelled');

      // 2. Verify subsequent cancellation fails (off golden path)
      const repeatCancelRes = await request(app.getHttpServer())
        .patch(`/api/sales-invoices/${createdInvoiceId}/state`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stateCode: 'cancelled' });
      expect(repeatCancelRes.status).toBe(400);

      // 3. Verify invalid transition fails (off golden path)
      const invalidTransitionRes = await request(app.getHttpServer())
        .patch(`/api/sales-invoices/${createdInvoiceId}/state`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stateCode: 'invoiced' });
      expect(invalidTransitionRes.status).toBe(400);

      // 4. Verify GL reversal entry is posted with sourceType sales_invoice_reversal
      const glRes = await request(app.getHttpServer())
        .get(
          `/api/gl/journal-entries?sourceType=sales_invoice_reversal&limit=1000`,
        )
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const reversal = glRes.body.data.find(
        (j: { sourceId: string; memo?: string }) =>
          j.sourceId === createdInvoiceId,
      );
      expect(reversal).toBeDefined();
    });
  });
});
