import { customers, organizations } from '@herobm/db-schema';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import * as http from 'http';
import { PassThrough } from 'stream';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { ConvertEmptyStringsToNullMiddleware } from '../common/middleware/convert-empty-strings-to-null.middleware';
import { requestIdMiddleware } from '../common/middleware/request-id.middleware';
import {
  API_GLOBAL_PREFIX,
  API_PREFIX_EXCLUDES,
} from '../common/openapi/openapi.builder';
import { createGlobalValidationPipe } from '../common/pipes/api-validation.pipe';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { DocumentDispatchService } from '../notifications/document-dispatch.service';
import { AppConfigService } from '../settings/app-config.service';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { CreditAssessmentService } from './credit-assessment.service';
import { CustomersWriteService } from './customers-write.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

async function dispatchJsonRequest(
  app: INestApplication,
  method: 'GET' | 'POST' | 'PATCH',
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

describe('CustomersController HTTP Validation (PGlite)', () => {
  const pg = setupPgliteSuite();
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CustomersController],
      providers: [
        CustomersService,
        CustomersWriteService,
        CreditAssessmentService,
        { provide: DRIZZLE, useValue: pg.db },
        {
          provide: AppConfigService,
          useValue: {
            homeCurrency: () => 'EUR',
            creditLimitBehavior: () => 'hard',
            taxProviderMappings: () => ({}),
          },
        },
        {
          provide: CASBIN_ENFORCER,
          useValue: { enforce: jest.fn().mockResolvedValue(true) },
        },
        {
          provide: DocumentDispatchService,
          useValue: { emailDocument: jest.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user?: { username: string; role: string } }).user = {
        username: 'admin',
        role: 'admin',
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
      sql`TRUNCATE herobm_core.master_data_events, herobm_core.customers, herobm_core.organizations CASCADE`,
    );
  });

  it('accepts exact cleaned Ops Portal NewAccountPage payload on POST /api/customers (201 Created) and persists in DB', async () => {
    const res = await dispatchJsonRequest(app, 'POST', '/api/customers', {
      customerNumber: 'CUST-E2E-001',
      name: 'Acme E2E Corp',
      billingAddressCountry: 'US',
      currencyCode: 'USD',
      isTaxRegistered: false,
    });

    expect(res.status).toBe(201);
    expect(res.body.customerNumber).toBe('CUST-E2E-001');
    expect(res.body.name).toBe('Acme E2E Corp');
    expect(res.body.billingAddressCountry).toBe('US');
    expect(res.body.currencyCode).toBe('USD');
    expect(typeof res.body.customerId).toBe('string');

    const [customerRow] = await pg.db
      .select()
      .from(customers)
      .where(eq(customers.customerId, res.body.customerId as string));
    expect(customerRow).toBeDefined();
    expect(customerRow.customerNumber).toBe('CUST-E2E-001');
    expect(customerRow.organizationId).toBeTruthy();

    const [orgRow] = await pg.db
      .select()
      .from(organizations)
      .where(eq(organizations.organizationId, customerRow.organizationId!));
    expect(orgRow).toBeDefined();
    expect(orgRow.name).toBe('Acme E2E Corp');
    expect(orgRow.headquartersCountry).toBe('US');
  });

  it('accepts NewAccountPage payload with empty-string optional fields via ConvertEmptyStringsToNullMiddleware (201 Created)', async () => {
    const res = await dispatchJsonRequest(app, 'POST', '/api/customers', {
      organizationId: '',
      customerNumber: 'CUST-E2E-002',
      name: 'Acme Optional Empty Corp',
      emailAddress1: '',
      telephone1: '',
      billingAddressCountry: 'US',
      customerGroupId: '',
      taxPositionId: '',
      currencyCode: 'USD',
      notes: '',
      parentCustomerId: '',
      businessNumber: '',
      isTaxRegistered: false,
      tradingTermsId: '',
      creditLimit: '',
    });

    expect(res.status).toBe(201);
    expect(res.body.customerNumber).toBe('CUST-E2E-002');
    expect(res.body.name).toBe('Acme Optional Empty Corp');
  });

  it('rejects pre-fix buggy payload including customerDiscount: "0" with 400 UNKNOWN_PROPERTIES', async () => {
    const res = await dispatchJsonRequest(app, 'POST', '/api/customers', {
      customerNumber: 'CUST-BUG-001',
      name: 'Buggy Discount Corp',
      billingAddressCountry: 'US',
      currencyCode: 'USD',
      customerDiscount: '0',
      isTaxRegistered: false,
    });

    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(String(res.body.message)).toContain(
      'property customerDiscount should not exist',
    );
  });

  it('accepts clean UpdateCustomerDto on PATCH /api/customers/:id (200 OK) and rejects parentCustomerName (400 UNKNOWN_PROPERTIES)', async () => {
    const createRes = await dispatchJsonRequest(app, 'POST', '/api/customers', {
      customerNumber: 'CUST-PATCH-001',
      name: 'Patchable Corp',
      billingAddressCountry: 'US',
      currencyCode: 'USD',
      isTaxRegistered: false,
    });
    expect(createRes.status).toBe(201);
    const customerId = createRes.body.customerId as string;

    const validPatchRes = await dispatchJsonRequest(
      app,
      'PATCH',
      `/api/customers/${customerId}`,
      {
        name: 'Patched Corp Name',
        notes: 'Updated notes',
      },
    );
    expect(validPatchRes.status).toBe(200);
    expect(validPatchRes.body.name).toBe('Patched Corp Name');

    const invalidPatchRes = await dispatchJsonRequest(
      app,
      'PATCH',
      `/api/customers/${customerId}`,
      {
        parentCustomerId: null,
        parentCustomerName: 'Leaked UI Name',
      },
    );
    expect(invalidPatchRes.status).toBe(400);
    expect(invalidPatchRes.body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(String(invalidPatchRes.body.message)).toContain(
      'property parentCustomerName should not exist',
    );
  });
});
