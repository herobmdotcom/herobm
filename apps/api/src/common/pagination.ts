import { applyDecorators, BadRequestException, Type } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiOkResponse,
  ApiProperty,
  getSchemaPath,
} from '@nestjs/swagger';
import { BasePaginationQuery, OffsetPaginationQuery } from './pagination.dto';

export * from './pagination.dto';

/**
 * Canonical cursor-paginated response.
 *
 * All cursor-paginated list endpoints must return: { data, limit, total?, nextCursor?, prevCursor? }.
 */
export class PaginatedResponse<T> {
  data: T[];
  @ApiProperty()
  limit: number;
  @ApiProperty({ required: false })
  total?: number; // Optional, total rows can be slow
  @ApiProperty({ required: false })
  nextCursor?: string;
  @ApiProperty({ required: false })
  prevCursor?: string;
}

/**
 * Offset-paginated response shape used by explicit SQL OFFSET endpoints.
 */
export class OffsetPaginatedResponse<T> {
  data: T[];
  @ApiProperty()
  limit: number;
  @ApiProperty()
  page: number;
  @ApiProperty({ required: false })
  total?: number;
}

export function ApiPaginatedResponse<TModel extends Type<unknown>>(
  model: TModel,
) {
  return applyDecorators(
    ApiExtraModels(PaginatedResponse, model),
    ApiOkResponse({
      schema: {
        allOf: [
          { $ref: getSchemaPath(PaginatedResponse) },
          {
            properties: {
              data: {
                type: 'array',
                items: { $ref: getSchemaPath(model) },
              },
            },
            required: ['data'],
          },
        ],
      },
    }),
  );
}

export type CursorPaginationDomainParams = {
  includeArchived?: boolean;
  customerId?: string;
  supplierId?: string;
  vendorId?: string;
  days?: number | string;
  purchaseOrderId?: string;
  productId?: string;
  productType?: string;
  opportunityId?: string;
  projectId?: string;
  state?: string;
  stateCode?: string;
  status?: string;
};

export function invalidCursorException(detail?: string): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_CURSOR',
    message: detail
      ? `Invalid pagination cursor: ${detail}`
      : 'Invalid pagination cursor.',
    hint: 'Pass the exact cursor token returned by `nextCursor` or `prevCursor`.',
  });
}

const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|([+-]\d{2}):(\d{2}))$/;
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidIsoTimestamp(
  value: unknown,
  field = 'timestamp',
): string {
  if (typeof value !== 'string') {
    throw invalidCursorException(`invalid ${field}`);
  }
  const match = ISO_TIMESTAMP_REGEX.exec(value);
  if (!match) {
    throw invalidCursorException(`invalid ${field}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (match[7] !== undefined && match[8] !== undefined) {
    const offsetHours = Number(match[7].slice(1));
    const offsetMinutes = Number(match[8]);
    // PostgreSQL timestamptz allows [-15:59, +15:59] (MAX_TZDISP_HOUR = 15)
    if (
      !Number.isInteger(offsetHours) ||
      !Number.isInteger(offsetMinutes) ||
      offsetHours < 0 ||
      offsetHours > 15 ||
      offsetMinutes < 0 ||
      offsetMinutes >= 60
    ) {
      throw invalidCursorException(`invalid ${field} timezone offset`);
    }
  }
  const wallCheck = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second),
  );
  if (
    Number.isNaN(Date.parse(value)) ||
    wallCheck.getUTCFullYear() !== year ||
    wallCheck.getUTCMonth() !== month - 1 ||
    wallCheck.getUTCDate() !== day ||
    wallCheck.getUTCHours() !== hour ||
    wallCheck.getUTCMinutes() !== minute ||
    wallCheck.getUTCSeconds() !== second
  ) {
    throw invalidCursorException(`invalid ${field} calendar date`);
  }
  return value;
}

export function assertNullableIsoTimestamp(
  value: unknown,
  field = 'timestamp',
): string | null {
  if (value === null) {
    return null;
  }
  return assertValidIsoTimestamp(value, field);
}

export function assertValidDateOnly(value: unknown, field = 'date'): string {
  if (typeof value !== 'string') {
    throw invalidCursorException(`invalid ${field}`);
  }
  const match = DATE_ONLY_REGEX.exec(value);
  if (!match) {
    throw invalidCursorException(`invalid ${field}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const wallCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    wallCheck.getUTCFullYear() !== year ||
    wallCheck.getUTCMonth() !== month - 1 ||
    wallCheck.getUTCDate() !== day
  ) {
    throw invalidCursorException(`invalid ${field} calendar date`);
  }
  return value;
}

export function assertValidUuid(value: unknown, field = 'id'): string {
  if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
    throw invalidCursorException(`invalid ${field}`);
  }
  return value;
}

export function assertValidCursorString(
  value: unknown,
  field = 'value',
): string {
  if (typeof value !== 'string') {
    throw invalidCursorException(`invalid ${field}`);
  }
  return value;
}

export function assertValidCursorNumber(
  value: unknown,
  field = 'score',
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalidCursorException(`invalid ${field}`);
  }
  return value;
}

export function validateCursor<T extends Record<string, unknown>>(
  cursor: unknown,
  validators: { [K in keyof T]: (value: unknown, field: string) => T[K] },
): T | null {
  if (cursor === null || cursor === undefined) {
    return null;
  }
  if (typeof cursor !== 'object' || Array.isArray(cursor)) {
    throw invalidCursorException();
  }
  const record = cursor as Record<string, unknown>;
  const validated = {} as T;
  for (const key of Object.keys(validators) as Array<keyof T>) {
    validated[key] = validators[key](record[key as string], String(key));
  }
  return validated;
}

/**
 * Parse and validate cursor-based pagination parameters.
 * Rejects any explicit page !== 1 with 400 OFFSET_PAGINATION_UNSUPPORTED.
 * Rejects malformed non-empty cursor tokens with 400 INVALID_CURSOR.
 */
export function parseCursorPagination(
  query?: BasePaginationQuery & CursorPaginationDomainParams,
) {
  if (query?.page !== undefined) {
    const rawPage = Number(query.page);
    if (
      !Number.isFinite(rawPage) ||
      !Number.isInteger(rawPage) ||
      rawPage !== 1
    ) {
      throw new BadRequestException({
        code: 'OFFSET_PAGINATION_UNSUPPORTED',
        message:
          'Page-number pagination is not supported on cursor-paginated endpoints.',
        hint: 'Remove `page` and paginate using `cursor` from `nextCursor`/`prevCursor`.',
      });
    }
  }

  let decodedCursor: unknown = null;
  if (query?.cursor !== undefined && query.cursor !== '') {
    decodedCursor = decodeCursor(query.cursor);
    if (!decodedCursor) {
      throw invalidCursorException();
    }
  }

  const rawLimit = Number(query?.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), 2000)
      : 50;
  const searchTerm = query?.q ? `%${query.q}%` : null;
  const includeArchived =
    typeof query?.includeArchived === 'string'
      ? query.includeArchived === 'true'
      : (query?.includeArchived ?? false);
  const customerId = query?.customerId;
  const supplierId = query?.supplierId || query?.vendorId;
  const vendorId = supplierId;
  const days = query?.days;
  const purchaseOrderId = query?.purchaseOrderId;
  const productId = query?.productId;
  const productType = query?.productType?.trim();
  const opportunityId = query?.opportunityId;
  const projectId = query?.projectId;
  const rawState = query?.state ?? query?.stateCode ?? query?.status;
  const states = rawState
    ? rawState.split(',').map((s) => s.trim().toLowerCase())
    : null;
  const sort = query?.sort;
  const sortDirection = query?.sortDirection ?? 'asc';

  return {
    limit,
    cursor: decodedCursor,
    direction: query?.direction ?? 'next',
    searchTerm,
    includeArchived,
    customerId,
    supplierId,
    vendorId,
    days,
    purchaseOrderId,
    productId,
    productType,
    opportunityId,
    projectId,
    states,
    sort,
    sortDirection,
  };
}

/**
 * Parse offset-based pagination parameters for true SQL OFFSET endpoints.
 */
export function parseOffsetPagination(query?: OffsetPaginationQuery) {
  const rawPage = Number(query?.page);
  const page =
    Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawLimit = Number(query?.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), 2000)
      : 50;
  const offset = (page - 1) * limit;
  const searchTerm = query?.q ? `%${query.q}%` : null;
  const sort = query?.sort;
  const sortDirection = query?.sortDirection ?? 'asc';

  return {
    page,
    offset,
    limit,
    searchTerm,
    sort,
    sortDirection,
  };
}

export function encodeCursor(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload)).toString('base64');
}

export function decodeCursor<T = unknown>(cursor: string): T | null {
  try {
    if (
      typeof cursor !== 'string' ||
      cursor.length === 0 ||
      cursor.length % 4 === 1 ||
      !/^[A-Za-z0-9+/_-]+={0,2}$/.test(cursor)
    ) {
      return null;
    }
    const normalized = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(
      Buffer.from(normalized, 'base64').toString('utf8'),
    );
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * Build an OffsetPaginatedResponse from a pre-paginated result set and total count.
 */
export function paginatedResult<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): OffsetPaginatedResponse<T> {
  return { data, page, limit, total };
}

/**
 * Build an OffsetPaginatedResponse by slicing a full in-memory array.
 * Use only for bounded/small datasets (e.g. ABM migration-period merge).
 */
export function paginate<T>(
  items: T[],
  page: number,
  limit: number,
): OffsetPaginatedResponse<T> {
  const offset = (page - 1) * limit;
  return {
    data: items.slice(offset, offset + limit),
    page,
    limit,
    total: items.length,
  };
}

/**
 * Apply Keyset / Cursor pagination to a Drizzle QueryBuilder.
 */
export async function withCursorPagination<
  TQuery extends { limit: (l: number) => unknown },
  TCursor,
  T = TQuery extends PromiseLike<(infer U)[]> ? U : unknown,
>({
  qb,
  limit,
  cursorObj,
  direction,
  applyWhere,
  applyOrderBy,
  encodeRow,
}: {
  qb: TQuery;
  limit: number;
  cursorObj: TCursor;
  direction: 'next' | 'prev';
  applyWhere: (
    q: TQuery,
    cursor: NonNullable<TCursor>,
    dir: 'next' | 'prev',
  ) => TQuery;
  applyOrderBy: (q: TQuery, dir: 'next' | 'prev') => TQuery;
  encodeRow: (row: T) => Record<string, unknown>;
}): Promise<{ data: T[]; nextCursor?: string; prevCursor?: string }> {
  let query = qb;

  if (cursorObj) {
    query = applyWhere(query, cursorObj, direction);
  }

  query = applyOrderBy(query, direction);
  const finalQuery = query.limit(limit + 1);
  const rawRows = (await finalQuery) as T[];
  const hasMore = rawRows.length > limit;
  const rows = hasMore ? rawRows.slice(0, limit) : rawRows;

  if (direction === 'prev') {
    rows.reverse();
  }

  let nextCursor: string | undefined;
  let prevCursor: string | undefined;

  if (direction === 'next') {
    nextCursor =
      hasMore && rows.length > 0
        ? encodeCursor(encodeRow(rows[rows.length - 1]))
        : undefined;
    prevCursor =
      cursorObj && rows.length > 0
        ? encodeCursor(encodeRow(rows[0]))
        : undefined;
  } else {
    prevCursor =
      hasMore && rows.length > 0 ? encodeCursor(encodeRow(rows[0])) : undefined;
    nextCursor =
      rows.length > 0
        ? encodeCursor(encodeRow(rows[rows.length - 1]))
        : undefined;
  }

  return { data: rows, nextCursor, prevCursor };
}
