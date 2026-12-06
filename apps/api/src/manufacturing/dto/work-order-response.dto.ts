import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { BasePaginationQuery } from '../../common/pagination.dto';

export class WorkOrderListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({
    type: String,
    oneOf: [{ type: 'number' }, { type: 'string', enum: ['mtd', 'all'] }],
    description: 'Lookback window in days, "mtd", or "all" for full history',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'string') {
      const lower = value.toLowerCase();
      if (lower === 'mtd' || lower === 'all') return lower;
    }
    const num = Number(value);
    return Number.isNaN(num) ? value : num;
  })
  days?: number | string;

  @ApiPropertyOptional({ description: 'Filter by state code(s)' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({ description: 'Filter by warehouse location ID' })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional({ description: 'Filter by product ID' })
  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class PickWorkOrderComponentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  binId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  quantity!: string;
}

export class WorkOrderComponentResponseDto {
  @ApiProperty()
  workOrderComponentId!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  productNumber!: string;

  @ApiProperty()
  expectedQuantity!: string;

  @ApiPropertyOptional()
  unitCost?: string | null;

  @ApiPropertyOptional()
  stagedQuantity?: string | null;

  @ApiPropertyOptional()
  wipBinQuantity?: string | null;

  @ApiPropertyOptional()
  currentQuantity?: string | null;
}

export class WorkOrderResponseDto {
  @ApiProperty()
  workOrderId!: string;

  @ApiProperty()
  orderNumber!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  productNumber!: string;

  @ApiProperty()
  targetQuantity!: string;

  @ApiProperty()
  completedQuantity!: string;

  @ApiProperty()
  locationId!: string;

  @ApiProperty()
  locationName!: string;

  @ApiPropertyOptional()
  wipBinId?: string | null;

  @ApiPropertyOptional()
  wipBinName?: string | null;

  @ApiPropertyOptional()
  outputBinId?: string | null;

  @ApiPropertyOptional()
  outputBinName?: string | null;

  @ApiProperty()
  stateCode!: string;

  @ApiPropertyOptional()
  assemblyCostPerUnit?: string | null;

  @ApiPropertyOptional()
  additionalCost?: string | null;

  @ApiPropertyOptional()
  totalCost?: string | null;

  @ApiPropertyOptional()
  createdBy?: string | null;

  @ApiPropertyOptional()
  createdOn?: Date | string | null;

  @ApiPropertyOptional()
  modifiedOn?: Date | string | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  metadata?: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: [WorkOrderComponentResponseDto] })
  components?: WorkOrderComponentResponseDto[];
}

export class WorkOrderAvailableBinDto {
  @ApiProperty()
  binId!: string;

  @ApiProperty()
  binName!: string;

  @ApiProperty()
  onHand!: string;
}

export class WorkOrderPickingLineDto {
  @ApiProperty()
  salesOrderLineId!: string;

  @ApiProperty()
  lineNumber!: number;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  productNumber!: string;

  @ApiProperty()
  productType!: string;

  @ApiProperty()
  productDescription!: string;

  @ApiProperty()
  locationName!: string;

  @ApiProperty()
  quantity!: string;

  @ApiProperty()
  quantityPicked!: string;

  @ApiProperty()
  quantityShipped!: string;

  @ApiProperty()
  remaining!: string;

  @ApiProperty()
  isFullyPicked!: boolean;

  @ApiProperty()
  isPhysical!: boolean;

  @ApiProperty()
  onHand!: string;

  @ApiProperty({ type: [WorkOrderAvailableBinDto] })
  availableBins!: WorkOrderAvailableBinDto[];
}

export class WorkOrderPickDetailDto {
  @ApiProperty()
  pickId!: string;

  @ApiProperty()
  salesOrderId!: string;

  @ApiProperty()
  salesOrderLineId!: string;

  @ApiProperty()
  productId!: string;

  @ApiPropertyOptional()
  binId?: string | null;

  @ApiProperty()
  quantity!: string;

  @ApiProperty()
  stateCode!: string;

  @ApiPropertyOptional()
  binName?: string | null;
}

export class WorkOrderPickingSummaryDto {
  @ApiProperty()
  totalLines!: number;

  @ApiProperty()
  fullyPickedLines!: number;

  @ApiProperty()
  isFullyPicked!: boolean;

  @ApiProperty({ type: [WorkOrderPickingLineDto] })
  lines!: WorkOrderPickingLineDto[];

  @ApiProperty({ type: [WorkOrderPickDetailDto] })
  picks!: WorkOrderPickDetailDto[];
}
