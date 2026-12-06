import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  BasePaginationQuery,
  OffsetPaginationQuery,
} from '../common/pagination.dto';
import { IsPercentage } from '../common/validators/is-percentage.decorator';

export class GlobalNotesQueryDto extends OffsetPaginationQuery {}

export class SalesInvoiceLinesQueryDto extends BasePaginationQuery {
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

  @ApiPropertyOptional({ description: 'Filter by customer ID' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Filter by product ID' })
  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class SalesInvoiceListQueryDto extends BasePaginationQuery {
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

  @ApiPropertyOptional({ description: 'Filter by customer ID' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Filter by project ID' })
  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ description: 'Filter by invoice ID' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiPropertyOptional({
    description: 'Filter by balance status (e.g. unpaid)',
  })
  @IsOptional()
  @IsString()
  balanceStatus?: string;
}

export class PurchaseInvoiceListQueryDto extends BasePaginationQuery {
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

  @ApiPropertyOptional({ description: 'Filter by invoice ID' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiPropertyOptional({
    description: 'Filter by balance status (e.g. unpaid)',
  })
  @IsOptional()
  @IsString()
  balanceStatus?: string;
}

export class InvoiceLineResponseDto {
  @ApiProperty() lineId!: string;
  @ApiProperty() invoiceId!: string;
  @ApiProperty() description!: string;
  @ApiProperty() quantityInvoiced!: string;
  @ApiProperty() pricePerUnit!: string;
  @ApiProperty() amount!: string;
  @ApiPropertyOptional() productId?: string;
  @ApiPropertyOptional() productNumber?: string;
  @ApiPropertyOptional() glAccountId?: string;
  @ApiProperty() matchStatus!: string;
  @ApiPropertyOptional() discountPercentage?: string;
  @ApiPropertyOptional() taxAmount?: string;
  @ApiPropertyOptional() purchaseOrderId?: string;
  @ApiPropertyOptional() purchaseOrderNumber?: string;
  @ApiPropertyOptional() purchaseOrderLineId?: string;
}

export class PurchaseInvoiceResponseDto {
  @ApiProperty() invoiceId!: string;
  @ApiProperty() invoiceNumber!: string;
  @ApiProperty() vendorId!: string;
  @ApiProperty() vendorName!: string;
  @ApiPropertyOptional() supplierInvoiceNumber?: string;
  @ApiProperty() totalAmount!: string;
  @ApiProperty() outstandingAmount!: string;
  @ApiProperty() taxAmount!: string;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() stateCode!: string;
  @ApiPropertyOptional() notes?: string;
  @ApiPropertyOptional() purchaseOrderId?: string;
  @ApiPropertyOptional() earlyPaymentDiscount?: string;
  @ApiPropertyOptional() earlyPaymentDiscountDays?: number;
  @ApiProperty() createdBy!: string;
  @ApiProperty() createdOn!: Date;
  @ApiPropertyOptional() invoiceDate?: Date;
  @ApiPropertyOptional() dueDate?: Date;

  @ApiProperty({ type: () => [InvoiceLineResponseDto] })
  lines!: InvoiceLineResponseDto[];

  @ApiPropertyOptional({ type: () => [Object] })
  allocations?: Record<string, unknown>[];
}

export class PurchaseInvoiceListResponseDto {
  @ApiProperty({ type: () => [PurchaseInvoiceResponseDto] })
  data!: PurchaseInvoiceResponseDto[];
}

export class SalesInvoiceResponseDto {
  @ApiProperty() invoiceId!: string;
  @ApiProperty() invoiceNumber!: string;
  @ApiProperty() customerId!: string;
  @ApiProperty() customerName!: string;
  @ApiPropertyOptional() customerOrderNumber?: string;
  @ApiProperty() totalAmount!: string;
  @ApiProperty() outstandingAmount!: string;
  @ApiProperty() taxAmount!: string;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() stateCode!: string;
  @ApiPropertyOptional() notes?: string;
  @ApiPropertyOptional() salesOrderId?: string;
  @ApiPropertyOptional() orderNumber?: string;
  @ApiPropertyOptional() projectId?: string;
  @ApiPropertyOptional() projectNumber?: string;
  @ApiPropertyOptional() earlyPaymentDiscount?: string;
  @ApiPropertyOptional() earlyPaymentDiscountDays?: number;
  @ApiProperty() createdBy!: string;
  @ApiProperty() createdOn!: Date;
  @ApiPropertyOptional() invoiceDate?: Date;
  @ApiPropertyOptional() dueDate?: Date;

  @ApiProperty({ type: () => [InvoiceLineResponseDto] })
  lines!: InvoiceLineResponseDto[];

  @ApiPropertyOptional({ type: () => [Object] })
  allocations?: Record<string, unknown>[];

  @ApiPropertyOptional({ type: () => [Object] })
  events?: Record<string, unknown>[];

  @ApiPropertyOptional({ type: Object })
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional()
  termsDescription?: string;
}

export class SalesInvoiceListResponseDto {
  @ApiProperty({ type: () => [SalesInvoiceResponseDto] })
  data!: SalesInvoiceResponseDto[];
}

export class CreateSalesInvoiceLineDto {
  @IsUUID()
  salesOrderLineId!: string;

  @IsNumber()
  quantityToInvoice!: number;
}

export class CreateSalesInvoiceDto {
  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSalesInvoiceLineDto)
  lines?: CreateSalesInvoiceLineDto[];
}

export class CreateStandaloneInvoiceLineDto {
  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  glAccountId?: string;

  @IsNumber()
  quantityInvoiced!: number;

  @IsNumber()
  pricePerUnit!: number;

  @IsOptional()
  @IsUUID()
  purchaseOrderLineId?: string;
}

export class CreateStandaloneInvoiceDto {
  @IsUUID()
  vendorId!: string;

  @IsString()
  @IsNotEmpty()
  supplierInvoiceNumber!: string;

  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

  @IsString()
  currencyCode!: string;

  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  @IsNumber()
  totalAmount!: number;

  @IsNumber()
  taxAmount!: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  receiptFilename?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateStandaloneInvoiceLineDto)
  lines?: CreateStandaloneInvoiceLineDto[];
}

export class ChangeInvoiceStateDto {
  @IsString()
  stateCode!: string;

  @IsOptional()
  discrepanciesAcknowledged?: boolean;
}

export class ResolveInvoiceLineDto {
  @IsUUID()
  purchaseOrderLineId!: string;
}

export class AutoMatchPurchaseOrderDto {
  @IsUUID()
  purchaseOrderId!: string;
}

export class UpdateInvoiceLineDto {
  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  glAccountId?: string;

  @IsOptional()
  @IsNumber()
  quantityInvoiced?: number;

  @IsOptional()
  @IsNumber()
  pricePerUnit?: number;
}

export class UpdatePurchaseInvoiceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  supplierInvoiceNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  receiptFilename?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currencyCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  vendorId?: string;
}

export class GlobalNoteDto {
  @ApiProperty() id!: string;
  @ApiProperty() type!: string;
  @ApiProperty() noteId!: string;
  @ApiProperty() noteNumber!: string;
  @ApiProperty() referenceNumber!: string;
  @ApiProperty() orderNumber!: string;
  @ApiProperty() partyNumber!: string;
  @ApiProperty() partyName!: string;
  @ApiProperty() createdOn!: string;
  @ApiProperty() notes!: string;
  @ApiProperty() totalAmount!: number;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() stateCode!: string;
}

export class GlobalNotesListResponseDto {
  @ApiProperty({ type: () => [GlobalNoteDto] })
  data!: GlobalNoteDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

export class SalesInvoiceLineListItemDto {
  @ApiProperty()
  invoiceLineId!: string;

  @ApiProperty()
  invoiceId!: string;

  @ApiPropertyOptional()
  salesOrderId?: string | null;

  @ApiProperty()
  invoiceNumber!: string;

  @ApiPropertyOptional()
  orderNumber?: string | null;

  @ApiPropertyOptional()
  invoiceDate?: Date | null;

  @ApiPropertyOptional()
  createdOn?: Date | null;

  @ApiProperty()
  stateCode!: string;

  @ApiPropertyOptional()
  productId?: string | null;

  @ApiPropertyOptional()
  productNumber?: string | null;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  quantityInvoiced!: string;

  @ApiProperty()
  pricePerUnit!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsPercentage()
  discountPercentage?: string | null;

  @ApiProperty()
  amount!: string;

  @ApiPropertyOptional()
  currencyCode?: string | null;
}
