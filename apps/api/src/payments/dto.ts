import type { PaymentType } from '@herobm/shared';
import { PAYMENT_TYPE } from '@herobm/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export const MODES_OF_PAYMENT = [
  'Cash',
  'EFT',
  'Credit Card',
  'Cheque',
] as const;

export type ModeOfPayment = (typeof MODES_OF_PAYMENT)[number];

export class PaymentLineDto {
  @IsUUID()
  accountId: string;

  @IsNumber()
  amount: number;

  @IsOptional()
  @IsString()
  memo?: string;
}

export class CreatePaymentDto {
  @IsUUID()
  @IsNotEmpty()
  paymentId: string;

  @IsEnum(Object.values(PAYMENT_TYPE))
  paymentType: PaymentType;

  @IsOptional()
  @IsUUID()
  partyId?: string;

  @IsString()
  @IsNotEmpty()
  paymentDate: string;

  @ApiProperty({ enum: MODES_OF_PAYMENT })
  @IsEnum(MODES_OF_PAYMENT, {
    message: `modeOfPayment must be one of: ${MODES_OF_PAYMENT.join(', ')}`,
  })
  modeOfPayment: ModeOfPayment;

  @IsNumber()
  @Min(0.01)
  totalAmount: number;

  @IsOptional()
  @IsUUID()
  glAccountBank?: string;

  @IsString()
  @IsOptional()
  referenceNumber?: string;

  @IsString()
  currencyCode: string;

  @IsOptional()
  submitImmediately?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentLineDto)
  lines?: PaymentLineDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[];
}

export class AllocationDto {
  @IsEnum([
    'sales_invoice',
    'purchase_invoice',
    'sales_credit_note',
    'purchase_debit_note',
  ])
  referenceType:
    | 'sales_invoice'
    | 'purchase_invoice'
    | 'sales_credit_note'
    | 'purchase_debit_note';

  @IsUUID()
  referenceId: string;

  @IsNumber()
  @Min(0.01)
  allocatedAmount: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;
}

export class AllocatePaymentDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations: AllocationDto[];
}

export class CustomerReceiptAllocationDto {
  @ApiProperty({ enum: ['sales_invoice', 'sales_credit_note'] })
  @IsEnum(['sales_invoice', 'sales_credit_note'])
  referenceType: 'sales_invoice' | 'sales_credit_note';

  @IsUUID()
  referenceId: string;

  @IsNumber()
  @Min(0.01)
  allocatedAmount: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;
}

export class CreateCustomerReceiptDto {
  @IsUUID()
  @IsNotEmpty()
  paymentId: string;

  @IsUUID()
  @IsNotEmpty()
  partyId: string;

  @IsString()
  @IsNotEmpty()
  paymentDate: string;

  @ApiProperty({ enum: MODES_OF_PAYMENT })
  @IsEnum(MODES_OF_PAYMENT, {
    message: `modeOfPayment must be one of: ${MODES_OF_PAYMENT.join(', ')}`,
  })
  modeOfPayment: ModeOfPayment;

  @IsNumber()
  @Min(0.01)
  totalAmount: number;

  @IsString()
  @IsOptional()
  referenceNumber?: string;

  @IsString()
  currencyCode: string;

  @IsOptional()
  @IsBoolean()
  submitImmediately?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomerReceiptAllocationDto)
  allocations?: CustomerReceiptAllocationDto[];
}

export class AllocateCustomerReceiptDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomerReceiptAllocationDto)
  allocations: CustomerReceiptAllocationDto[];
}

export class BatchPaymentActionDto {
  @IsArray()
  @IsString({ each: true })
  paymentIds: string[];
}

export class PaymentResponseDto {
  paymentId: string;
  paymentNumber: string;
  paymentType: string;
  partyType: string;
  partyId: string;
  paymentDate: Date | string;
  modeOfPayment: string;
  totalAmount: string | number;
  unallocatedAmount: string | number;
  stateCode: string;
  currencyCode: string;
  glAccountBank: string;
  referenceNumber: string | null;
  createdOn: Date | string;
  createdBy: string;
  partyName: string;
}
export class ExportAbaResponseDto {
  fileContent: string;
}
export { SuccessResponseDto } from '../common/dto/success-response.dto';

export class GeneratePaymentRunDto {
  @IsString()
  @IsNotEmpty()
  targetDate: string;

  @IsUUID()
  @IsNotEmpty()
  glAccountBank: string;

  @IsArray()
  @IsString({ each: true })
  invoiceIds: string[];
}

export class PaymentRunCandidateResponseDto {
  invoiceId: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  dueDate: string | Date;
  invoiceDate: string | Date;
  totalAmount: string | number;
  outstandingAmount: string | number;
  earlyPaymentDiscount: string | null;
  earlyPaymentDiscountDays: number | null;
  cashAmount: number;
  discountAmount: number;
  hasDiscountOpportunity: boolean;
  isDueSoon: boolean;
}

export class GeneratePaymentRunResponseDto {
  generatedPayments: number;
  totalCashAmount: number;
  totalDiscountAmount: number;
}

export { EmailDocumentDto } from '../orders/dto';
