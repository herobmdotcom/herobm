import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { BasePaginationQuery } from '../common/pagination.dto';

export class PurchaseDebitNoteListQueryDto extends BasePaginationQuery {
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

  @ApiPropertyOptional({
    description: 'Filter by balance status (e.g. unpaid)',
  })
  @IsOptional()
  @IsString()
  balanceStatus?: string;
}

export class CreateDebitNoteShipmentAllocationDto {
  @IsString()
  @IsNotEmpty()
  shipmentLineId!: string;

  @IsNumberString()
  @IsNotEmpty()
  quantityCredited!: string;
}

export class CreateDebitNoteLineDto {
  @IsString()
  @IsOptional()
  purchaseOrderLineId?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  accountId?: string;

  @IsString()
  @IsOptional()
  taxCategoryId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateDebitNoteShipmentAllocationDto)
  shipmentAllocations?: CreateDebitNoteShipmentAllocationDto[];

  @IsNumberString()
  @IsOptional()
  quantityInvoiced?: string;

  @IsNumberString()
  @IsOptional()
  pricePerUnit?: string;

  @IsNumberString()
  @IsNotEmpty()
  amount: string;

  @IsNumberString()
  @IsOptional()
  taxAmount?: string;
}

export class CreateDebitNoteDto {
  @IsString()
  @IsOptional()
  returnId?: string;

  @IsString()
  @IsOptional()
  vendorId?: string;

  @IsString()
  @IsOptional()
  supplierReferenceNumber?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateDebitNoteLineDto)
  lines: CreateDebitNoteLineDto[];

  @IsNumberString()
  @IsOptional()
  taxAmount?: string;

  @IsNumberString()
  @IsOptional()
  feeAmount?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class DebitNoteShipmentAllocationResponseDto {
  @ApiProperty()
  shipmentLineId!: string;
  @ApiProperty()
  quantityCredited!: string;
}

export class PurchaseDebitNoteLineResponseDto {
  @ApiProperty()
  debitNoteLineId!: string;
  @ApiProperty()
  debitNoteId!: string;
  @ApiProperty()
  purchaseOrderLineId!: string;
  @ApiProperty()
  quantityInvoiced!: string;
  @ApiProperty()
  pricePerUnit!: string;
  @ApiProperty()
  amount!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  taxAmount?: string | null;
  @ApiPropertyOptional({ type: () => [DebitNoteShipmentAllocationResponseDto] })
  shipmentAllocations?: DebitNoteShipmentAllocationResponseDto[];
}

export class PurchaseDebitNoteResponseDto {
  @ApiProperty()
  debitNoteId!: string;
  @ApiProperty()
  debitNoteNumber!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  supplierReferenceNumber?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  returnId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  purchaseOrderId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorId?: string | null;
  @ApiProperty()
  stateCode!: string;
  @ApiProperty()
  totalAmount!: string;
  @ApiProperty()
  taxAmount!: string;
  @ApiProperty()
  feeAmount!: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  outstandingAmount?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  currencyCode?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  notes?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  orderNumber?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorCode?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  vendorName?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  createdBy?: string | null;
  @ApiPropertyOptional({ type: Date, nullable: true })
  createdOn?: Date | null;
  @ApiPropertyOptional({ type: Date, nullable: true })
  modifiedOn?: Date | null;
  @ApiPropertyOptional({ type: Object, nullable: true })
  metadata?: Record<string, unknown> | null;
  @ApiPropertyOptional({ type: () => [PurchaseDebitNoteLineResponseDto] })
  lines?: PurchaseDebitNoteLineResponseDto[];
}

export { EmailDocumentDto } from '../orders/dto';
