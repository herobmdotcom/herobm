import { ApiHideProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Strict optional boolean query transformer:
 * - `undefined`, `null`, `''` -> `undefined`
 * - `true` / `'true'` -> `true`
 * - `false` / `'false'` -> `false`
 * - any other value is returned untouched so `@IsBoolean()` rejects it with `400 VALIDATION_ERROR`.
 */
export function parseOptionalBoolean(
  value: unknown,
  options?: { acceptBinary?: boolean },
): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  if (options?.acceptBinary) {
    if (value === 1 || value === '1') {
      return true;
    }
    if (value === 0 || value === '0') {
      return false;
    }
  }
  return value;
}

/**
 * Lean cursor-based pagination query parameters shared across list endpoints.
 */
export class BasePaginationQuery {
  /** Full-text search term */
  @ApiPropertyOptional({
    description: 'Full-text search term',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  /** Maximum results per page (default: 50, max: 2000) */
  @ApiPropertyOptional({
    description: 'Maximum results per page (default: 50, max: 2000)',
    default: 50,
    minimum: 1,
    maximum: 2000,
    type: Number,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(2000)
  limit?: number;

  /** Base64 encoded cursor */
  @ApiPropertyOptional({ description: 'Base64 encoded cursor' })
  @IsOptional()
  @IsString()
  cursor?: string;

  /** Cursor pagination direction */
  @ApiPropertyOptional({
    enum: ['next', 'prev'],
    description: 'Cursor pagination direction',
  })
  @IsOptional()
  @IsIn(['next', 'prev'])
  direction?: 'next' | 'prev';

  /** Field to sort by */
  @ApiPropertyOptional({ description: 'Field to sort by' })
  @IsOptional()
  @IsString()
  sort?: string;

  /** Sort direction (asc/desc) */
  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    description: 'Sort direction',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';

  /**
   * Hidden legacy parameter preserved past ValidationPipe({ whitelist: true })
   * so parseCursorPagination can deterministically reject ?page>1 with 400 OFFSET_PAGINATION_UNSUPPORTED
   * while keeping `page` out of OpenAPI for cursor-paginated endpoints.
   */
  @ApiHideProperty()
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : Number(value),
  )
  page?: number;
}

/**
 * Offset-based pagination query parameters for true SQL OFFSET endpoints.
 */
export class OffsetPaginationQuery {
  /** Full-text search term */
  @ApiPropertyOptional({
    description: 'Full-text search term',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  /** 1-based page number (default: 1) */
  @ApiPropertyOptional({
    description: '1-based page number (default: 1)',
    default: 1,
    minimum: 1,
    type: Number,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : Number(value),
  )
  @IsInt()
  @Min(1)
  page?: number;

  /** Maximum results per page (default: 50, max: 2000) */
  @ApiPropertyOptional({
    description: 'Maximum results per page (default: 50, max: 2000)',
    default: 50,
    minimum: 1,
    maximum: 2000,
    type: Number,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(2000)
  limit?: number;

  /** Field to sort by */
  @ApiPropertyOptional({ description: 'Field to sort by' })
  @IsOptional()
  @IsString()
  sort?: string;

  /** Sort direction (asc/desc) */
  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    description: 'Sort direction',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';
}
