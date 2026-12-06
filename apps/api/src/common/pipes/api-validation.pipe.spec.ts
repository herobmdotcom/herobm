import { PROJECT_STATE, PROJECT_TRANSITIONS } from '@herobm/shared';
import {
  BadRequestException,
  Body,
  ClassProvider,
  Controller,
  Get,
  INestApplication,
  Post,
  Provider,
  Query,
  Req,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsOptional, IsString } from 'class-validator';
import * as http from 'http';
import { PassThrough } from 'stream';
import { AppModule } from '../../app.module';
import { SkipCasbin } from '../../auth/casbin.guard';
import { AllExceptionsFilter } from '../all-exceptions.filter';
import { FieldMaskInterceptor } from '../interceptors/field-mask.interceptor';
import { TransitionsIncludeInterceptor } from '../interceptors/transitions-include.interceptor';
import { requestIdMiddleware } from '../middleware/request-id.middleware';
import { BasePaginationQuery } from '../pagination.dto';
import {
  ProjectLedgerQueryDto,
  ProjectResourceQueryDto,
} from '../../projects/dto';
import {
  ApiValidationPipe,
  createGlobalValidationPipe,
} from './api-validation.pipe';

export class StandaloneFilterQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class CustomIncludeQueryDto {
  @IsOptional()
  @IsString()
  include?: string;

  @IsOptional()
  @IsString()
  q?: string;
}

export class InheritedIncludeQueryDto extends CustomIncludeQueryDto {
  @IsOptional()
  @IsString()
  tag?: string;
}

export class CreateSampleBodyDto {
  @IsString()
  name!: string;
}

@SkipCasbin()
@Controller('projects')
class TestProjectsQueryController {
  @SkipCasbin()
  @Get()
  findAll(
    @Query() query: BasePaginationQuery,
    @Req() req: { query?: Record<string, unknown> },
  ) {
    return {
      data: [
        {
          projectId: 'proj-1',
          name: 'Alpha Bridge',
          stateCode: PROJECT_STATE.DRAFT,
          budget: '1000.00',
        },
      ],
      limit: query.limit ?? 50,
      total: 1,
      _receivedQueryKeys: Object.keys(query),
      _rawQueryKeys: Object.keys(req.query ?? {}),
    };
  }
}

@SkipCasbin()
@Controller('standalone-items')
class TestStandaloneQueryController {
  @SkipCasbin()
  @Get()
  findAll(@Query() query: StandaloneFilterQueryDto) {
    return {
      id: 'item-1',
      title: 'Bolt Kit',
      filterQ: query.q ?? null,
    };
  }

  @SkipCasbin()
  @Post()
  create(@Body() body: CreateSampleBodyDto) {
    return { created: true, name: body.name };
  }
}

@SkipCasbin()
@Controller('custom-include')
class TestCustomIncludeController {
  @SkipCasbin()
  @Get()
  findAll(@Query() query: CustomIncludeQueryDto) {
    return {
      id: 'custom-1',
      stateCode: PROJECT_STATE.ACTIVE,
      receivedInclude: query.include ?? null,
    };
  }
}

@SkipCasbin()
@Controller('projects-query-test')
class TestProjectsFilterQueryController {
  @SkipCasbin()
  @Get('resources')
  findResources(@Query() query: ProjectResourceQueryDto) {
    return {
      isActive: query.isActive,
      typeofIsActive: typeof query.isActive,
    };
  }

  @SkipCasbin()
  @Get('ledger')
  findLedger(@Query() query: ProjectLedgerQueryDto) {
    return {
      isBillable: query.isBillable,
      isBilled: query.isBilled,
      typeofIsBillable: typeof query.isBillable,
      typeofIsBilled: typeof query.isBilled,
    };
  }
}

async function dispatchHttpRequest(
  app: INestApplication,
  method: 'GET' | 'POST',
  url: string,
  bodyPayload?: unknown,
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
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
      const headers: Record<string, string | string[] | undefined> = {};
      for (const [k, v] of Object.entries(res.getHeaders())) {
        headers[k.toLowerCase()] = typeof v === 'number' ? String(v) : v;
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

describe('ApiValidationPipe', () => {
  let pipe: ApiValidationPipe;

  beforeEach(() => {
    pipe = createGlobalValidationPipe();
  });

  it('strips undeclared global interceptor keys from query DTO without mutating original query object', async () => {
    const rawQuery = {
      limit: '2',
      fields: 'projectId,name',
      strictFields: 'true',
      include: '_transitions',
    };

    const result = (await pipe.transform(rawQuery, {
      type: 'query',
      metatype: BasePaginationQuery,
    })) as BasePaginationQuery;

    expect(result).toBeInstanceOf(BasePaginationQuery);
    expect(result.limit).toBe(2);
    expect((result as Record<string, unknown>).fields).toBeUndefined();
    expect((result as Record<string, unknown>).strictFields).toBeUndefined();
    expect((result as Record<string, unknown>).include).toBeUndefined();

    // Original request.query remains untouched for downstream interceptors
    expect(rawQuery).toEqual({
      limit: '2',
      fields: 'projectId,name',
      strictFields: 'true',
      include: '_transitions',
    });
  });

  it('still rejects unknown query properties with 400 UNKNOWN_PROPERTIES when interceptor keys are also present', async () => {
    let caught: unknown;
    try {
      await pipe.transform(
        { fields: 'id', bogus: '1' },
        { type: 'query', metatype: BasePaginationQuery },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    const body = (caught as BadRequestException).getResponse() as {
      errorCode: string;
      hint: string;
      fieldErrors: Array<{ field: string }>;
    };
    expect(body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(body.fieldErrors.map((f) => f.field)).toEqual(['bogus']);
    expect(body.hint).toBe(
      'Remove unrecognized properties: bogus. Refer to the OpenAPI schema for allowed fields.',
    );
  });

  it('preserves and validates fields/include/strictFields when explicitly declared on a DTO or base class', async () => {
    const directRes = (await pipe.transform(
      { include: '_transitions', q: 'alpha' },
      { type: 'query', metatype: CustomIncludeQueryDto },
    )) as CustomIncludeQueryDto;
    expect(directRes.include).toBe('_transitions');
    expect(directRes.q).toBe('alpha');

    const inheritedRes = (await pipe.transform(
      { include: 'lines', tag: 'vip' },
      { type: 'query', metatype: InheritedIncludeQueryDto },
    )) as InheritedIncludeQueryDto;
    expect(inheritedRes.include).toBe('lines');
    expect(inheritedRes.tag).toBe('vip');
  });

  it('still rejects fields/strictFields/include on body DTOs with 400 UNKNOWN_PROPERTIES', async () => {
    let caught: unknown;
    try {
      await pipe.transform(
        { name: 'Widget', fields: 'shouldFail', include: '_transitions' },
        { type: 'body', metatype: CreateSampleBodyDto },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    const body = (caught as BadRequestException).getResponse() as {
      errorCode: string;
      fieldErrors: Array<{ field: string }>;
    };
    expect(body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(body.fieldErrors.map((f) => f.field).sort()).toEqual([
      'fields',
      'include',
    ]);
  });

  it('leaves primitive @Query("fields") and @Param() untouched', async () => {
    const primitiveQuery = await pipe.transform('id,name', {
      type: 'query',
      data: 'fields',
      metatype: String,
    });
    expect(primitiveQuery).toBe('id,name');

    const paramVal = await pipe.transform('proj-123', {
      type: 'param',
      data: 'id',
      metatype: String,
    });
    expect(paramVal).toBe('proj-123');
  });
});

describe('ApiValidationPipe + NestJS HTTP Pipeline Integration', () => {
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

    const moduleRef = await Test.createTestingModule({
      controllers: [
        TestProjectsQueryController,
        TestStandaloneQueryController,
        TestCustomIncludeController,
        TestProjectsFilterQueryController,
      ],
      providers: interceptorProviders as Provider[],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(requestIdMiddleware);
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(createGlobalValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('allows ?fields=, ?strictFields=true, and ?include=_transitions on BasePaginationQuery endpoints and applies interceptors', async () => {
    const res = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects?limit=2&fields=projectId,name&include=_transitions&strictFields=true',
    );

    expect(res.status).toBe(200);
    expect(res.headers['x-fieldmask-unknown-fields']).toBeUndefined();
    expect(res.body).toEqual({
      data: [
        {
          projectId: 'proj-1',
          name: 'Alpha Bridge',
          _transitions: PROJECT_TRANSITIONS[PROJECT_STATE.DRAFT],
        },
      ],
      limit: 2,
      total: 1,
      _receivedQueryKeys: [
        'q',
        'limit',
        'cursor',
        'direction',
        'sort',
        'sortDirection',
        'page',
      ],
      _rawQueryKeys: ['limit', 'fields', 'include', 'strictFields'],
    });
  });

  it('still rejects unknown query params on BasePaginationQuery when ?fields= is present', async () => {
    const res = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects?fields=projectId&bogus=1',
    );

    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(res.body.hint).toBe(
      'Remove unrecognized properties: bogus. Refer to the OpenAPI schema for allowed fields.',
    );
    expect(res.body.fieldErrors).toEqual([
      expect.objectContaining({
        field: 'bogus',
        constraints: expect.objectContaining({
          whitelistValidation: 'property bogus should not exist',
        }),
      }),
    ]);
  });

  it('handles empty ?fields= and non-boolean ?strictFields=notabool cleanly on @Query() DTO endpoints', async () => {
    const emptyFieldsRes = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects?fields=',
    );
    expect(emptyFieldsRes.status).toBe(200);
    expect(
      (emptyFieldsRes.body.data as Array<Record<string, unknown>>)[0],
    ).toMatchObject({
      projectId: 'proj-1',
      name: 'Alpha Bridge',
      budget: '1000.00',
    });

    const nonBoolStrictRes = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects?fields=projectId&strictFields=notabool',
    );
    expect(nonBoolStrictRes.status).toBe(200);
    expect(nonBoolStrictRes.body.data).toEqual([{ projectId: 'proj-1' }]);

    const nonBoolUnknownRes = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects?fields=nonExistent&strictFields=notabool',
    );
    expect(nonBoolUnknownRes.status).toBe(200);
    expect(nonBoolUnknownRes.headers['x-fieldmask-unknown-fields']).toBe(
      'nonExistent',
    );
  });

  it('supports standalone @Query() DTO endpoints with ?fields=&strictFields=true while rejecting unknown query params', async () => {
    const okRes = await dispatchHttpRequest(
      app,
      'GET',
      '/api/standalone-items?q=bolt&fields=id,title&strictFields=true',
    );
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({
      id: 'item-1',
      title: 'Bolt Kit',
    });

    const badRes = await dispatchHttpRequest(
      app,
      'GET',
      '/api/standalone-items?q=bolt&fields=id&bogusParam=xyz',
    );
    expect(badRes.status).toBe(400);
    expect(badRes.body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(badRes.body.hint).toContain('bogusParam');
  });

  it('preserves explicitly declared include property on custom @Query() DTO endpoints', async () => {
    const res = await dispatchHttpRequest(
      app,
      'GET',
      '/api/custom-include?include=audit&fields=id,receivedInclude&strictFields=true',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 'custom-1',
      receivedInclude: 'audit',
    });
  });

  it('still rejects unknown properties on POST request bodies with 400 UNKNOWN_PROPERTIES', async () => {
    const res = await dispatchHttpRequest(
      app,
      'POST',
      '/api/standalone-items',
      { name: 'Valid', unknownBodyProp: 123, fields: 'shouldReject' },
    );
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('UNKNOWN_PROPERTIES');
    expect(res.body.hint).toContain('unknownBodyProp');
    expect(res.body.hint).toContain('fields');
  });

  it('parses ProjectResourceQueryDto.isActive and ProjectLedgerQueryDto.{isBillable, isBilled} booleans and rejects bogus values', async () => {
    const resActiveTrue = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/resources?isActive=true',
    );
    expect(resActiveTrue.status).toBe(200);
    expect(resActiveTrue.body).toEqual({
      isActive: true,
      typeofIsActive: 'boolean',
    });

    const resActiveFalse = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/resources?isActive=false',
    );
    expect(resActiveFalse.status).toBe(200);
    expect(resActiveFalse.body).toEqual({
      isActive: false,
      typeofIsActive: 'boolean',
    });

    const resActiveBogus = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/resources?isActive=bogus',
    );
    expect(resActiveBogus.status).toBe(400);
    expect(resActiveBogus.body.errorCode).toBe('VALIDATION_ERROR');

    const resLedgerOk = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/ledger?isBillable=true&isBilled=false',
    );
    expect(resLedgerOk.status).toBe(200);
    expect(resLedgerOk.body).toEqual({
      isBillable: true,
      isBilled: false,
      typeofIsBillable: 'boolean',
      typeofIsBilled: 'boolean',
    });

    const resLedgerBogus = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/ledger?isBillable=bogus',
    );
    expect(resLedgerBogus.status).toBe(400);
    expect(resLedgerBogus.body.errorCode).toBe('VALIDATION_ERROR');

    const resBilledBogus = await dispatchHttpRequest(
      app,
      'GET',
      '/api/projects-query-test/ledger?isBilled=bogus',
    );
    expect(resBilledBogus.status).toBe(400);
    expect(resBilledBogus.body.errorCode).toBe('VALIDATION_ERROR');
  });
});
