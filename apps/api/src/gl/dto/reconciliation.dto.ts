import { RECONCILIATION_STATE } from '@herobm/shared';
import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateReconciliationDto {
  @IsString()
  @IsNotEmpty()
  glAccountId: string;

  @IsDateString()
  @IsNotEmpty()
  statementDate: string;

  @IsNumber()
  @IsNotEmpty()
  statementBalance: number;

  @IsString()
  @IsOptional()
  createdBy?: string;
}

export class ToggleLineDto {
  @IsBoolean()
  isCleared: boolean;

  @IsNumber()
  @IsOptional()
  amount?: number;
}

export class CreateAdjustmentDto {
  @IsDateString()
  @IsNotEmpty()
  date: string;

  @IsNumber()
  @IsNotEmpty()
  amount: number;

  @IsEnum(['debit', 'credit'])
  @IsNotEmpty()
  type: 'debit' | 'credit';

  @IsString()
  @IsNotEmpty()
  offsetAccountId: string; // The GL Account ID for the offset (e.g. Bank Fees)

  @IsString()
  @IsNotEmpty()
  memo: string;
}

export class ReconciliationListResponseDto {
  data!: Record<string, unknown>[];
}

export class CreateReconciliationResponseDto {
  reconciliationId!: string;
}

export class ReconciliationDetailResponseDto {
  reconciliationId!: string;
  glAccountId!: string;
  accountName!: string;
  statementDate!: string;
  statementBalance!: number;
  @ApiProperty({ enum: Object.values(RECONCILIATION_STATE) })
  status!: string;
  openingBalance!: number;
  clearedBalance!: number;
  variance!: number;
}

export class UnreconciledLinesResponseDto {
  data!: Record<string, unknown>[];
}

export { SuccessResponseDto } from '../../common/dto/success-response.dto';

export class CreateAdjustmentResponseDto {
  success!: boolean;
  journalEntryId!: string;
  journalLineId?: string;
}
