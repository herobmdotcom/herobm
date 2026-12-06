import {
  customers,
  products,
  projects,
  purchaseInvoices,
  purchaseOrders,
  salesInvoices,
  salesOrders,
  suppliers,
  workOrders,
} from '@herobm/db-schema';
import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
  Optional,
  PreconditionFailedException,
  SetMetadata,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as crypto from 'crypto';
import { eq } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { from, Observable } from 'rxjs';
import { map, mergeMap } from 'rxjs/operators';
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { DRIZZLE } from '../../drizzle/drizzle.module';

export const ETAG_ENTITY_KEY = 'etagEntity';

export type EtagEntityType =
  | 'sales_order'
  | 'purchase_order'
  | 'sales_invoice'
  | 'purchase_invoice'
  | 'customer'
  | 'supplier'
  | 'product'
  | 'work_order'
  | 'project';

interface EtagEntityConfig {
  table: PgTable;
  pkField: string;
  pkCol: AnyPgColumn;
  modifiedCol: AnyPgColumn;
  sourceIdCol?: AnyPgColumn;
}

const ETAG_ENTITY_MAP: Record<EtagEntityType, EtagEntityConfig> = {
  sales_order: {
    table: salesOrders,
    pkField: 'salesOrderId',
    pkCol: salesOrders.salesOrderId,
    modifiedCol: salesOrders.modifiedOn,
  },
  purchase_order: {
    table: purchaseOrders,
    pkField: 'purchaseOrderId',
    pkCol: purchaseOrders.purchaseOrderId,
    modifiedCol: purchaseOrders.modifiedOn,
  },
  sales_invoice: {
    table: salesInvoices,
    pkField: 'invoiceId',
    pkCol: salesInvoices.invoiceId,
    modifiedCol: salesInvoices.modifiedOn,
  },
  purchase_invoice: {
    table: purchaseInvoices,
    pkField: 'invoiceId',
    pkCol: purchaseInvoices.invoiceId,
    modifiedCol: purchaseInvoices.modifiedOn,
  },
  customer: {
    table: customers,
    pkField: 'customerId',
    pkCol: customers.customerId,
    modifiedCol: customers.modifiedOn,
    sourceIdCol: customers.sourceId,
  },
  supplier: {
    table: suppliers,
    pkField: 'vendorId',
    pkCol: suppliers.vendorId,
    modifiedCol: suppliers.modifiedOn,
  },
  product: {
    table: products,
    pkField: 'productId',
    pkCol: products.productId,
    modifiedCol: products.modifiedOn,
  },
  work_order: {
    table: workOrders,
    pkField: 'workOrderId',
    pkCol: workOrders.workOrderId,
    modifiedCol: workOrders.modifiedOn,
  },
  project: {
    table: projects,
    pkField: 'projectId',
    pkCol: projects.projectId,
    modifiedCol: projects.modifiedOn,
  },
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function computeWeakEtag(
  modifiedOn: Date | string | null | undefined,
  id: string,
): string {
  const iso = modifiedOn ? new Date(modifiedOn).toISOString() : '';
  const digest = crypto
    .createHash('sha256')
    .update(`${iso}|${id}`)
    .digest('hex')
    .slice(0, 16);
  return `W/"${digest}"`;
}

export function matchesIfMatchHeader(
  ifMatchHeader: string,
  currentEtag: string,
): boolean {
  const candidates = ifMatchHeader
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (candidates.includes('*')) {
    return true;
  }

  const normalizedCurrent = currentEtag.replace(/^W\//, '');
  return candidates.some((candidate) => {
    if (candidate === currentEtag) return true;
    return candidate.replace(/^W\//, '') === normalizedCurrent;
  });
}

@Injectable()
export class EtagInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleDB,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const entity = this.reflector.getAllAndOverride<EtagEntityType | undefined>(
      ETAG_ENTITY_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!entity) {
      return next.handle();
    }

    const config = ETAG_ENTITY_MAP[entity];
    if (!config) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<{
      method?: string;
      params?: Record<string, string>;
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const response =
      typeof http.getResponse === 'function'
        ? http.getResponse<{
            headersSent?: boolean;
            setHeader?: (name: string, value: string) => void;
          }>()
        : undefined;

    const method = (request?.method || '').toUpperCase();

    if (method === 'GET') {
      return next.handle().pipe(
        map((data) => {
          if (
            data &&
            typeof data === 'object' &&
            !Array.isArray(data) &&
            !response?.headersSent
          ) {
            const record = data as Record<string, unknown>;
            const idValue =
              (typeof record[config.pkField] === 'string' &&
                (record[config.pkField] as string)) ||
              request.params?.id ||
              '';
            const timestamp = (record.modifiedOn ??
              record.updatedAt ??
              record.createdOn) as Date | string | null | undefined;
            if (idValue) {
              const etag = computeWeakEtag(timestamp, idValue);
              response?.setHeader?.('ETag', etag);
            }
          }
          return data;
        }),
      );
    }

    if (method === 'PATCH') {
      const rawIfMatch = request?.headers?.['if-match'];
      const ifMatch = Array.isArray(rawIfMatch) ? rawIfMatch[0] : rawIfMatch;

      if (!ifMatch || typeof ifMatch !== 'string' || !ifMatch.trim()) {
        return next.handle();
      }

      const id = request.params?.id;
      if (!id || !this.db) {
        return next.handle();
      }

      return from(this.verifyIfMatch(config, id, ifMatch)).pipe(
        mergeMap(() =>
          next.handle().pipe(
            map((data) => {
              if (
                data &&
                typeof data === 'object' &&
                !Array.isArray(data) &&
                !response?.headersSent
              ) {
                const record = data as Record<string, unknown>;
                const idValue =
                  (typeof record[config.pkField] === 'string' &&
                    (record[config.pkField] as string)) ||
                  id;
                const timestamp = (record.modifiedOn ??
                  record.updatedAt ??
                  record.createdOn) as Date | string | null | undefined;
                response?.setHeader?.(
                  'ETag',
                  computeWeakEtag(timestamp, idValue),
                );
              }
              return data;
            }),
          ),
        ),
      );
    }

    return next.handle();
  }

  private async verifyIfMatch(
    config: EtagEntityConfig,
    id: string,
    ifMatch: string,
  ): Promise<void> {
    if (!this.db || ifMatch.trim() === '*') {
      return;
    }

    const isUuid = UUID_REGEX.test(id);
    if (!isUuid && !config.sourceIdCol) {
      return;
    }

    const whereClause =
      !isUuid && config.sourceIdCol
        ? eq(config.sourceIdCol, id)
        : eq(config.pkCol, id);

    const rows = await this.db
      .select({
        id: config.pkCol,
        modifiedOn: config.modifiedCol,
      })
      .from(config.table)
      .where(whereClause)
      .limit(1);

    if (rows.length === 0) {
      // Let the controller/service throw canonical 404 NotFoundException
      return;
    }

    const row = rows[0] as { id: string; modifiedOn: Date | string | null };
    const currentEtag = computeWeakEtag(row.modifiedOn, row.id);
    if (!matchesIfMatchHeader(ifMatch, currentEtag)) {
      throw new PreconditionFailedException({
        code: 'ETAG_MISMATCH',
        errorCode: 'ETAG_MISMATCH',
        message: 'Resource has been modified since it was fetched.',
        hint: 'Re-fetch the latest resource and retry with updated If-Match.',
      });
    }
  }
}

export function UseEtag(entity: EtagEntityType) {
  return applyDecorators(
    SetMetadata(ETAG_ENTITY_KEY, entity),
    UseInterceptors(EtagInterceptor),
  );
}
