import {
  organizations,
  products,
  productSuppliers,
  suppliers,
  uomDictionary,
} from '@herobm/db-schema';
import {
  ORGANIZATION_STATE,
  PRODUCT_STATE,
  SUPPLIER_STATE,
} from '@herobm/shared';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import * as http from 'http';
import { PassThrough } from 'stream';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { ConvertEmptyStringsToNullMiddleware } from '../common/middleware/convert-empty-strings-to-null.middleware';
import { requestIdMiddleware } from '../common/middleware/request-id.middleware';
import {
  API_GLOBAL_PREFIX,
  API_PREFIX_EXCLUDES,
} from '../common/openapi/openapi.builder';
import { createGlobalValidationPipe } from '../common/pipes/api-validation.pipe';
import { StorageService } from '../common/storage/storage.service';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { AddSupplierDto } from './dto';
import { ProductComponentsService } from './product-components.service';
import { ProductCopyService } from './product-copy.service';
import { ProductMediaService } from './product-media.service';
import { ProductsWriteService } from './products-write.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

async function dispatchJsonRequest(
  app: INestApplication,
  method: 'GET' | 'POST',
  url: string,
  bodyPayload?: unknown,
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const expressApp = app.getHttpAdapter().getInstance() as (
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ) => void;
  const bodyBuffer =
    bodyPayload !== undefined
      ? Buffer.from(JSON.stringify(bodyPayload), 'utf8')
      : undefined;

  const reqSocket = new PassThrough();
  const resChunks: Buffer[] = [];
  const resSocket = new PassThrough();
  resSocket.on('data', (chunk: Buffer) => resChunks.push(chunk));

  const req = new http.IncomingMessage(reqSocket as never);
  req.method = method;
  req.url = url;
  req.headers = {
    host: 'localhost',
    ...(bodyBuffer
      ? {
          'content-type': 'application/json',
          'content-length': String(bodyBuffer.length),
        }
      : {}),
  };
  if (bodyBuffer) {
    req.push(bodyBuffer);
  }
  req.push(null);

  const res = new http.ServerResponse(req);
  res.assignSocket(resSocket as never);

  return new Promise((resolve, reject) => {
    res.on('finish', () => {
      const raw = Buffer.concat(resChunks).toString('utf8');
      const headerEndIdx = raw.indexOf('\r\n\r\n');
      const bodyStr = headerEndIdx >= 0 ? raw.slice(headerEndIdx + 4) : raw;
      try {
        resolve({
          status: res.statusCode,
          body: bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {},
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    res.on('error', (err) => {
      reject(err instanceof Error ? err : new Error(String(err)));
    });
    expressApp(req, res);
  });
}

describe('ProductsController HTTP Validation (PGlite)', () => {
  const pg = setupPgliteSuite();
  let app: INestApplication;
  let productId: string;
  let vendorId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        ProductsService,
        ProductsWriteService,
        ProductCopyService,
        ProductComponentsService,
        ProductMediaService,
        StorageService,
        { provide: DRIZZLE, useValue: pg.db },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user?: { username: string } }).user = {
        username: 'admin',
      };
      next();
    });
    app.use(requestIdMiddleware);
    app.setGlobalPrefix(API_GLOBAL_PREFIX, {
      exclude: API_PREFIX_EXCLUDES,
    });
    app.useGlobalFilters(new AllExceptionsFilter());
    const emptyStringMiddleware = new ConvertEmptyStringsToNullMiddleware();
    app.use(emptyStringMiddleware.use.bind(emptyStringMiddleware));
    app.useGlobalPipes(createGlobalValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await pg.db.execute(
      sql`TRUNCATE herobm_core.master_data_events, herobm_core.product_suppliers, herobm_core.products, herobm_core.suppliers, herobm_core.organizations CASCADE`,
    );

    await pg.db
      .insert(uomDictionary)
      .values([{ uomCode: 'EA', description: 'Each', category: 'goods' }])
      .onConflictDoNothing();

    const [prod] = await pg.db
      .insert(products)
      .values({
        productNumber: 'SKU-CTRL-01',
        name: 'Controller Test Product',
        productType: 'inventory',
        structureType: 'standard',
        baseUom: 'EA',
        stateCode: PRODUCT_STATE.ACTIVE,
        source: 'app',
        createdBy: 'admin',
      })
      .returning();
    productId = prod.productId;

    const [org] = await pg.db
      .insert(organizations)
      .values({
        name: 'Test Supplier Org',
        stateCode: ORGANIZATION_STATE.ACTIVE,
        headquartersAddressLine1: '123 Supply Rd',
        isTaxRegistered: false,
      })
      .returning();

    const [sup] = await pg.db
      .insert(suppliers)
      .values({
        organizationId: org.organizationId,
        vendorNumber: 'V-CTRL-01',
        currencyCode: 'USD',
        stateCode: SUPPLIER_STATE.ACTIVE,
        source: 'app',
        isPurchasingBlocked: false,
        createdBy: 'admin',
      })
      .returning();
    vendorId = sup.vendorId;
  });

  it('accepts inventory-gl-lifecycle decimal-string payload { vendorId, costPrice: "10.00" } and persists it', async () => {
    const res = await dispatchJsonRequest(
      app,
      'POST',
      `/api/products/${productId}/suppliers`,
      {
        vendorId,
        costPrice: '10.00',
      },
    );

    expect(res.status).toBe(201);
    expect(res.body.productId).toBe(productId);
    expect(res.body.vendorId).toBe(vendorId);
    expect(res.body.costPrice).toBe('10.00');

    const [row] = await pg.db
      .select()
      .from(productSuppliers)
      .where(
        and(
          eq(productSuppliers.productId, productId),
          eq(productSuppliers.vendorId, vendorId),
        ),
      );
    expect(row.costPrice).toBe('10.00');
  });

  it('accepts purchase-returns decimal-string payload { vendorId, costPrice: "15.00" } and persists it', async () => {
    const res = await dispatchJsonRequest(
      app,
      'POST',
      `/api/products/${productId}/suppliers`,
      {
        vendorId,
        costPrice: '15.00',
      },
    );

    expect(res.status).toBe(201);
    expect(res.body.costPrice).toBe('15.00');
  });

  it('accepts numeric backwards-compat payload from archive.e2e-spec.ts', async () => {
    const res = await dispatchJsonRequest(
      app,
      'POST',
      `/api/products/${productId}/suppliers`,
      {
        vendorId,
        isPreferred: true,
        costPrice: 10,
        minPurchaseQty: 1,
      },
    );

    expect(res.status).toBe(201);
    expect(res.body.isPreferred).toBe(true);
    expect(res.body.costPrice).toBe('10');
    expect(res.body.minPurchaseQty).toBe('1');
  });

  it('accepts full optional decimal strings (discountPercent, minPurchaseQty)', async () => {
    const res = await dispatchJsonRequest(
      app,
      'POST',
      `/api/products/${productId}/suppliers`,
      {
        vendorId,
        costPrice: '24.50',
        discountPercent: '5.5',
        minPurchaseQty: '2.5',
        isPreferred: true,
      },
    );

    expect(res.status).toBe(201);
    expect(res.body.costPrice).toBe('24.50');
    expect(res.body.discountPercent).toBe('5.5');
    expect(res.body.minPurchaseQty).toBe('2.5');
  });

  it('handles null optional numeric fields in AddSupplierDto without crashing in ProductsWriteService', async () => {
    const res = await dispatchJsonRequest(
      app,
      'POST',
      `/api/products/${productId}/suppliers`,
      {
        vendorId,
        costPrice: null,
        discountPercent: null,
        minPurchaseQty: null,
      },
    );

    expect(res.status).toBe(201);
    expect(res.body.costPrice).toBe('0');
    expect(res.body.discountPercent).toBeNull();
    expect(res.body.minPurchaseQty).toBeNull();
  });

  it('rejects invalid AddSupplierDto values and non-whitelisted properties with 400', async () => {
    const invalidPayloads: Array<{
      name: string;
      payload: Record<string, unknown>;
      expectedErrorCode: string;
    }> = [
      {
        name: 'negative string costPrice',
        payload: { vendorId, costPrice: '-1.00' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'negative numeric costPrice',
        payload: { vendorId, costPrice: -1 },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'negative minPurchaseQty',
        payload: { vendorId, minPurchaseQty: '-2' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'non-numeric costPrice',
        payload: { vendorId, costPrice: 'abc' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'empty string costPrice',
        payload: { vendorId, costPrice: '' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'whitespace costPrice',
        payload: { vendorId, costPrice: '   ' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'boolean true costPrice',
        payload: { vendorId, costPrice: true },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'boolean false costPrice',
        payload: { vendorId, costPrice: false },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'discountPercent below 0',
        payload: { vendorId, discountPercent: '-1' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'discountPercent above 100',
        payload: { vendorId, discountPercent: '101' },
        expectedErrorCode: 'VALIDATION_ERROR',
      },
      {
        name: 'non-whitelisted minOrderQty & currencyCode',
        payload: {
          vendorId,
          costPrice: '10.00',
          minOrderQty: 1,
          currencyCode: 'EUR',
        },
        expectedErrorCode: 'UNKNOWN_PROPERTIES',
      },
    ];

    for (const tc of invalidPayloads) {
      const res = await dispatchJsonRequest(
        app,
        'POST',
        `/api/products/${productId}/suppliers`,
        tc.payload,
      );
      expect({ name: tc.name, status: res.status }).toEqual({
        name: tc.name,
        status: 400,
      });
      expect({ name: tc.name, errorCode: res.body.errorCode }).toEqual({
        name: tc.name,
        errorCode: tc.expectedErrorCode,
      });
    }
  });

  it('rejects non-finite numbers (NaN, Infinity), empty strings, objects, and arrays directly in ApiValidationPipe', async () => {
    const pipe = createGlobalValidationPipe();

    for (const badCostPrice of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '',
      '   ',
      {},
      [],
    ]) {
      await expect(
        pipe.transform(
          { vendorId, costPrice: badCostPrice },
          { type: 'body', metatype: AddSupplierDto },
        ),
      ).rejects.toThrow();
    }
  });
});
