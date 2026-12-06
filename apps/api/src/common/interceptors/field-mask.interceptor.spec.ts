import { SALES_ORDER_STATE, SALES_ORDER_TRANSITIONS } from '@herobm/shared';
import {
  BadRequestException,
  CallHandler,
  ClassProvider,
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Provider,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as http from 'http';
import { PassThrough } from 'stream';
import { of } from 'rxjs';
import { AppModule } from '../../app.module';
import { SkipCasbin } from '../../auth/casbin.guard';
import { AllExceptionsFilter } from '../all-exceptions.filter';
import { BasePaginationQuery } from '../pagination.dto';
import { createGlobalValidationPipe } from '../pipes/api-validation.pipe';
import { FieldMaskInterceptor } from './field-mask.interceptor';
import { TransitionsIncludeInterceptor } from './transitions-include.interceptor';

@SkipCasbin()
@Controller('sales-orders')
class TestSalesOrdersController {
  @SkipCasbin()
  @Get()
  findAll(@Query() query: BasePaginationQuery) {
    return {
      data: [
        {
          salesOrderId: 'so-1',
          orderNumber: 'SO-001',
          stateCode: SALES_ORDER_STATE.QUOTED,
          customer: { id: 'c-1', name: 'Acme Corp' },
        },
      ],
      limit: query.limit ?? 50,
      total: 1,
    };
  }

  @SkipCasbin()
  @Get(':id')
  findOne() {
    return {
      salesOrderId: 'so-1',
      orderNumber: 'SO-001',
      stateCode: SALES_ORDER_STATE.QUOTED,
      customer: { id: 'c-1', name: 'Acme Corp' },
    };
  }
}

async function dispatchHttpGet(
  app: INestApplication,
  url: string,
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown>;
}> {
  const expressApp = app.getHttpAdapter().getInstance() as (
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ) => void;
  const reqSocket = new PassThrough();
  const resChunks: Buffer[] = [];
  const resSocket = new PassThrough();
  resSocket.on('data', (chunk: Buffer) => resChunks.push(chunk));

  const req = new http.IncomingMessage(reqSocket as never);
  req.method = 'GET';
  req.url = url;
  req.headers = { host: 'localhost' };

  const res = new http.ServerResponse(req);
  res.assignSocket(resSocket as never);

  return new Promise((resolve, reject) => {
    res.on('finish', () => {
      const raw = Buffer.concat(resChunks).toString('utf8');
      const headerEndIdx = raw.indexOf('\r\n\r\n');
      const bodyStr = headerEndIdx >= 0 ? raw.slice(headerEndIdx + 4) : raw;
      const headers: Record<string, string | string[] | undefined> = {};
      for (const [k, v] of Object.entries(res.getHeaders())) {
        if (typeof v === 'number') {
          headers[k.toLowerCase()] = String(v);
        } else {
          headers[k.toLowerCase()] = v;
        }
      }
      try {
        resolve({
          status: res.statusCode,
          headers,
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

describe('FieldMaskInterceptor', () => {
  let interceptor: FieldMaskInterceptor;

  beforeEach(() => {
    interceptor = new FieldMaskInterceptor();
  });

  it('should be defined', () => {
    expect(interceptor).toBeDefined();
  });

  it('should return original data if no fields query parameter is provided', (done) => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ query: {} }),
      }),
    } as ExecutionContext;

    const next = {
      handle: () => of({ id: 1, name: 'Test', metadata: 'hidden' }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({ id: 1, name: 'Test', metadata: 'hidden' });
      done();
    });
  });

  it('should filter fields correctly for a single object', (done) => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ query: { fields: 'id,name' } }),
      }),
    } as ExecutionContext;

    const next = {
      handle: () => of({ id: 1, name: 'Test', metadata: 'hidden' }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({ id: 1, name: 'Test' });
      done();
    });
  });

  it('should filter fields correctly for an array of objects', (done) => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ query: { fields: 'name' } }),
      }),
    } as ExecutionContext;

    const next = {
      handle: () =>
        of([
          { id: 1, name: 'A', metadata: 's1' },
          { id: 2, name: 'B', metadata: 's2' },
        ]),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual([{ name: 'A' }, { name: 'B' }]);
      done();
    });
  });

  it('should filter fields correctly for a paginated response wrapper', (done) => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ query: { fields: 'id' } }),
      }),
    } as ExecutionContext;

    const next = {
      handle: () =>
        of({
          data: [
            { id: 1, name: 'A' },
            { id: 2, name: 'B' },
          ],
          total: 2,
        }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({
        data: [{ id: 1 }, { id: 2 }],
        total: 2,
      });
      done();
    });
  });

  it('supports nested dot-paths across objects, arrays, and pagination metadata', (done) => {
    const setHeader = jest.fn();
    const createdAt = new Date('2026-11-29T00:00:00.000Z');
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          query: {
            fields:
              'salesOrderId,createdAt,customer.name,lines.sku,lines.quantity,',
          },
        }),
        getResponse: () => ({
          headersSent: false,
          getHeader: () => undefined,
          setHeader,
        }),
      }),
    } as unknown as ExecutionContext;

    const next = {
      handle: () =>
        of({
          data: [
            {
              salesOrderId: 'so-1',
              orderNumber: 'SO-001',
              createdAt,
              customer: { id: 'c-1', name: 'Acme Corp', email: 'a@acme.test' },
              lines: [
                {
                  lineId: 'l-1',
                  sku: 'SKU-1',
                  quantity: 5,
                  unitPrice: '10.00',
                },
                {
                  lineId: 'l-2',
                  sku: 'SKU-2',
                  quantity: 2,
                  unitPrice: '20.00',
                },
              ],
            },
          ],
          page: 1,
          limit: 20,
          total: 1,
          nextCursor: 'cur-2',
        }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({
        data: [
          {
            salesOrderId: 'so-1',
            createdAt,
            customer: { name: 'Acme Corp' },
            lines: [
              { sku: 'SKU-1', quantity: 5 },
              { sku: 'SKU-2', quantity: 2 },
            ],
          },
        ],
        page: 1,
        limit: 20,
        total: 1,
        nextCursor: 'cur-2',
      });
      expect(setHeader).not.toHaveBeenCalled();
      done();
    });
  });

  it('sets X-FieldMask-Unknown-Fields header when unknown top-level fields are requested', (done) => {
    const setHeader = jest.fn();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          query: { fields: 'id,nonExistentField' },
        }),
        getResponse: () => ({
          headersSent: false,
          getHeader: () => undefined,
          setHeader,
        }),
      }),
    } as unknown as ExecutionContext;

    const next = {
      handle: () => of({ id: '123', name: 'Order' }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({ id: '123' });
      expect(setHeader).toHaveBeenCalledWith(
        'X-FieldMask-Unknown-Fields',
        'nonExistentField',
      );
      done();
    });
  });

  it('throws 400 INVALID_FIELD_MASK with available fields hint when strictFields=true', (done) => {
    const setHeader = jest.fn();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          query: { fields: 'id,typoField', strictFields: 'true' },
        }),
        getResponse: () => ({
          headersSent: false,
          getHeader: () => undefined,
          setHeader,
        }),
      }),
    } as unknown as ExecutionContext;

    const next = {
      handle: () => of({ id: '123', orderNumber: 'SO-1', stage: 'initial' }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe({
      next: () => done.fail('Expected BadRequestException'),
      error: (err) => {
        expect(err).toBeInstanceOf(BadRequestException);
        const body = (err as BadRequestException).getResponse() as Record<
          string,
          unknown
        >;
        expect(body.errorCode).toBe('INVALID_FIELD_MASK');
        expect(body.hint).toBe(
          'Available top-level fields: id, orderNumber, stage',
        );
        done();
      },
    });
  });

  it('does not warn or fail on empty result arrays even with strictFields=true', (done) => {
    const setHeader = jest.fn();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          query: { fields: 'id,orderNumber', strictFields: 'true' },
        }),
        getResponse: () => ({
          headersSent: false,
          getHeader: () => undefined,
          setHeader,
        }),
      }),
    } as unknown as ExecutionContext;

    const next = {
      handle: () => of({ data: [], total: 0 }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({ data: [], total: 0 });
      expect(setHeader).not.toHaveBeenCalled();
      done();
    });
  });

  it('bypasses non-GET requests, Buffer, StreamableFile, headersSent, and non-JSON Content-Type', (done) => {
    const postCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', query: { fields: 'id' } }),
        getResponse: () => ({}),
      }),
    } as unknown as ExecutionContext;
    interceptor
      .intercept(postCtx, { handle: () => of({ id: 1, extra: 2 }) })
      .subscribe((res1) => {
        expect(res1).toEqual({ id: 1, extra: 2 });

        const bufCtx = {
          switchToHttp: () => ({
            getRequest: () => ({ method: 'GET', query: { fields: 'id' } }),
            getResponse: () => ({
              headersSent: false,
              getHeader: () => 'application/pdf',
            }),
          }),
        } as unknown as ExecutionContext;
        const pdf = Buffer.from('pdf');
        interceptor
          .intercept(bufCtx, { handle: () => of(pdf) })
          .subscribe((res2) => {
            expect(res2).toBe(pdf);

            const streamCtx = {
              switchToHttp: () => ({
                getRequest: () => ({ method: 'GET', query: { fields: 'id' } }),
                getResponse: () => ({
                  headersSent: false,
                  getHeader: () => undefined,
                }),
              }),
            } as unknown as ExecutionContext;
            const stream = new StreamableFile(Buffer.from('csv'));
            interceptor
              .intercept(streamCtx, { handle: () => of(stream) })
              .subscribe((res3) => {
                expect(res3).toBe(stream);

                const sentCtx = {
                  switchToHttp: () => ({
                    getRequest: () => ({
                      method: 'GET',
                      query: { fields: 'id' },
                    }),
                    getResponse: () => ({
                      headersSent: true,
                      getHeader: () => undefined,
                    }),
                  }),
                } as unknown as ExecutionContext;
                interceptor
                  .intercept(sentCtx, {
                    handle: () => of({ id: 1, raw: true }),
                  })
                  .subscribe((res4) => {
                    expect(res4).toEqual({ id: 1, raw: true });
                    done();
                  });
              });
          });
      });
  });

  it('retains _transitions when include=_transitions is set alongside fields', (done) => {
    const setHeader = jest.fn();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          query: {
            include: '_transitions',
            fields: 'salesOrderId',
            strictFields: 'true',
          },
        }),
        getResponse: () => ({
          headersSent: false,
          getHeader: () => undefined,
          setHeader,
        }),
      }),
    } as unknown as ExecutionContext;

    const next = {
      handle: () =>
        of({
          salesOrderId: 'so-1',
          stateCode: SALES_ORDER_STATE.QUOTED,
          _transitions: SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.QUOTED],
        }),
    } as CallHandler;

    interceptor.intercept(context, next).subscribe((result) => {
      expect(result).toEqual({
        salesOrderId: 'so-1',
        _transitions: SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.QUOTED],
      });
      expect(setHeader).not.toHaveBeenCalled();
      done();
    });
  });
});

describe('AppModule FieldMaskInterceptor + TransitionsIncludeInterceptor composition', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const appModuleProviders = (Reflect.getMetadata('providers', AppModule) ??
      []) as Provider[];
    const interceptorProviders = appModuleProviders.filter(
      (provider): provider is ClassProvider =>
        typeof provider === 'object' &&
        provider !== null &&
        'provide' in provider &&
        provider.provide === APP_INTERCEPTOR &&
        'useClass' in provider &&
        (provider.useClass === FieldMaskInterceptor ||
          provider.useClass === TransitionsIncludeInterceptor),
    );

    expect(interceptorProviders.map((p) => p.useClass)).toEqual([
      FieldMaskInterceptor,
      TransitionsIncludeInterceptor,
    ]);

    const moduleRef = await Test.createTestingModule({
      controllers: [TestSalesOrdersController],
      providers: interceptorProviders as Provider[],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(createGlobalValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('retains _transitions when ?include=_transitions&fields=salesOrderId omits stateCode and _transitions', async () => {
    const expectedTransitions =
      SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.QUOTED];

    const singleRes = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?include=_transitions&fields=salesOrderId',
    );
    expect(singleRes.status).toBe(200);
    expect(singleRes.body).toEqual({
      salesOrderId: 'so-1',
      _transitions: expectedTransitions,
    });
    expect(singleRes.headers['x-fieldmask-unknown-fields']).toBeUndefined();

    const listRes = await dispatchHttpGet(
      app,
      '/api/sales-orders?limit=2&include=_transitions&fields=salesOrderId&strictFields=true',
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body).toEqual({
      data: [
        {
          salesOrderId: 'so-1',
          _transitions: expectedTransitions,
        },
      ],
      limit: 2,
      total: 1,
    });
  });

  it('returns { salesOrderId, _transitions } when ?include=_transitions&fields=salesOrderId,_transitions omits stateCode', async () => {
    const res = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?include=_transitions&fields=salesOrderId,_transitions',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      salesOrderId: 'so-1',
      _transitions: SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.QUOTED],
    });
    expect(res.headers['x-fieldmask-unknown-fields']).toBeUndefined();
  });

  it('returns 200 OK with strictFields=true when ?include=_transitions is combined with _transitions in fields', async () => {
    const expectedTransitions =
      SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.QUOTED];

    const withStateCode = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?include=_transitions&fields=salesOrderId,stateCode,_transitions&strictFields=true',
    );
    expect(withStateCode.status).toBe(200);
    expect(withStateCode.body).toEqual({
      salesOrderId: 'so-1',
      stateCode: SALES_ORDER_STATE.QUOTED,
      _transitions: expectedTransitions,
    });

    const withoutStateCode = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?include=_transitions&fields=salesOrderId,_transitions&strictFields=true',
    );
    expect(withoutStateCode.status).toBe(200);
    expect(withoutStateCode.body).toEqual({
      salesOrderId: 'so-1',
      _transitions: expectedTransitions,
    });
  });

  it('returns { salesOrderId } only when ?fields=salesOrderId is called without include=_transitions', async () => {
    const res = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?fields=salesOrderId',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      salesOrderId: 'so-1',
    });
    expect(res.body._transitions).toBeUndefined();
  });

  it('returns 400 INVALID_FIELD_MASK for ?fields=salesOrderId,_transitions&strictFields=true without include=_transitions', async () => {
    const res = await dispatchHttpGet(
      app,
      '/api/sales-orders/so-1?fields=salesOrderId,_transitions&strictFields=true',
    );
    expect(res.status).toBe(400);
    expect(res.headers['x-fieldmask-unknown-fields']).toBe('_transitions');
    expect(res.body).toMatchObject({
      statusCode: 400,
      errorCode: 'INVALID_FIELD_MASK',
      message: 'Unknown field(s) requested: _transitions',
    });
  });
});
