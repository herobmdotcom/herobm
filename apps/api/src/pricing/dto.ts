import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNumberString,
  IsOptional,
  IsUUID,
  ValidateIf,
} from 'class-validator';
import { IsPercentage } from '../common/validators/is-percentage.decorator';

export class CreateDiscountMatrixDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  customerGroupId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  customerId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  productGroupId?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'decimal',
    nullable: true,
    description: 'Default auto-populated discount percentage (0-100)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumberString()
  @IsPercentage()
  discountPercentage?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'decimal',
    nullable: true,
    description: 'Maximum permitted discount percentage (0-100)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumberString()
  @IsPercentage()
  maxDiscountPercentage?: string | null;
}

export class UpdateDiscountMatrixDto {
  @ApiPropertyOptional({
    type: String,
    format: 'decimal',
    nullable: true,
    description: 'Default auto-populated discount percentage (0-100)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumberString()
  @IsPercentage()
  discountPercentage?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'decimal',
    nullable: true,
    description: 'Maximum permitted discount percentage (0-100)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumberString()
  @IsPercentage()
  maxDiscountPercentage?: string | null;
}

export class DiscountMatrixResponseDto {
  @ApiProperty({ format: 'uuid' })
  discountMatrixId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  customerGroupId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  customerId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  productGroupId!: string | null;

  @ApiProperty({ type: String, format: 'decimal', nullable: true })
  @IsOptional()
  @IsPercentage()
  discountPercentage!: string | null;

  @ApiProperty({ type: String, format: 'decimal', nullable: true })
  @IsOptional()
  @IsPercentage()
  maxDiscountPercentage!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  createdOn!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  modifiedOn!: Date | null;
}

export class ResolveDiscountRuleDto {
  @ApiProperty({
    type: String,
    enum: ['customer', 'customer_group', 'global'],
  })
  ownerType!: 'customer' | 'customer_group' | 'global';

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  productGroupId!: string | null;

  @ApiProperty({ type: String, format: 'decimal', nullable: true })
  @IsOptional()
  @IsPercentage()
  discountPercentage!: string | null;

  @ApiProperty({ type: String, format: 'decimal', nullable: true })
  @IsOptional()
  @IsPercentage()
  maxDiscountPercentage!: string | null;
}

export class DeleteDiscountMatrixResponseDto {
  @ApiProperty()
  deleted!: boolean;
}
