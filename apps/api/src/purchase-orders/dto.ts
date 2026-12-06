import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BasePaginationQuery,
  parseOptionalBoolean,
} from '../common/pagination.dto';
import { IsPercentage } from '../common/validators/is-percentage.decorator';

export class PurchaseOrderListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({
    description: 'Whether to include archived purchase orders',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  includeArchived?: boolean;

  @ApiPropertyOptional({
    type: String,
    oneOf: [{ type: 'number' }, { type: 'string', enum: ['mtd'] }],
    description: 'Lookback window in days or "mtd" for month-to-date',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'string' && value.toLowerCase() === 'mtd')
      return 'mtd';
    const num = Number(value);
    return Number.isNaN(num) ? value : num;
  })
  days?: number | string;

  @ApiPropertyOptional({ description: 'Filter by state code(s)' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({ description: 'Filter by supplier ID' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({
    deprecated: true,
    description: 'Deprecated alias for supplierId',
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiPropertyOptional({ description: 'Filter by product ID' })
  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class PurchaseReturnListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({ description: 'Filter by state code(s)' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({
    deprecated: true,
    description: 'Deprecated alias for state',
  })
  @IsOptional()
  @IsString()
  stateCode?: string;

  @ApiPropertyOptional({
    deprecated: true,
    description: 'Deprecated alias for q',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    description: 'Filter to shipped returns without a debit note',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  requireDebitNote?: boolean;

  @ApiPropertyOptional({ description: 'Filter by supplier ID' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({
    deprecated: true,
    description: 'Deprecated alias for supplierId',
  })
  @IsOptional()
  @IsUUID()
  vendorId?: string;
}

// ── PO Line DTOs ──

export class CreatePurchaseOrderLineDto {
  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  @IsString()
  productDescription?: string;

  @IsOptional()
  @IsNumberString()
  quantity?: string;

  @IsOptional()
  @IsNumberString()
  pricePerUnit?: string;

  @IsOptional()
  @IsNumberString()
  @IsPercentage()
  discountPercentage?: string;

  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @IsOptional()
  @IsString()
  taxCategoryId?: string;

  @ApiPropertyOptional({
    description:
      'Optional 1-based line number at which to insert the new line. Existing lines at or after this position will shift down.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  insertAtLineNumber?: number;
}

export class ReorderPurchaseOrderLinesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  lineIds!: string[];
}

export class UpdatePurchaseOrderLineDto {
  @IsOptional()
  @IsNumberString()
  quantity?: string;

  @IsOptional()
  @IsNumberString()
  pricePerUnit?: string;

  @IsOptional()
  @IsNumberString()
  @IsPercentage()
  discountPercentage?: string;

  @IsOptional()
  @IsString()
  productDescription?: string;

  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @IsOptional()
  @IsString()
  taxCategoryId?: string;
}

// ── PO Header DTOs ──

export class CreatePurchaseOrderDto {
  @IsUUID()
  @IsOptional()
  purchaseOrderId?: string;

  @IsString()
  @IsNotEmpty()
  orderNumber!: string;

  @IsString()
  @IsNotEmpty()
  deliveryLocationId!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsString()
  @IsNotEmpty()
  vendorId!: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  expectedDate?: string;

  @IsOptional()
  @IsString()
  orderDate?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  lines?: CreatePurchaseOrderLineDto[];

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;
}

export class UpdatePurchaseOrderDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  vendorId?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  referenceNumber?: string;

  @IsOptional()
  @IsString()
  stateCode?: string;

  @IsOptional()
  @IsString()
  deliveryLocationId?: string;

  @IsOptional()
  @IsString()
  expectedDate?: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown> | null;
}

// ── PO Return DTOs ──
export class CreatePurchaseReturnLineDto {
  @IsString()
  @IsNotEmpty()
  purchaseOrderLineId!: string;

  @IsNumberString()
  quantityReturned!: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsNumberString()
  returnFee?: string;

  @IsOptional()
  @IsUUID()
  sourceBinId?: string;
}

export class CreatePurchaseReturnDto {
  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseReturnLineDto)
  lines!: CreatePurchaseReturnLineDto[];
}

export class ShipPurchaseReturnDto {
  @IsOptional()
  @IsString()
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class PurchaseOrderResponseDto {
  purchaseOrderId!: string;
  orderNumber!: string;
  name?: string | null;
  vendorId?: string | null;
  deliveryLocationId!: string;
  referenceNumber?: string | null;
  stateCode!: string;
  currencyCode!: string;
  notes?: string | null;
  customFields?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  createdBy?: string | null;
  createdOn?: Date | null;
  modifiedOn?: Date | null;
  expectedDate?: Date | null;

  vendorName?: string;
  @ApiProperty({
    type: () => PurchaseOrderLineResponseDto,
    isArray: true,
    required: false,
  })
  lines?: PurchaseOrderLineResponseDto[];
}

export class PurchaseOrderLineResponseDto {
  purchaseOrderLineId!: string;
  purchaseOrderId!: string;
  lineNumber!: number;
  productId?: string | null;
  productNumber?: string | null;
  productType?: string | null;
  productDescription?: string | null;
  quantity!: string;
  pricePerUnit!: string;
  discountPercentage?: string | null;
  amount?: string | null;
  taxCategoryId!: string;
  tax?: string | null;
  totalAmount?: string | null;
  unitOfMeasure?: string | null;
  quantityReceived?: string | null;
  minPurchaseQty?: string | null;
  purchaseUnit?: string | null;
  supplierPartNumber?: string | null;
}

export class ChangeStateDto {
  @IsString()
  stateCode: string;
}

export class PurchaseReturnLineResponseDto {
  @ApiProperty()
  returnLineId!: string;
  @ApiProperty()
  returnId!: string;
  @ApiProperty()
  purchaseOrderLineId!: string;
  @ApiProperty()
  quantityReturned!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  reason?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  returnFee?: string | null;
}

export class PurchaseReturnResponseDto {
  @ApiProperty()
  returnId!: string;
  @ApiProperty()
  returnNumber!: string;
  @ApiProperty()
  purchaseOrderId!: string;
  @ApiProperty()
  stateCode!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  notes?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  createdBy?: string | null;
  @ApiPropertyOptional({ type: Date, nullable: true })
  createdOn?: Date | null;
  @ApiPropertyOptional({ type: Date, nullable: true })
  modifiedOn?: Date | null;
  @ApiPropertyOptional({ type: () => [PurchaseReturnLineResponseDto] })
  lines?: PurchaseReturnLineResponseDto[];
  @ApiPropertyOptional({ type: [Object] })
  shipments?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: [Object] })
  shipmentLines?: Record<string, unknown>[];
}

export class GlobalPurchaseReturnDto extends PurchaseReturnResponseDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  orderNumber?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorName?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorCode?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  currencyCode?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  debitNoteId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  debitNoteNumber?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  debitNoteState?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  debitNoteTotalAmount?: string | null;
}

export { EmailDocumentDto } from '../orders/dto';

export class UpdatePurchasingSettingsDto {
  @ApiPropertyOptional({
    description:
      'JSON Schema definition for user-defined metadata on Purchase Orders',
    type: 'object',
    additionalProperties: true,
  })
  @IsOptional()
  @IsObject()
  purchaseOrderMetadataSchema?: Record<string, unknown> | null;

  @ApiPropertyOptional({
    description:
      'JSON Schema definition for user-defined metadata on Debit Notes',
    type: 'object',
    additionalProperties: true,
  })
  @IsOptional()
  @IsObject()
  debitNoteMetadataSchema?: Record<string, unknown> | null;
}

export class PurchasingSettingsResponseDto {
  @ApiProperty({ example: '123e4567-e89b-12d3-a456-426614174000' })
  purchasingSettingsId!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  purchaseOrderMetadataSchema?: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  debitNoteMetadataSchema?: Record<string, unknown> | null;

  @ApiProperty({ example: '2026-03-31T08:00:00Z' })
  modifiedOn!: string;
}
