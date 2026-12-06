import { OPPORTUNITY_STATE } from '@herobm/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  BasePaginationQuery,
  parseOptionalBoolean,
} from '../common/pagination.dto';

export class CreateOpportunityDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiPropertyOptional({
    description:
      'Configurable CRM opportunity stage (see appSettings.opportunityStages)',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  type!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  estimatedValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currencyCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  targetCloseDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  probability?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  actualValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional({ type: Object, description: 'Custom metadata object' })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateOpportunityDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    description:
      'Configurable CRM opportunity stage (see appSettings.opportunityStages)',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  type?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  estimatedValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currencyCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  targetCloseDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  probability?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  actualValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ type: Object, description: 'Custom metadata object' })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class CreateOpportunityNoteDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  content!: string;
}

export class OpportunityNoteResponseDto {
  @ApiProperty()
  @IsUUID()
  noteId!: string;

  @ApiProperty()
  @IsString()
  content!: string;

  @ApiProperty()
  @IsString()
  createdOn!: Date;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  createdById?: string;

  @ApiPropertyOptional()
  @IsOptional()
  createdBy?: unknown;
}

export class CreateOpportunityContactDto {
  @ApiProperty()
  @IsUUID()
  contactId!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsString({ each: true })
  roles?: string[];
}

export class UpdateOpportunityContactDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsString({ each: true })
  roles?: string[];
}

export class CreateOpportunityOrganizationDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsString({ each: true })
  roles?: string[];
}

export class UpdateOpportunityOrganizationDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsString({ each: true })
  roles?: string[];
}

export class OpportunityResponseDto {
  @ApiProperty()
  @IsUUID()
  opportunityId!: string;

  @ApiProperty({ enum: Object.values(OPPORTUNITY_STATE) })
  @IsIn(Object.values(OPPORTUNITY_STATE))
  stateCode!: string;

  @ApiProperty()
  @IsString()
  name!: string;

  @ApiProperty({
    description:
      'Configurable CRM opportunity stage (see appSettings.opportunityStages)',
  })
  @IsString()
  status!: string;

  @ApiProperty()
  @IsString()
  type!: string;

  @ApiPropertyOptional()
  estimatedValue?: string | null;

  @ApiPropertyOptional()
  currencyCode?: string | null;

  @ApiPropertyOptional()
  targetCloseDate?: Date | null;

  @ApiPropertyOptional()
  probability?: number | null;

  @ApiPropertyOptional()
  actualValue?: string | null;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiProperty()
  createdOn!: Date;

  @ApiProperty()
  modifiedOn!: Date;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  metadata?: Record<string, unknown> | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  owner?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  notes?: OpportunityNoteResponseDto[];

  @ApiPropertyOptional()
  @IsOptional()
  opportunityOrganizations?: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  opportunityActors?: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  opportunityContacts?: unknown[];

  @ApiPropertyOptional({
    description:
      'Total deal revenue calculated live from linked sales quote line items',
  })
  @IsOptional()
  dealRevenue?: number | null;

  @ApiPropertyOptional({ description: 'Total number of linked sales quotes' })
  @IsOptional()
  quoteCount?: number | null;

  @ApiPropertyOptional({ description: 'Total number of linked projects' })
  @IsOptional()
  projectCount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  events?: unknown[];
}

export { SuccessResponseDto } from '../common/dto/success-response.dto';

export class OpportunityQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({ required: false, type: Boolean })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  includeArchived?: boolean;

  @ApiPropertyOptional({ required: false, type: String })
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional({ required: false, type: String })
  @IsOptional()
  @IsUUID()
  contactId?: string;

  @ApiPropertyOptional({ required: false, type: String })
  @IsOptional()
  @IsString()
  status?: string;
}
