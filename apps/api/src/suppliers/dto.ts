import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { SUPPLIER_STATE, type SupplierState } from '@herobm/shared';
import {
  BasePaginationQuery,
  OffsetPaginationQuery,
  parseOptionalBoolean,
} from '../common/pagination.dto';

export class SupplierListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({
    description: 'Whether to include archived suppliers',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => parseOptionalBoolean(value))
  @IsBoolean()
  includeArchived?: boolean;
}

export class SupplierAgedBalancesQueryDto extends OffsetPaginationQuery {
  @ApiPropertyOptional({
    enum: ['invoiceDate', 'dueDate'],
    description: 'Date basis for aging buckets',
  })
  @IsOptional()
  @IsIn(['invoiceDate', 'dueDate'])
  agingBasis?: 'invoiceDate' | 'dueDate';

  @ApiPropertyOptional({
    description: 'Quick filter preset (e.g. discrepancy, overdue, blocked)',
  })
  @IsOptional()
  @IsString()
  quickFilter?: string;
}

export class SupplierRelationQueryDto extends BasePaginationQuery {}

export class BaseSupplierDto {
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  organizationId?: string;
  @IsString()
  @IsNotEmpty()
  vendorNumber!: string;
  @IsString()
  @IsNotEmpty()
  name!: string;
  @IsOptional()
  @IsString()
  address1Line1?: string;
  @IsOptional()
  @IsString()
  address1Line2?: string;
  @IsOptional()
  @IsString()
  address1City?: string;
  @IsOptional()
  @IsString()
  address1StateOrProvince?: string;
  @IsOptional()
  @IsString()
  address1PostalCode?: string;
  @IsString()
  @IsNotEmpty()
  address1Country!: string;
  @IsOptional()
  @IsString()
  telephone1?: string;
  @IsOptional()
  @IsString()
  fax?: string;
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? null
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsEmail()
  emailAddress1?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  tradingTermsId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null ? null : String(value),
  )
  @IsNumberString()
  earlyPaymentDiscount?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsNumber()
  earlyPaymentDiscountDays?: number;
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null ? null : String(value),
  )
  @IsNumberString()
  creditLimit?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPurchasingBlocked?: boolean;
  @IsOptional()
  @IsIn([
    'compliance_breach',
    'quality_issues',
    'dispute',
    'financial_risk',
    'other',
  ])
  purchasingBlockReason?:
    | 'compliance_breach'
    | 'quality_issues'
    | 'dispute'
    | 'financial_risk'
    | 'other';
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPaymentBlocked?: boolean;
  @IsOptional()
  @IsIn(['invoice_dispute', 'missing_goods', 'contractual_breach', 'other'])
  paymentBlockReason?:
    | 'invoice_dispute'
    | 'missing_goods'
    | 'contractual_breach'
    | 'other';
  @IsOptional()
  @IsString()
  blockNotes?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  supplierGroupId?: string;
  @IsOptional()
  @IsString()
  currencyCode?: string;
  @IsOptional()
  @IsString()
  notes?: string;
  @IsOptional()
  @IsString()
  bankAccountName?: string;
  @IsOptional()
  @IsString()
  bankBsb?: string;
  @IsOptional()
  @IsString()
  bankAccountNumber?: string;
  @IsOptional()
  @IsString()
  businessNumber?: string;
  @IsOptional()
  @IsBoolean()
  isTaxRegistered?: boolean;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  taxPositionId?: string;
  @ApiPropertyOptional({ enum: Object.values(SUPPLIER_STATE) })
  @IsOptional()
  @IsIn(Object.values(SUPPLIER_STATE))
  stateCode?: string;

  @ApiPropertyOptional({ type: Object, description: 'Custom metadata object' })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class CreateSupplierDto extends BaseSupplierDto {}

export class UpdateSupplierDto extends PartialType(BaseSupplierDto) {}

export class BaseSupplierGroupDto {
  @IsString()
  @IsNotEmpty()
  groupCode!: string;
  @IsString()
  @IsNotEmpty()
  name!: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  defaultApAccountId?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  defaultExpenseAccountId?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  tradingTermsId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null ? null : String(value),
  )
  @IsNumberString()
  earlyPaymentDiscount?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsNumber()
  earlyPaymentDiscountDays?: number;
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null ? null : String(value),
  )
  @IsNumberString()
  creditLimit?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPurchasingBlocked?: boolean;
  @IsOptional()
  @IsIn([
    'compliance_breach',
    'quality_issues',
    'dispute',
    'financial_risk',
    'other',
  ])
  purchasingBlockReason?:
    | 'compliance_breach'
    | 'quality_issues'
    | 'dispute'
    | 'financial_risk'
    | 'other';
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPaymentBlocked?: boolean;
  @IsOptional()
  @IsIn(['invoice_dispute', 'missing_goods', 'contractual_breach', 'other'])
  paymentBlockReason?:
    | 'invoice_dispute'
    | 'missing_goods'
    | 'contractual_breach'
    | 'other';
  @IsOptional()
  @IsString()
  blockNotes?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  defaultCostCenterId?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  defaultActivityId?: string;
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  taxPositionId?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', nullable: true },
    description:
      'Map of hookSlug -> reportId (UUID) or null to inherit from system default',
  })
  @IsOptional()
  @IsObject()
  pdfTemplateOverrides?: Record<string, string | null>;
}

export class CreateSupplierGroupDto extends BaseSupplierGroupDto {}

export class UpdateSupplierGroupDto extends PartialType(BaseSupplierGroupDto) {}

export class CreateSupplierExpiryDto {
  @IsIn(['insurance', 'tax_certificate', 'trial_period', 'other'])
  @IsNotEmpty()
  expiryType!: 'insurance' | 'tax_certificate' | 'trial_period' | 'other';

  @IsDateString()
  @IsNotEmpty()
  expiryDate!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSupplierExpiryDto {
  @IsOptional()
  @IsIn(['insurance', 'tax_certificate', 'trial_period', 'other'])
  expiryType?: 'insurance' | 'tax_certificate' | 'trial_period' | 'other';

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class SupplierResponseDto {
  supplierId: string;
  organizationId: string;
  vendorNumber: string;
  name: string;
  address1Line1: string | null;
  address1Line2: string | null;
  address1City: string | null;
  address1StateOrProvince: string | null;
  address1PostalCode: string | null;
  address1Country: string;
  telephone1: string | null;
  fax: string | null;
  emailAddress1: string | null;
  tradingTermsId: string | null;
  @ApiPropertyOptional()
  earlyPaymentDiscount: string | null;
  @ApiPropertyOptional()
  earlyPaymentDiscountDays: number | null;
  creditLimit: string | null;
  isPurchasingBlocked: boolean;
  purchasingBlockReason: string | null;
  isPaymentBlocked: boolean;
  paymentBlockReason: string | null;
  blockNotes: string | null;
  supplierGroupId: string | null;
  currencyCode: string | null;
  notes: string | null;
  bankAccountName: string | null;
  bankBsb: string | null;
  bankAccountNumber: string | null;
  businessNumber: string | null;
  isTaxRegistered: boolean;
  taxPositionId: string | null;
  @ApiPropertyOptional({ enum: Object.values(SUPPLIER_STATE), nullable: true })
  stateCode: string | null;
  metadata?: Record<string, unknown> | null;
  tenantId: string;
  createdAt: Date;
  updatedAt: Date;
}

export class SupplierGroupResponseDto {
  supplierGroupId: string;
  groupCode: string;
  name: string;
  defaultApAccountId: string | null;
  defaultExpenseAccountId: string | null;
  tradingTermsId: string | null;
  @ApiPropertyOptional()
  earlyPaymentDiscount: string | null;
  @ApiPropertyOptional()
  earlyPaymentDiscountDays: number | null;
  creditLimit: string | null;
  isPurchasingBlocked: boolean;
  purchasingBlockReason: string | null;
  isPaymentBlocked: boolean;
  paymentBlockReason: string | null;
  blockNotes: string | null;
  defaultCostCenterId: string | null;
  defaultActivityId: string | null;
  taxPositionId: string | null;
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string', nullable: true },
  })
  pdfTemplateOverrides?: Record<string, string | null>;
  tenantId: string;
  createdAt: Date;
  updatedAt: Date;
}

export class SupplierAgedBalanceResponseDto {
  @ApiProperty()
  supplierId: string;

  @ApiProperty()
  supplierName: string;

  @ApiProperty()
  supplierNumber: string;

  @ApiProperty()
  currencyCode: string;

  @ApiProperty()
  isPaymentBlocked: boolean;

  @ApiPropertyOptional()
  creditLimit: string | null;

  @ApiProperty()
  glBalance: number;

  @ApiProperty()
  totalOutstanding: number;

  @ApiProperty()
  discrepancyAmount: number;

  @ApiProperty()
  current: number;

  @ApiProperty()
  days1To30: number;

  @ApiProperty()
  days31To60: number;

  @ApiProperty()
  days61To90: number;

  @ApiProperty()
  days90Plus: number;
}

export class BulkUpdateSuppliersDto {
  @ApiProperty({
    description: 'Array of supplier IDs to update',
    type: [String],
    example: ['a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  ids!: string[];

  @ApiPropertyOptional({
    description: 'New supplier group ID, or null to clear',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  supplierGroupId?: string | null;

  @ApiPropertyOptional({
    description: 'Trading terms ID, or null to inherit from supplier group',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  tradingTermsId?: string | null;

  @ApiPropertyOptional({
    description: 'Tax position ID, or null to clear',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsUUID()
  taxPositionId?: string | null;

  @ApiPropertyOptional({
    description: 'Currency code',
    type: String,
  })
  @IsOptional()
  @IsString()
  currencyCode?: string;

  @ApiPropertyOptional({
    description: 'Whether purchasing is blocked for this supplier',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPurchasingBlocked?: boolean;

  @ApiPropertyOptional({
    description: 'Whether payment is blocked for this supplier',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsBoolean()
  isPaymentBlocked?: boolean;

  @ApiPropertyOptional({
    description: 'Target supplier lifecycle state',
    enum: SUPPLIER_STATE,
  })
  @IsOptional()
  @IsString()
  stateCode?: SupplierState;
}
