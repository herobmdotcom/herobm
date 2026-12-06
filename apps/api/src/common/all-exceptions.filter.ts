import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import type { FieldErrorDto } from './dto/error-response.dto';
import {
  RequestWithId,
  resolveRequestId,
} from './middleware/request-id.middleware';

const ENVELOPE_RESERVED_KEYS = new Set([
  'statusCode',
  'errorCode',
  'message',
  'fieldErrors',
  'hint',
  'requestId',
  'timestamp',
  'path',
  'error',
]);

function mapDefaultErrorCode(
  statusCode: number,
  pgCode?: string,
  hasFieldErrors?: boolean,
): string {
  if (pgCode === '23505') return 'UNIQUE_CONSTRAINT_VIOLATION';
  if (pgCode === '23503') return 'FOREIGN_KEY_VIOLATION';
  if (pgCode === '23514') return 'CHECK_CONSTRAINT_VIOLATION';

  switch (statusCode) {
    case 400:
      return hasFieldErrors ? 'VALIDATION_ERROR' : 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 412:
      return 'PRECONDITION_FAILED';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 429:
      return 'RATE_LIMITED';
    default:
      return statusCode >= 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR';
  }
}

function stringifyPrimitiveOrFallback(
  value: unknown,
  fallback: string,
): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
}

function normalizeMessageValue(value: unknown, fallback: string): string {
  if (Array.isArray(value)) {
    const joined = value
      .map((item) => stringifyPrimitiveOrFallback(item, ''))
      .filter(Boolean)
      .join('; ');
    return joined || fallback;
  }
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  return stringifyPrimitiveOrFallback(value, fallback);
}

/**
 * Global exception filter that catches ALL unhandled exceptions and:
 * 1. Logs structured JSON to stdout (for local logging / centralized observability)
 * 2. Returns a deterministic ErrorResponseDto payload to the client
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithId>();
    const response = ctx.getResponse<Response>();

    const requestId =
      request.requestId || resolveRequestId(request.headers?.['x-request-id']);
    if (!response.headersSent) {
      response.setHeader?.('X-Request-Id', requestId);
    }

    let statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    // Native DB Constraint Mapping (ADV-030 enhancement)
    const rawPgCode =
      (exception as Record<string, unknown>)?.code ||
      ((exception as Record<string, unknown>)?.cause as Record<string, unknown>)
        ?.code;
    const pgCode = typeof rawPgCode === 'string' ? rawPgCode : undefined;
    const pgDetail =
      (exception as Record<string, unknown>)?.detail ||
      ((exception as Record<string, unknown>)?.cause as Record<string, unknown>)
        ?.detail;

    if (pgCode === '23505') {
      statusCode = HttpStatus.CONFLICT;
    } else if (pgCode === '23503') {
      statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
    } else if (pgCode === '23514') {
      statusCode = HttpStatus.BAD_REQUEST;
    }

    let rawMessage: unknown;
    let explicitCode: string | undefined;
    let fieldErrors: FieldErrorDto[] | undefined;
    let hint: string | undefined;
    const safeDomainExtras: Record<string, unknown> = {};

    if (exception instanceof HttpException) {
      const resp = exception.getResponse();
      if (typeof resp === 'object' && resp !== null) {
        const respObj = resp as Record<string, unknown>;
        rawMessage = respObj.message ?? exception.message;
        if (typeof respObj.errorCode === 'string' && respObj.errorCode) {
          explicitCode = respObj.errorCode;
        } else if (typeof respObj.code === 'string' && respObj.code) {
          explicitCode = respObj.code;
        }
        if (Array.isArray(respObj.fieldErrors)) {
          fieldErrors = respObj.fieldErrors as FieldErrorDto[];
        }
        if (typeof respObj.hint === 'string' && respObj.hint) {
          hint = respObj.hint;
        }
        for (const [k, v] of Object.entries(respObj)) {
          if (!ENVELOPE_RESERVED_KEYS.has(k)) {
            safeDomainExtras[k] = v;
          }
        }
      } else {
        rawMessage = resp ?? exception.message;
      }
    } else if (exception instanceof Error) {
      rawMessage = exception.message;
    } else {
      rawMessage = String(exception);
    }

    let message = normalizeMessageValue(
      rawMessage,
      exception instanceof Error ? exception.message : 'Internal server error',
    );

    if (pgCode && pgDetail) {
      message = `${message} (DB Detail: ${stringifyPrimitiveOrFallback(pgDetail, '')})`;
    }

    const errorCode =
      explicitCode ||
      (message === 'INVENTORY_GAP'
        ? 'INVENTORY_GAP'
        : mapDefaultErrorCode(statusCode, pgCode, Boolean(fieldErrors)));

    const stack = exception instanceof Error ? exception.stack : undefined;

    // Structured JSON log for local log parsing (always includes full details server-side)
    const isServerError = statusCode >= 500;
    const logPayload = {
      event: isServerError ? 'unhandled_exception' : 'client_error',
      method: request.method,
      path: request.url,
      statusCode,
      errorCode,
      requestId,
      message,
      stack: isServerError && stack ? stack : null,
      timestamp: new Date().toISOString(),
    };

    if (isServerError) {
      this.logger.error(JSON.stringify(logPayload), stack);
    } else {
      this.logger.warn(JSON.stringify(logPayload));
    }

    // ADV-262: In production, do not leak raw 5xx internal errors or PostgreSQL constraint details
    const isProd = process.env.NODE_ENV === 'production';
    let clientMessage = message;
    if (isProd) {
      if (isServerError && !(exception instanceof HttpException)) {
        clientMessage = 'Internal server error';
      } else if (pgCode) {
        clientMessage =
          pgCode === '23505'
            ? 'A conflicting record already exists.'
            : pgCode === '23503'
              ? 'Referenced record does not exist or is still in use.'
              : 'Database constraint violation.';
      }
    }

    response.status(statusCode).json({
      ...safeDomainExtras,
      statusCode,
      errorCode,
      message: clientMessage,
      ...(fieldErrors ? { fieldErrors } : {}),
      ...(hint ? { hint } : {}),
      requestId,
      timestamp: logPayload.timestamp,
      path: request.url,
    });
  }
}
