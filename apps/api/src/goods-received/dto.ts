import { PUTAWAY_STATUS } from '@herobm/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { BasePaginationQuery } from '../common/pagination.dto';

export class GoodsReceivedListQueryDto extends BasePaginationQuery {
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
}

export class GoodsReceivedLinesQueryDto extends GoodsReceivedListQueryDto {
  @ApiPropertyOptional({ description: 'Filter by purchase order ID' })
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

  @ApiPropertyOptional({
    enum: Object.values(PUTAWAY_STATUS),
    description: 'Filter by putaway status',
  })
  @IsOptional()
  @IsIn(Object.values(PUTAWAY_STATUS))
  putawayStatus?: string;

  @ApiPropertyOptional({ description: 'Filter by warehouse location ID' })
  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export class CreateGoodsReceivedLineDto {
  @IsString()
  @IsNotEmpty()
  productId!: string;

  @IsNumberString()
  quantityReceived!: string;

  @IsOptional()
  @IsUUID()
  purchaseOrderLineId?: string;
}

export class CreateGoodsReceivedDto {
  @IsOptional()
  @IsUUID()
  goodsReceivedId?: string;

  @IsString()
  @IsNotEmpty()
  vendorId!: string;

  @IsString()
  @IsNotEmpty()
  locationId!: string;

  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

  @IsOptional()
  @IsString()
  packingSlipNumber?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateGoodsReceivedLineDto)
  lines!: CreateGoodsReceivedLineDto[];
}

export class UpdateGoodsReceivedDto {
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @IsOptional()
  @IsUUID()
  locationId?: string;

  @IsOptional()
  @IsString()
  packingSlipNumber?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ResolveAllocationDto {
  @IsString()
  @IsNotEmpty()
  purchaseOrderLineId!: string;

  @IsOptional()
  @IsNumberString()
  allocatedQuantity?: string;
}

export class GoodsReceivedResponseDto {
  goodsReceivedId!: string;
  receiptNumber!: string;
  vendorId!: string;
  locationId!: string;
  packingSlipNumber?: string;
  notes?: string;
  stateCode!: string;
  createdBy?: string;
  createdOn?: Date;
  modifiedOn?: Date;

  vendorName?: string;
  vendorNumber?: string;
  locationName?: string;
  totalLines?: number;
  matchedLines?: number;
  events?: Record<string, unknown>[];
}

export class GoodsReceivedLineResponseDto {
  goodsReceivedLineId!: string;
  goodsReceivedId!: string;
  productId!: string;
  purchaseOrderLineId?: string;
  purchaseOrderId?: string;
  quantityReceived!: string;
  matchStatus!: string;
  putawayStatus!: string;
  createdOn?: Date;
  modifiedOn?: Date;

  receiptNumber?: string;
  packingSlipNumber?: string;
  vendorId?: string;
  vendorName?: string;
  vendorNumber?: string;
  locationId?: string;
  locationName?: string;
  productNumber?: string;
  productName?: string;
  orderNumber?: string;
  stateCode?: string;
}

export { SuccessResponseDto } from '../common/dto/success-response.dto';

export class ResolveAllocationResponseDto {
  success!: boolean;
  splitLine?: Record<string, unknown>;
}
