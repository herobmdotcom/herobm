import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

export class ApiKeyScopeDto {
  @ApiProperty({
    description: 'Casbin resource name (e.g. sales-orders, products, or *)',
  })
  @IsString()
  @IsNotEmpty()
  resource!: string;

  @ApiProperty({
    description: 'Casbin action name (read, write, or *)',
  })
  @IsString()
  @IsNotEmpty()
  action!: string;
}

export class CreateApiKeyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({
    description:
      'The Casbin role granted to this API key (e.g. agent, webhook)',
  })
  @IsString()
  @IsNotEmpty()
  role!: string;

  @ApiPropertyOptional({
    type: [ApiKeyScopeDto],
    nullable: true,
    description:
      'Optional least-privilege scope list intersected with the assigned Casbin role. Omit or pass null for full role permissions.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApiKeyScopeDto)
  scopes?: ApiKeyScopeDto[] | null;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Optional ISO-8601 expiration timestamp for the API key.',
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class UpdateApiKeyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    type: [ApiKeyScopeDto],
    nullable: true,
    description:
      'Optional least-privilege scope list intersected with the assigned Casbin role. Pass null to restore full role permissions.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApiKeyScopeDto)
  scopes?: ApiKeyScopeDto[] | null;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Optional ISO-8601 expiration timestamp (or null for non-expiring).',
  })
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;
}

export class ApiKeyResponseDto {
  @ApiProperty({ format: 'uuid' })
  apiKeyId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  prefix!: string;

  @ApiProperty()
  role!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiPropertyOptional({ type: [ApiKeyScopeDto], nullable: true })
  scopes!: ApiKeyScopeDto[] | null;

  @ApiPropertyOptional({ type: Date, format: 'date-time', nullable: true })
  expiresAt!: Date | null;

  @ApiPropertyOptional({ type: Date, format: 'date-time', nullable: true })
  lastUsedAt!: Date | null;

  @ApiProperty({ format: 'date-time' })
  createdOn!: Date;
}

export class ApiKeyFullResponseDto {
  @ApiProperty({ format: 'uuid' })
  apiKeyId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  prefix!: string;

  @ApiProperty()
  role!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiPropertyOptional({ type: [ApiKeyScopeDto], nullable: true })
  scopes!: ApiKeyScopeDto[] | null;

  @ApiPropertyOptional({ type: Date, format: 'date-time', nullable: true })
  expiresAt!: Date | null;

  @ApiPropertyOptional({ type: Date, format: 'date-time', nullable: true })
  lastUsedAt!: Date | null;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdOn!: Date;
}

export class ApiKeyCreatedResponseDto extends ApiKeyFullResponseDto {
  @ApiProperty()
  secretKey!: string;
}
