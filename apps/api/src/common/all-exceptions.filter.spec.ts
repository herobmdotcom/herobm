import {
  ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { IsNotEmpty, IsString } from 'class-validator';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { validationExceptionFactory } from './validation-exception.factory';

export class TestWhitelistDto {
  @IsString()
  @IsNotEmpty()
  customerId!: string;
}

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let mockResponse: {
    status: jest.Mock;
    json: jest.Mock;
    setHeader: jest.Mock;
    headersSent: boolean;
  };
  let mockRequest: {
    method: string;
    url: string;
    requestId?: string;
    headers?: Record<string, string>;
  };
  let mockHost: ArgumentsHost;
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
      headersSent: false,
    };
    mockRequest = {
      method: 'GET',
      url: '/api/sales-orders',
    };
    mockHost = {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
        getResponse: () => mockResponse,
      }),
    } as unknown as ArgumentsHost;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('should log HttpException (404) as structured JSON via warn', () => {
    const exception = new HttpException('Not Found', HttpStatus.NOT_FOUND);

    filter.catch(exception, mockHost);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(warnSpy.mock.calls[0][0]);
    expect(payload.event).toBe('client_error');
    expect(payload.method).toBe('GET');
    expect(payload.path).toBe('/api/sales-orders');
    expect(payload.statusCode).toBe(404);
    expect(payload.message).toBe('Not Found');

    expect(mockResponse.status).toHaveBeenCalledWith(404);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        errorCode: 'NOT_FOUND',
        message: 'Not Found',
        path: '/api/sales-orders',
        requestId: expect.stringMatching(/^req_/),
      }),
    );
  });

  it('should log unknown Error as 500 via error logger', () => {
    const exception = new Error('Database connection lost');

    filter.catch(exception, mockHost);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(errorSpy.mock.calls[0][0]);
    expect(payload.event).toBe('unhandled_exception');
    expect(payload.statusCode).toBe(500);
    expect(payload.message).toBe('Database connection lost');
    expect(payload.stack).toBeDefined();

    expect(mockResponse.status).toHaveBeenCalledWith(500);
  });

  it('should handle non-Error throws (string) as 500', () => {
    filter.catch('Something unexpected', mockHost);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(errorSpy.mock.calls[0][0]);
    expect(payload.statusCode).toBe(500);
    expect(payload.message).toBe('Something unexpected');
    expect(payload.stack).toBeNull();

    expect(mockResponse.status).toHaveBeenCalledWith(500);
  });

  it('should log HttpException (403) as warn, not error', () => {
    const exception = new HttpException('Forbidden', HttpStatus.FORBIDDEN);

    filter.catch(exception, mockHost);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(mockResponse.status).toHaveBeenCalledWith(403);
  });

  describe('Postgres Error Mapping', () => {
    it('should map Postgres code 23505 to 409 Conflict', () => {
      const error = { code: '23505', detail: 'Key already exists' };
      filter.catch(error, mockHost);

      expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'UNIQUE_CONSTRAINT_VIOLATION',
          message: expect.stringContaining('DB Detail: Key already exists'),
        }),
      );
    });

    it('should map Postgres code 23503 to 422 Unprocessable Entity', () => {
      const error = { code: '23503', detail: 'Foreign key violation' };
      filter.catch(error, mockHost);

      expect(mockResponse.status).toHaveBeenCalledWith(
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          errorCode: 'FOREIGN_KEY_VIOLATION',
        }),
      );
    });

    it('should map Postgres code 23514 to 400 Bad Request', () => {
      const error = { code: '23514', detail: 'Check constraint violation' };
      filter.catch(error, mockHost);

      expect(mockResponse.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          errorCode: 'CHECK_CONSTRAINT_VIOLATION',
        }),
      );
    });
  });

  describe('Structured Agent Error Envelope & Sanitization', () => {
    it('always normalizes array messages into a single string and preserves requestId', () => {
      mockRequest.requestId = 'req_trace_123';
      const exception = new BadRequestException([
        'orderNumber must be a string',
        'quantity must not be less than 1',
      ]);

      filter.catch(exception, mockHost);

      expect(mockResponse.setHeader).toHaveBeenCalledWith(
        'X-Request-Id',
        'req_trace_123',
      );
      const body = mockResponse.json.mock.calls[0][0];
      expect(typeof body.message).toBe('string');
      expect(body.message).toBe(
        'orderNumber must be a string; quantity must not be less than 1',
      );
      expect(body.requestId).toBe('req_trace_123');
      expect(body.errorCode).toBe('BAD_REQUEST');
    });

    it('formats nested ValidationError via validationExceptionFactory with fieldErrors and single-string message', () => {
      const errors: ValidationError[] = [
        {
          property: 'lines',
          children: [
            {
              property: '0',
              children: [
                {
                  property: 'quantity',
                  constraints: { min: 'quantity must not be less than 1' },
                },
              ],
            },
          ],
        },
      ];

      const exc = validationExceptionFactory(errors);
      filter.catch(exc, mockHost);

      const body = mockResponse.json.mock.calls[0][0];
      expect(body.statusCode).toBe(400);
      expect(body.errorCode).toBe('VALIDATION_ERROR');
      expect(body.message).toBe('quantity must not be less than 1');
      expect(body.fieldErrors).toEqual([
        {
          field: 'lines.0.quantity',
          constraints: { min: 'quantity must not be less than 1' },
          messages: ['quantity must not be less than 1'],
        },
      ]);
    });

    it('emits 400 UNKNOWN_PROPERTIES with fieldErrors and hint when forbidNonWhitelisted rejects extra properties', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: validationExceptionFactory,
      });

      let caught: unknown;
      try {
        await pipe.transform(
          { customerId: 'cust-1', customer_id: 'cust-1' },
          { type: 'body', metatype: TestWhitelistDto },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(BadRequestException);
      filter.catch(caught, mockHost);

      expect(mockResponse.status).toHaveBeenCalledWith(400);
      const body = mockResponse.json.mock.calls[0][0];
      expect(body.statusCode).toBe(400);
      expect(body.errorCode).toBe('UNKNOWN_PROPERTIES');
      expect(body.hint).toContain('customer_id');
      expect(body.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'customer_id',
          constraints: expect.objectContaining({
            whitelistValidation: expect.stringContaining('customer_id'),
          }),
        }),
      ]);
    });

    it('preserves INVENTORY_GAP + gaps and READ_ONLY_MODE_ACTIVE domain extras', () => {
      const gapExc = new HttpException(
        {
          statusCode: HttpStatus.CONFLICT,
          message: 'INVENTORY_GAP',
          gaps: [{ sku: 'BOLT-1', missing: 3 }],
        },
        HttpStatus.CONFLICT,
      );
      filter.catch(gapExc, mockHost);
      expect(mockResponse.json.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          statusCode: 409,
          errorCode: 'INVENTORY_GAP',
          message: 'INVENTORY_GAP',
          gaps: [{ sku: 'BOLT-1', missing: 3 }],
        }),
      );

      const roExc = new ForbiddenException({
        message: 'Instance is in read-only mode',
        code: 'READ_ONLY_MODE_ACTIVE',
      });
      filter.catch(roExc, mockHost);
      expect(mockResponse.json.mock.calls[1][0]).toEqual(
        expect.objectContaining({
          statusCode: 403,
          errorCode: 'READ_ONLY_MODE_ACTIVE',
          code: 'READ_ONLY_MODE_ACTIVE',
          message: 'Instance is in read-only mode',
        }),
      );
    });

    it('never allows additionalProps to overwrite sanitized NODE_ENV=production messages', () => {
      process.env.NODE_ENV = 'production';
      const pgLeak = Object.assign(
        new Error('duplicate key value violates unique constraint'),
        {
          code: '23505',
          detail: 'Key (email)=(secret@internal.corp) already exists.',
        },
      );

      filter.catch(pgLeak, mockHost);
      const body = mockResponse.json.mock.calls[0][0];
      expect(body.statusCode).toBe(409);
      expect(body.errorCode).toBe('UNIQUE_CONSTRAINT_VIOLATION');
      expect(body.message).toBe('A conflicting record already exists.');
      expect(body.message).not.toContain('secret@internal.corp');
    });
  });
});
