import * as schema from '@herobm/db-schema';
import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NestInterceptor,
  Optional,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as crypto from 'crypto';
import type { Column } from 'drizzle-orm';
import { eq } from 'drizzle-orm';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { DRIZZLE } from '../../drizzle/drizzle.module';
import { IdempotencyService } from './idempotency.service';
import { IDEMPOTENT_KEY, IdempotentConfig } from './idempotent.decorator';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;
const IDEMPOTENCY_HANDLED_SYMBOL = Symbol('idempotencyHandled');

interface RequestLike {
  method?: string;
  originalUrl?: string;
  url?: string;
  path?: string;
  ip?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  user?: {
    userId?: string;
    username?: string;
    authType?: string;
  };
  [IDEMPOTENCY_HANDLED_SYMBOL]?: boolean;
}

interface ResponseLike {
  statusCode?: number;
  headersSent?: boolean;
  status?: (code: number) => unknown;
  setHeader?: (name: string, value: string) => void;
}

export function canonicalizeForHash(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeForHash(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map(
    (k) => `${JSON.stringify(k)}:${canonicalizeForHash(obj[k])}`,
  );
  return `{${entries.join(',')}}`;
}

function toJsonSafe(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function resolveActor(req: RequestLike): string {
  const user = req.user;
  if (user?.authType === 'api_key' && (user.userId || user.username)) {
    return `apikey:${user.userId || user.username}`;
  }
  if (user?.userId) {
    return `user:${user.userId}`;
  }
  if (user?.username) {
    return `user:${user.username}`;
  }
  return `anon:${req.ip || 'unknown'}`;
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(
    @Optional() @Inject(DRIZZLE) private db: DrizzleDB,
    private reflector: Reflector,
    @Optional()
    @Inject(IdempotencyService)
    private readonly idempotencyService?: IdempotencyService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<RequestLike>();
    const res = http.getResponse<ResponseLike | undefined>();

    if (req?.[IDEMPOTENCY_HANDLED_SYMBOL]) {
      return next.handle();
    }
    if (req) {
      req[IDEMPOTENCY_HANDLED_SYMBOL] = true;
    }

    const method = (req?.method || '').toUpperCase();
    const rawHeader = req?.headers?.['idempotency-key'];

    if (rawHeader !== undefined && MUTATING_METHODS.has(method)) {
      const normalized = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (typeof normalized !== 'string') {
        throw new BadRequestException({
          code: 'INVALID_IDEMPOTENCY_KEY',
          message:
            'Idempotency-Key header must be a non-empty string up to 255 characters.',
        });
      }

      const key = normalized.trim();
      if (key.length === 0 || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
        throw new BadRequestException({
          code: 'INVALID_IDEMPOTENCY_KEY',
          message:
            'Idempotency-Key header must be a non-empty string up to 255 characters.',
        });
      }

      if (this.idempotencyService) {
        const path = req.originalUrl || req.url || req.path || '/';
        const actor = resolveActor(req);
        const canonicalBody = canonicalizeForHash(req.body ?? {});
        const requestHash = crypto
          .createHash('sha256')
          .update(`${method}:${path}:${canonicalBody}`)
          .digest('hex');

        return from(
          this.idempotencyService.acquireOrReplay({
            actor,
            key,
            method,
            path,
            requestHash,
          }),
        ).pipe(
          mergeMap((result) => {
            if (result.hit) {
              res?.setHeader?.('Idempotency-Replayed', 'true');
              if (result.statusCode >= 400 && result.statusCode < 500) {
                const payload =
                  typeof result.responseBody === 'string' ||
                  (result.responseBody !== null &&
                    typeof result.responseBody === 'object')
                    ? (result.responseBody as string | Record<string, unknown>)
                    : { message: 'Request failed' };
                return throwError(
                  () => new HttpException(payload, result.statusCode),
                );
              }
              res?.status?.(result.statusCode);
              return of(result.responseBody);
            }

            return next.handle().pipe(
              mergeMap(async (data) => {
                if (
                  res?.headersSent ||
                  data instanceof StreamableFile ||
                  Buffer.isBuffer(data)
                ) {
                  await this.idempotencyService!.release({ actor, key }).catch(
                    () => undefined,
                  );
                  return data;
                }

                const statusCode = res?.statusCode || 200;
                await this.idempotencyService!.complete({
                  actor,
                  key,
                  statusCode,
                  responseBody: toJsonSafe(data),
                }).catch((err) => {
                  this.logger.warn(
                    `Failed to persist idempotency response for ${actor}/${key}: ${err}`,
                  );
                });
                return data;
              }),
              catchError((err: unknown) => {
                if (err instanceof HttpException) {
                  const status = err.getStatus();
                  if (status >= 400 && status < 500) {
                    const errResp = err.getResponse();
                    const responseBody =
                      typeof errResp === 'string'
                        ? { message: errResp }
                        : toJsonSafe(errResp);
                    return from(
                      this.idempotencyService!.complete({
                        actor,
                        key,
                        statusCode: status,
                        responseBody,
                      }).catch(() => undefined),
                    ).pipe(mergeMap(() => throwError(() => err)));
                  }
                }

                return from(
                  this.idempotencyService!.release({ actor, key }).catch(
                    () => undefined,
                  ),
                ).pipe(mergeMap(() => throwError(() => err)));
              }),
            );
          }),
        );
      }
    }

    const config = this.reflector.get<IdempotentConfig>(
      IDEMPOTENT_KEY,
      context.getHandler(),
    );

    if (!config) {
      return next.handle();
    }

    // Legacy client-generated ID fallback (@Idempotent decorator)
    const clientId = req?.body?.[config.idBodyPath];

    if (!clientId || typeof clientId !== 'string') {
      return next.handle();
    }

    return next.handle().pipe(
      catchError((error: { code?: string; cause?: { code?: string } }) => {
        // Postgres UniqueConstraintViolation code is '23505'
        const pgCode = error?.code ?? error?.cause?.code;
        if (pgCode === '23505') {
          this.logger.debug(
            `Idempotency retry detected for ${config.queryKey} (ID: ${clientId}). Fetching existing record.`,
          );

          return from(this.fetchExistingRecord(config, clientId)).pipe(
            mergeMap((existingRecord) => {
              if (existingRecord) {
                res?.status?.(200);
                return of(existingRecord);
              }
              return throwError(() => error);
            }),
          );
        }
        return throwError(() => error);
      }),
    );
  }

  private async fetchExistingRecord(
    config: IdempotentConfig,
    id: string,
  ): Promise<unknown> {
    try {
      const schemaRecord = schema as unknown as Record<
        string,
        Record<string, Column>
      >;
      const table = schemaRecord[config.queryKey];
      if (!table) {
        this.logger.error(
          `Table ${config.queryKey} not found in schema export.`,
        );
        return null;
      }
      const column = table[config.pkField];
      if (!column) {
        this.logger.error(
          `Column ${config.pkField} not found on table ${config.queryKey}.`,
        );
        return null;
      }

      const dbQuery = this.db.query as Record<
        string,
        { findFirst: (args: unknown) => Promise<unknown> }
      >;
      const result = await dbQuery[config.queryKey].findFirst({
        where: eq(column, id),
      });

      return result;
    } catch (err) {
      this.logger.error(`Failed to fetch existing idempotent record: ${err}`);
      return null;
    }
  }
}
