import {
  USER_SELECTABLE_JOURNAL_SOURCE_TYPES,
  type JournalEntrySourceType,
} from '@herobm/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export * from './dto/reconciliation.dto';
export class JournalLineDto {
  /** Account code (e.g. "1100") — resolved to gl_account_id internally */
  @IsOptional()
  @IsString()
  accountCode?: string;

  /** Or pass the account UUID directly */
  @IsOptional()
  @IsString()
  accountId?: string;

  /** Financial dimension: Cost Center */
  @IsOptional()
  @IsString()
  costCenterId?: string;

  /** Financial dimension: Activity */
  @IsOptional()
  @IsString()
  activityId?: string;

  /** Operational dimension: Project ID */
  @IsOptional()
  @IsUUID()
  projectId?: string;

  /** Operational dimension: Project Task ID */
  @IsOptional()
  @IsUUID()
  projectTaskId?: string;

  @IsOptional()
  @IsEnum(['customer', 'supplier'])
  partyType?: 'customer' | 'supplier' | null;

  @IsOptional()
  @IsString()
  partyId?: string | null;

  @IsNumber()
  @Min(0)
  debit!: number;

  @IsNumber()
  @Min(0)
  credit!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  foreignDebit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  foreignCredit?: number;

  @IsOptional()
  @IsString()
  foreignCurrencyCode?: string;

  @IsOptional()
  @IsNumber()
  exchangeRate?: number;

  @IsOptional()
  @IsString()
  memo?: string;
}

export class CreateJournalEntryDto {
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  journalEntryId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalLineDto)
  lines!: JournalLineDto[];

  @IsOptional()
  @IsString()
  memo?: string;

  @IsOptional()
  @IsString()
  entryDate?: string;

  @IsOptional()
  @IsString()
  actor?: string;

  @ApiPropertyOptional({
    enum: USER_SELECTABLE_JOURNAL_SOURCE_TYPES,
    description:
      'Type of journal entry (manual, opening_balance, adjustment, payroll, tax_settlement)',
    default: 'manual',
  })
  @IsOptional()
  @IsIn(USER_SELECTABLE_JOURNAL_SOURCE_TYPES)
  sourceType?: JournalEntrySourceType;
}

export class GlAccountResponseDto {
  glAccountId: string;
  accountCode: string;
  name: string;
  accountType: string;
  reportCategory?: string | null;
  isGroup: boolean;
  isActive: boolean;
  parentAccountId?: string | null;
  isSystem?: boolean;
}
export class JournalEntryResponseDto {
  journalEntryId: string;
  entryNumber: string;
}
export class TrialBalanceResponseDto {
  accountCode: string;
  name: string;
  accountType: string;
  isGroup: boolean;
  openingBalance: number;
  periodDebit: number;
  periodCredit: number;
  closingBalance: number;
  ytdDebit: number;
  ytdCredit: number;
  ytdBalance: number;
}
export class GlEntryResponseDto {
  @ApiPropertyOptional()
  journalEntryId: string;

  @ApiPropertyOptional()
  entryNumber: string;

  @ApiPropertyOptional()
  entryDate: string;

  @ApiPropertyOptional()
  entryMemo?: string | null;

  @ApiPropertyOptional()
  sourceType?: string | null;

  @ApiPropertyOptional()
  sourceId?: string | null;

  @ApiPropertyOptional()
  accountCode: string;

  @ApiPropertyOptional()
  accountName: string;

  @ApiPropertyOptional()
  partyType?: string | null;

  @ApiPropertyOptional()
  partyId?: string | null;

  @ApiPropertyOptional()
  debit: string;

  @ApiPropertyOptional()
  credit: string;

  @ApiPropertyOptional()
  lineMemo?: string | null;

  @ApiPropertyOptional()
  createdBy?: string | null;

  @ApiPropertyOptional()
  createdOn?: Date | string | null;

  @ApiPropertyOptional()
  runningBalance?: number | null;

  @ApiPropertyOptional()
  projectId?: string | null;

  @ApiPropertyOptional()
  projectTaskId?: string | null;
}

export class GlAccountSummaryDto {
  @ApiPropertyOptional()
  accountCode: string;

  @ApiPropertyOptional()
  accountName: string;

  @ApiPropertyOptional()
  accountType: string;

  @ApiPropertyOptional()
  openingBalance: number;

  @ApiPropertyOptional()
  periodDebit: number;

  @ApiPropertyOptional()
  periodCredit: number;

  @ApiPropertyOptional()
  netMovement: number;

  @ApiPropertyOptional()
  closingBalance: number;
}

export class GeneralLedgerResponseDto {
  @ApiPropertyOptional({ type: [GlEntryResponseDto] })
  data: GlEntryResponseDto[];

  @ApiPropertyOptional()
  page: number;

  @ApiPropertyOptional()
  limit: number;

  @ApiPropertyOptional()
  total: number;

  @ApiPropertyOptional({ type: GlAccountSummaryDto })
  accountSummary?: GlAccountSummaryDto | null;
}
export class SettingsResponseDto {
  @ApiPropertyOptional()
  settingsId?: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  accountMetadataSchema?: Record<string, unknown> | null;

  @ApiPropertyOptional()
  fiscalYearStartMonth?: number;

  @ApiPropertyOptional()
  bankMatchDateToleranceDays?: number;

  @ApiPropertyOptional()
  defaultArAccountId?: string | null;

  @ApiPropertyOptional()
  defaultApAccountId?: string | null;

  @ApiPropertyOptional()
  defaultRevenueAccountId?: string | null;

  @ApiPropertyOptional()
  defaultCogsAccountId?: string | null;

  @ApiPropertyOptional()
  defaultSalesTaxAccountId?: string | null;

  @ApiPropertyOptional()
  defaultPurchaseTaxAccountId?: string | null;

  @ApiPropertyOptional()
  defaultExpenseAccountId?: string | null;

  @ApiPropertyOptional()
  defaultInventoryAccountId?: string | null;

  @ApiPropertyOptional()
  defaultGrniAccountId?: string | null;

  @ApiPropertyOptional()
  defaultShrinkageAccountId?: string | null;

  @ApiPropertyOptional()
  defaultPpvAccountId?: string | null;

  @ApiPropertyOptional()
  defaultFeeRevenueAccountId?: string | null;

  @ApiPropertyOptional()
  defaultDiscountsReceivedAccountId?: string | null;

  @ApiPropertyOptional()
  defaultDiscountsGivenAccountId?: string | null;

  @ApiPropertyOptional()
  defaultBankAccountId?: string | null;

  @ApiPropertyOptional()
  defaultOtcCashAccountId?: string | null;

  @ApiPropertyOptional()
  defaultOtcCardAccountId?: string | null;

  @ApiPropertyOptional()
  defaultSuspenseAccountId?: string | null;

  @ApiPropertyOptional()
  defaultRetainedEarningsAccountId?: string | null;

  @ApiPropertyOptional()
  defaultCostCenterId?: string | null;

  @ApiPropertyOptional()
  defaultActivityId?: string | null;

  @ApiPropertyOptional()
  realisedFxGainAccountId?: string | null;

  @ApiPropertyOptional()
  realisedFxLossAccountId?: string | null;

  @ApiPropertyOptional()
  unrealisedFxGainAccountId?: string | null;

  @ApiPropertyOptional()
  unrealisedFxLossAccountId?: string | null;

  @ApiPropertyOptional()
  baseCurrency?: string;

  @ApiPropertyOptional({ type: [String] })
  supportedBatchPaymentFormats?: string[];

  @ApiPropertyOptional()
  revenueRoutingPrecedence?: string;

  @ApiPropertyOptional()
  expenseRoutingPrecedence?: string;
}

export class UpdateGlSettingsDto {
  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  accountMetadataSchema?: Record<string, unknown> | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 12 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  fiscalYearStartMonth?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  bankMatchDateToleranceDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultArAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultApAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultRevenueAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultCogsAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultSalesTaxAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultPurchaseTaxAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultExpenseAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultInventoryAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultGrniAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultShrinkageAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultPpvAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultFeeRevenueAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultDiscountsReceivedAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultDiscountsGivenAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultBankAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultOtcCashAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultOtcCardAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultSuspenseAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultRetainedEarningsAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultCostCenterId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  defaultActivityId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  realisedFxGainAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  realisedFxLossAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  unrealisedFxGainAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  unrealisedFxLossAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  baseCurrency?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  supportedBatchPaymentFormats?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  revenueRoutingPrecedence?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expenseRoutingPrecedence?: string;
}
export class SuccessMessageResponseDto {
  success: boolean;
  message?: string;
}
export class ChartFileDto {
  @ApiProperty() filename!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ required: false }) countryCode?: string;
}

export class SettingsFileDto {
  @ApiProperty() filename!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ required: false }) countryCode?: string;
}

export class CreateAccountRequestDto {
  @IsString()
  @IsNotEmpty()
  accountCode!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  accountType!: string;

  @IsString()
  @IsOptional()
  reportCategory?: string;

  @IsString()
  @IsOptional()
  parentAccountId?: string;

  @IsBoolean()
  @IsOptional()
  isGroup?: boolean;

  @IsBoolean()
  @IsOptional()
  isBankAccount?: boolean;

  @IsString()
  @IsOptional()
  currencyCode?: string;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, unknown>;
}
export class UpdateAccountRequestDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  reportCategory?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsBoolean()
  @IsOptional()
  isBankAccount?: boolean;

  @IsString()
  @IsOptional()
  currencyCode?: string;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, unknown>;
}
export class SeedTaxRequestDto {
  @IsString()
  @IsNotEmpty()
  filename!: string;
}
export class SeedRequestDto {
  @ApiPropertyOptional({
    description: 'Predefined preset filename (e.g. au_standard.json)',
  })
  @IsString()
  @IsOptional()
  filename?: string;

  @ApiPropertyOptional({
    description:
      'Direct ERPNext-compatible Chart of Accounts JSON data payload',
  })
  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;
}
export { SuccessResponseDto } from '../common/dto/success-response.dto';

export class RunFxRevaluationDto {
  @IsString()
  @IsNotEmpty()
  revaluationDate: string;
}

export class CommitFxRevaluationDto {
  @IsString()
  @IsNotEmpty()
  revaluationDate: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalLineDto)
  lines!: JournalLineDto[];
}

export class FxRevalCandidatesResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() revaluationDate!: string;
  @ApiProperty({ type: [JournalLineDto] }) candidates!: JournalLineDto[];
}

export class FxRevalCommitResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() revaluationDate!: string;
  @ApiProperty() entriesGenerated!: number;
}

// ---------------------------------------------------------------------------
// Fiscal Period Governance DTOs
// ---------------------------------------------------------------------------

export class FiscalPeriodResponseDto {
  @ApiProperty() periodId!: string;
  @ApiProperty() periodName!: string;
  @ApiProperty() fiscalYear!: number;
  @ApiProperty() periodNumber!: number;
  @ApiProperty() startDate!: string;
  @ApiProperty() endDate!: string;
  @ApiProperty({ enum: ['open', 'soft_locked', 'hard_closed'] })
  status!: 'open' | 'soft_locked' | 'hard_closed';
  @ApiPropertyOptional() lockedBy?: string | null;
  @ApiPropertyOptional() lockedAt?: string | null;
  @ApiPropertyOptional() closedBy?: string | null;
  @ApiPropertyOptional() closedAt?: string | null;
  @ApiPropertyOptional() notes?: string | null;
  @ApiPropertyOptional() createdOn?: string | null;
  @ApiPropertyOptional() modifiedOn?: string | null;
  @ApiPropertyOptional({ type: [Object] }) events?: unknown[];
}

export class GenerateFiscalPeriodsDto {
  @ApiProperty({ description: 'Fiscal year e.g. 2026', example: 2026 })
  @IsNumber()
  fiscalYear!: number;
}

export class UpdateFiscalPeriodStatusDto {
  @ApiProperty({ enum: ['open', 'soft_locked', 'hard_closed'] })
  @IsEnum(['open', 'soft_locked', 'hard_closed'])
  status!: 'open' | 'soft_locked' | 'hard_closed';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class QueryFiscalPeriodsDto {
  @ApiPropertyOptional({ example: 2026 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  fiscalYear?: number;

  @ApiPropertyOptional({ enum: ['open', 'soft_locked', 'hard_closed'] })
  @IsOptional()
  @IsEnum(['open', 'soft_locked', 'hard_closed'])
  status?: 'open' | 'soft_locked' | 'hard_closed';
}

// ---------------------------------------------------------------------------
// Continuous Subledger Reconciliation DTOs
// ---------------------------------------------------------------------------

export class TrialBalanceZeroSumDto {
  @ApiProperty() totalDebit!: number;
  @ApiProperty() totalCredit!: number;
  @ApiProperty() netDifference!: number;
  @ApiProperty() isBalanced!: boolean;
}

export class SubledgerParityItemDto {
  @ApiProperty() controlAccountCode!: string;
  @ApiProperty() controlAccountName!: string;
  @ApiProperty() subledgerBalance!: number;
  @ApiProperty() glBalance!: number;
  @ApiProperty() drift!: number;
  @ApiProperty() isMatched!: boolean;
}

export class SubledgerReconciliationResponseDto {
  @ApiProperty() timestamp!: string;
  @ApiProperty() isOverallBalanced!: boolean;
  @ApiProperty({ type: TrialBalanceZeroSumDto })
  trialBalanceZeroSum!: TrialBalanceZeroSumDto;
  @ApiProperty({ type: SubledgerParityItemDto })
  accountsReceivable!: SubledgerParityItemDto;
  @ApiProperty({ type: SubledgerParityItemDto })
  accountsPayable!: SubledgerParityItemDto;
  @ApiProperty({ type: SubledgerParityItemDto })
  goodsReceivedNotInvoiced!: SubledgerParityItemDto;
  @ApiProperty({ type: SubledgerParityItemDto })
  perpetualInventory!: SubledgerParityItemDto;
}

// ---------------------------------------------------------------------------
// Statement of Cash Flows DTOs
// ---------------------------------------------------------------------------

export class CashFlowLineItemDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['operating', 'investing', 'financing'] })
  category!: 'operating' | 'investing' | 'financing';
  @ApiProperty() amount!: number;
  @ApiPropertyOptional({ type: [String] }) accountCodes?: string[];
}

export class CashFlowSectionDto {
  @ApiProperty() title!: string;
  @ApiProperty({ type: [CashFlowLineItemDto] }) lines!: CashFlowLineItemDto[];
  @ApiProperty() netCash!: number;
}

export class CashFlowReconciliationDto {
  @ApiProperty() beginningCash!: number;
  @ApiProperty() netChangeInCash!: number;
  @ApiProperty() endingCash!: number;
  @ApiProperty() glCashBalance!: number;
  @ApiProperty() drift!: number;
  @ApiProperty() isReconciled!: boolean;
}

export class CashFlowPeriodDto {
  @ApiProperty() startDate!: string;
  @ApiProperty() endDate!: string;
  @ApiPropertyOptional() periodName?: string;
  @ApiPropertyOptional() fiscalYear?: number;
  @ApiPropertyOptional() periodNumber?: number;
}

export class CashFlowStatementResponseDto {
  @ApiProperty({ type: CashFlowPeriodDto }) period!: CashFlowPeriodDto;
  @ApiProperty({ type: CashFlowSectionDto })
  operatingActivities!: CashFlowSectionDto;
  @ApiProperty({ type: CashFlowSectionDto })
  investingActivities!: CashFlowSectionDto;
  @ApiProperty({ type: CashFlowSectionDto })
  financingActivities!: CashFlowSectionDto;
  @ApiProperty({ type: CashFlowReconciliationDto })
  reconciliation!: CashFlowReconciliationDto;
  @ApiPropertyOptional({ type: () => CashFlowStatementResponseDto })
  comparativePeriod?: CashFlowStatementResponseDto;
}

export class CashFlowDrilldownItemDto {
  @ApiProperty() journalEntryId!: string;
  @ApiProperty() entryNumber!: string;
  @ApiProperty() entryDate!: string;
  @ApiProperty() sourceType!: string;
  @ApiProperty() memo!: string;
  @ApiPropertyOptional() partyType?: string;
  @ApiPropertyOptional() partyName?: string;
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountName!: string;
  @ApiProperty() allocatedCash!: number;
}

export class CashFlowDrilldownResponseDto {
  @ApiProperty() lineId!: string;
  @ApiProperty() lineName!: string;
  @ApiProperty({ enum: ['operating', 'investing', 'financing'] })
  category!: 'operating' | 'investing' | 'financing';
  @ApiProperty() totalAmount!: number;
  @ApiProperty({ type: [CashFlowDrilldownItemDto] })
  transactions!: CashFlowDrilldownItemDto[];
}

export class AnomalyDetailDto {
  @ApiProperty()
  type!: string;

  @ApiPropertyOptional()
  invoiceNumber?: string;

  @ApiPropertyOptional()
  invoiceId?: string;

  @ApiPropertyOptional()
  journalEntryId?: string;

  @ApiPropertyOptional()
  entryNumber?: string;

  @ApiPropertyOptional({ type: Object })
  details?: Record<string, unknown>;
}

export class LedgerIntegrityAuditResponseDto {
  @ApiProperty()
  hasAudit!: boolean;

  @ApiPropertyOptional({ nullable: true })
  eventId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  entityDisplayName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  createdOn?: Date | null;

  @ApiProperty()
  anomaliesCount!: number;

  @ApiProperty({ type: [AnomalyDetailDto] })
  anomalies!: AnomalyDetailDto[];

  @ApiPropertyOptional({ nullable: true })
  auditedAt?: string | null;

  @ApiPropertyOptional()
  verifiedInvoicesCount?: number;

  @ApiPropertyOptional()
  verifiedJournalsCount?: number;
}

export class RunIntegrityAuditDto {
  @ApiPropertyOptional({ description: 'Optional trigger reason or actor note' })
  @IsOptional()
  @IsString()
  reason?: string;
}

// ---------------------------------------------------------------------------
// Profit & Loss (Income Statement) DTOs
// ---------------------------------------------------------------------------

export class FinancialStatementLineDto {
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountName!: string;
  @ApiProperty() amount!: number;
  @ApiPropertyOptional() ytdAmount?: number;
}

export class ProfitAndLossSectionDto {
  @ApiProperty() title!: string;
  @ApiProperty({ type: [FinancialStatementLineDto] })
  lines!: FinancialStatementLineDto[];
  @ApiProperty() total!: number;
  @ApiPropertyOptional() ytdTotal?: number;
}

export class ProfitAndLossPeriodDto {
  @ApiProperty() startDate!: string;
  @ApiProperty() endDate!: string;
  @ApiPropertyOptional() periodName?: string;
  @ApiPropertyOptional() fiscalYear?: number;
  @ApiPropertyOptional() periodNumber?: number;
}

export class ProfitAndLossSummaryDto {
  @ApiProperty() totalRevenue!: number;
  @ApiProperty() totalCogs!: number;
  @ApiProperty() grossProfit!: number;
  @ApiProperty() grossMarginPercentage!: number;
  @ApiProperty() totalOperatingExpenses!: number;
  @ApiProperty() operatingIncome!: number;
  @ApiProperty() totalOtherIncomeExpense!: number;
  @ApiProperty() netIncome!: number;
  @ApiProperty() netMarginPercentage!: number;
}

export class ProfitAndLossResponseDto {
  @ApiProperty({ type: ProfitAndLossPeriodDto })
  period!: ProfitAndLossPeriodDto;
  @ApiProperty({ type: ProfitAndLossSectionDto })
  revenue!: ProfitAndLossSectionDto;
  @ApiProperty({ type: ProfitAndLossSectionDto })
  costOfGoodsSold!: ProfitAndLossSectionDto;
  @ApiProperty({ type: ProfitAndLossSectionDto })
  operatingExpenses!: ProfitAndLossSectionDto;
  @ApiProperty({ type: ProfitAndLossSectionDto })
  otherIncomeExpense!: ProfitAndLossSectionDto;
  @ApiProperty({ type: ProfitAndLossSummaryDto })
  summary!: ProfitAndLossSummaryDto;
}

// ---------------------------------------------------------------------------
// Balance Sheet DTOs
// ---------------------------------------------------------------------------

export class BalanceSheetLineDto {
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountName!: string;
  @ApiProperty() balance!: number;
  @ApiPropertyOptional() movementMtd?: number;
  @ApiPropertyOptional() movementYtd?: number;
  @ApiPropertyOptional() movementLastYtd?: number;
}

export class BalanceSheetSectionDto {
  @ApiProperty() title!: string;
  @ApiProperty({ type: [BalanceSheetLineDto] }) lines!: BalanceSheetLineDto[];
  @ApiProperty() total!: number;
  @ApiPropertyOptional() totalMovementMtd?: number;
  @ApiPropertyOptional() totalMovementYtd?: number;
  @ApiPropertyOptional() totalMovementLastYtd?: number;
}

export class BalanceSheetPeriodDto {
  @ApiProperty() asOfDate!: string;
  @ApiPropertyOptional() periodName?: string;
  @ApiPropertyOptional() fiscalYear?: number;
}

export class BalanceSheetValidationDto {
  @ApiProperty() totalAssets!: number;
  @ApiProperty() totalLiabilities!: number;
  @ApiProperty() totalEquity!: number;
  @ApiProperty() totalLiabilitiesAndEquity!: number;
  @ApiProperty() drift!: number;
  @ApiProperty() isBalanced!: boolean;
  @ApiPropertyOptional() totalAssetsMovementMtd?: number;
  @ApiPropertyOptional() totalLiabilitiesAndEquityMovementMtd?: number;
  @ApiPropertyOptional() totalAssetsMovementYtd?: number;
  @ApiPropertyOptional() totalLiabilitiesAndEquityMovementYtd?: number;
  @ApiPropertyOptional() totalAssetsMovementLastYtd?: number;
  @ApiPropertyOptional() totalLiabilitiesAndEquityMovementLastYtd?: number;
}

export class BalanceSheetResponseDto {
  @ApiProperty({ type: BalanceSheetPeriodDto }) period!: BalanceSheetPeriodDto;
  @ApiProperty({ type: BalanceSheetSectionDto })
  currentAssets!: BalanceSheetSectionDto;
  @ApiProperty({ type: BalanceSheetSectionDto })
  nonCurrentAssets!: BalanceSheetSectionDto;
  @ApiProperty({ type: BalanceSheetSectionDto })
  currentLiabilities!: BalanceSheetSectionDto;
  @ApiProperty({ type: BalanceSheetSectionDto })
  nonCurrentLiabilities!: BalanceSheetSectionDto;
  @ApiProperty({ type: BalanceSheetSectionDto })
  equity!: BalanceSheetSectionDto;
  @ApiProperty({ type: BalanceSheetValidationDto })
  validation!: BalanceSheetValidationDto;
}
