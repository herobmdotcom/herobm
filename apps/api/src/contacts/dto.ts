import { ContactEntityType } from '@herobm/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';
import {
  BasePaginationQuery,
  parseOptionalBoolean,
} from '../common/pagination.dto';

export class ContactListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({
    description: 'Whether to include archived contacts',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  includeArchived?: boolean;
}

export class CreateContactDto {
  @IsOptional()
  @IsEnum(ContactEntityType)
  entityType?: ContactEntityType | `${ContactEntityType}`;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsEmail()
  email?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @Matches(/^\+?[0-9\s\-()]+$/, {
    message: 'Phone number contains invalid characters',
  })
  phone?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @Matches(/^\+?[0-9\s\-()]+$/, {
    message: 'Mobile number contains invalid characters',
  })
  mobile?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  /** @deprecated use primaryFor or projectRole instead */
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  primaryFor?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  opportunityRoles?: string[];

  /** @deprecated use opportunityRoles */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  projectRoles?: string[];

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateContactDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsEmail()
  email?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @Matches(/^\+?[0-9\s\-()]+$/, {
    message: 'Phone number contains invalid characters',
  })
  phone?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @Matches(/^\+?[0-9\s\-()]+$/, {
    message: 'Mobile number contains invalid characters',
  })
  mobile?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  /** @deprecated use primaryFor or opportunityRole instead */
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  primaryFor?: string[];

  @IsOptional()
  @IsString()
  opportunityRole?: string;

  /** @deprecated use opportunityRole */
  @IsOptional()
  @IsString()
  projectRole?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export enum OrganizationRole {
  PURCHASING = 'purchasing',
  BILLING = 'billing',
  SALES = 'sales',
  TECHNICAL = 'technical',
}
export const ActorRole = OrganizationRole;
export type ActorRole = OrganizationRole;

export class ContactResponseDto {
  contactId!: string;
  stateCode!: string;
  firstName!: string;
  lastName!: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  jobTitle?: string | null;
  metadata?: Record<string, unknown> | null;
  primaryFor?: string[];
  organizationContactLinks?: unknown[];
  actorContactLinks?: unknown[];
  events?: unknown[];
  createdOn!: Date | null;
  modifiedOn!: Date | null;
}

export { SuccessResponseDto } from '../common/dto/success-response.dto';
