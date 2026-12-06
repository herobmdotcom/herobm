import {
  customerGroups,
  customers,
  paymentAllocations,
  paymentEntries,
  paymentLines,
  purchaseDebitNotes,
  purchaseInvoices,
  salesCreditNotes,
  salesInvoices,
  supplierGroups,
  suppliers,
} from '@herobm/db-schema';
import {
  JOURNAL_ENTRY_SOURCE_TYPE,
  PAYMENT_STATE,
  PAYMENT_TYPE,
} from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { eq, inArray } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { getExchangeRateForCurrency } from '../common/fx-helper';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { JournalLineDto } from '../gl/dto';
import { GlService } from '../gl/gl.service';
import { evaluatePurchaseInvoiceLifecycleRules } from '../invoices/purchase-invoice-lifecycle-rules';
import { evaluateSalesInvoiceLifecycleRules } from '../invoices/sales-invoice-lifecycle-rules';
import { SuppliersService } from '../suppliers/suppliers.service';
import { CreatePaymentDto } from './dto';
import { PaymentsCoreService } from './payments-core.service';
import { PaymentsPostingService } from './payments-posting.service';

@Injectable()
export class PaymentsWriteService {
  private readonly logger = new Logger(PaymentsWriteService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly glService: GlService,
    private readonly suppliersService: SuppliersService,
    @Inject(forwardRef(() => PaymentsCoreService))
    private readonly paymentsCoreService: PaymentsCoreService,
    @Inject(forwardRef(() => PaymentsPostingService))
    private readonly paymentsPostingService: PaymentsPostingService,
  ) {}

  async createPaymentEntry(dto: CreatePaymentDto, actor: string) {
    return await this.db.transaction(async (tx) => {
      const paymentNumber =
        await this.paymentsCoreService.generatePaymentNumber(
          tx as unknown as DrizzleDB,
        );

      // JIT Compliance Block for Payments
      if (dto.paymentType?.startsWith('supplier_') && dto.partyId) {
        const risk = await this.suppliersService.assessRisk(
          dto.partyId,
          tx as DrizzleDB,
        );
        if (risk.isPaymentBlocked) {
          throw new BadRequestException(
            `Supplier is blocked for payment. Reasons: ${risk.paymentBlockReasons.join(', ')}`,
          );
        }
      }

      const fx = await getExchangeRateForCurrency(
        tx as DrizzleDB,
        dto.currencyCode,
        new Date(dto.paymentDate),
      );
      const totalAmountDec = new Decimal(dto.totalAmount?.toString() || '0');
      const fxRateDec = new Decimal(fx.rate);
      const baseAmountDec = totalAmountDec
        .mul(fxRateDec)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      let initialUnallocatedDec = new Decimal(totalAmountDec);
      let baseInitialUnallocatedDec = new Decimal(baseAmountDec);

      if (dto.allocations && dto.allocations.length > 0) {
        for (const alloc of dto.allocations) {
          const allocAmtDec = new Decimal(
            alloc.allocatedAmount?.toString() || '0',
          );
          initialUnallocatedDec = initialUnallocatedDec.minus(allocAmtDec);
          baseInitialUnallocatedDec = baseInitialUnallocatedDec.minus(
            allocAmtDec
              .mul(fxRateDec)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
          );
        }
      }

      let resolvedGlAccountBank = dto.glAccountBank;
      if (!resolvedGlAccountBank) {
        if (dto.paymentType === PAYMENT_TYPE.CUSTOMER_RECEIPT) {
          const settings = await this.glService.getSettings(
            tx as unknown as DrizzleDB,
          );
          if (dto.modeOfPayment === 'Cash') {
            resolvedGlAccountBank =
              settings.defaultOtcCashAccountId ||
              settings.defaultBankAccountId ||
              undefined;
            if (!resolvedGlAccountBank) {
              throw new BadRequestException(
                'Default OTC Cash Account (or Default Bank Account) is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
              );
            }
          } else if (dto.modeOfPayment === 'Credit Card') {
            resolvedGlAccountBank =
              settings.defaultOtcCardAccountId ||
              settings.defaultBankAccountId ||
              undefined;
            if (!resolvedGlAccountBank) {
              throw new BadRequestException(
                'Default OTC Card / EFTPOS Account (or Default Bank Account) is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
              );
            }
          } else if (
            dto.modeOfPayment === 'EFT' ||
            dto.modeOfPayment === 'Cheque'
          ) {
            resolvedGlAccountBank =
              settings.defaultBankAccountId ||
              settings.defaultOtcCardAccountId ||
              undefined;
            if (!resolvedGlAccountBank) {
              throw new BadRequestException(
                'Default Bank Account is not configured in GL Settings. Please configure it in Admin → Settings → Financial.',
              );
            }
          }
        }
        if (!resolvedGlAccountBank) {
          throw new BadRequestException(
            'A bank / cash GL account (glAccountBank) is required for this payment.',
          );
        }
      }

      const [payment] = await tx
        .insert(paymentEntries)
        .values({
          paymentId: dto.paymentId,
          paymentNumber,
          paymentType: dto.paymentType,
          partyId: dto.partyId || null,
          paymentDate: new Date(dto.paymentDate),
          modeOfPayment: dto.modeOfPayment,
          totalAmount: totalAmountDec.toFixed(2),
          unallocatedAmount: initialUnallocatedDec.toFixed(2),
          baseTotalAmount: baseAmountDec.toFixed(2),
          baseUnallocatedAmount: baseInitialUnallocatedDec.toFixed(2),
          glAccountBank: resolvedGlAccountBank,
          referenceNumber: dto.referenceNumber,
          currencyCode: dto.currencyCode,
          exchangeRate: fxRateDec.toString(),
          createdBy: actor,
          stateCode: PAYMENT_STATE.DRAFT,
        })
        .returning();

      if (dto.lines && dto.lines.length > 0) {
        await tx.insert(paymentLines).values(
          dto.lines.map((line) => ({
            paymentId: payment.paymentId,
            glAccountId: line.accountId,
            amount: line.amount.toString(),
            memo: line.memo || null,
          })),
        );
      }

      if (dto.allocations && dto.allocations.length > 0) {
        await tx.insert(paymentAllocations).values(
          dto.allocations.map((alloc) => ({
            paymentId: payment.paymentId,
            referenceType: alloc.referenceType,
            referenceId: alloc.referenceId,
            allocatedAmount: alloc.allocatedAmount.toString(),
            discountAmount: alloc.discountAmount?.toString() || '0',
          })),
        );
      }

      if (dto.submitImmediately) {
        return await this.paymentsPostingService.submitPaymentEntry(
          payment.paymentId,
          actor,
          tx as unknown as DrizzleDB,
        );
      }

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PAYMENT,
        entityId: payment.paymentId,
        eventType: EventType.CREATED,
        entityDisplayName: payment.paymentNumber,
        payload: payment,
      });

      return payment;
    });
  }

  // @herobm-skip-audit
  async removePayment(paymentId: string) {
    return await this.db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(paymentEntries)
        .where(eq(paymentEntries.paymentId, paymentId))
        .for('update');

      if (!payment) {
        throw new NotFoundException(`Payment ${paymentId} not found`);
      }

      if (payment.stateCode !== PAYMENT_STATE.DRAFT) {
        throw new BadRequestException(
          'Only draft payments can be permanently deleted. Submitted or Posted payments must be cancelled.',
        );
      }

      await tx
        .delete(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, paymentId));

      await tx
        .delete(paymentLines)
        .where(eq(paymentLines.paymentId, paymentId));

      await tx
        .delete(paymentEntries)
        .where(eq(paymentEntries.paymentId, paymentId));

      return { success: true };
    });
  }

  async cancelPayment(paymentId: string, actor: string) {
    return await this.db.transaction(async (tx) => {
      // 1. Lock payment
      const [payment] = await tx
        .select()
        .from(paymentEntries)
        .where(eq(paymentEntries.paymentId, paymentId))
        .for('update');

      if (!payment) {
        throw new NotFoundException(`Payment ${paymentId} not found`);
      }

      if (payment.stateCode !== PAYMENT_STATE.SUBMITTED) {
        throw new BadRequestException(
          'Only submitted payments can be cancelled',
        );
      }

      // 2. Revert allocations
      const allocations = await tx
        .select()
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, paymentId));

      const salesInvoiceIds = Array.from(
        new Set(
          allocations
            .filter((a) => a.referenceType === 'sales_invoice')
            .map((a) => a.referenceId),
        ),
      );
      const purchaseInvoiceIds = Array.from(
        new Set(
          allocations
            .filter((a) => a.referenceType === 'purchase_invoice')
            .map((a) => a.referenceId),
        ),
      );
      const salesCreditNoteIds = Array.from(
        new Set(
          allocations
            .filter((a) => a.referenceType === 'sales_credit_note')
            .map((a) => a.referenceId),
        ),
      );
      const purchaseDebitNoteIds = Array.from(
        new Set(
          allocations
            .filter((a) => a.referenceType === 'purchase_debit_note')
            .map((a) => a.referenceId),
        ),
      );

      const docMap = new Map<
        string,
        { outstandingAmount?: string | number | null }
      >();

      if (salesInvoiceIds.length > 0) {
        const rows = await tx
          .select({
            invoiceId: salesInvoices.invoiceId,
            outstandingAmount: salesInvoices.outstandingAmount,
          })
          .from(salesInvoices)
          .where(inArray(salesInvoices.invoiceId, salesInvoiceIds))
          .for('update');
        for (const r of rows) {
          docMap.set(`sales_invoice:${r.invoiceId}`, r);
        }
      }
      if (purchaseInvoiceIds.length > 0) {
        const rows = await tx
          .select({
            invoiceId: purchaseInvoices.invoiceId,
            outstandingAmount: purchaseInvoices.outstandingAmount,
          })
          .from(purchaseInvoices)
          .where(inArray(purchaseInvoices.invoiceId, purchaseInvoiceIds))
          .for('update');
        for (const r of rows) {
          docMap.set(`purchase_invoice:${r.invoiceId}`, r);
        }
      }
      if (salesCreditNoteIds.length > 0) {
        const rows = await tx
          .select({
            creditNoteId: salesCreditNotes.creditNoteId,
            outstandingAmount: salesCreditNotes.outstandingAmount,
          })
          .from(salesCreditNotes)
          .where(inArray(salesCreditNotes.creditNoteId, salesCreditNoteIds))
          .for('update');
        for (const r of rows) {
          docMap.set(`sales_credit_note:${r.creditNoteId}`, r);
        }
      }
      if (purchaseDebitNoteIds.length > 0) {
        const rows = await tx
          .select({
            debitNoteId: purchaseDebitNotes.debitNoteId,
            outstandingAmount: purchaseDebitNotes.outstandingAmount,
          })
          .from(purchaseDebitNotes)
          .where(inArray(purchaseDebitNotes.debitNoteId, purchaseDebitNoteIds))
          .for('update');
        for (const r of rows) {
          docMap.set(`purchase_debit_note:${r.debitNoteId}`, r);
        }
      }

      for (const alloc of allocations) {
        let targetTable: PgTable | null = null;
        let targetIdCol: AnyPgColumn | null = null;

        switch (alloc.referenceType) {
          case 'sales_invoice':
            targetTable = salesInvoices;
            targetIdCol = salesInvoices.invoiceId;
            break;
          case 'purchase_invoice':
            targetTable = purchaseInvoices;
            targetIdCol = purchaseInvoices.invoiceId;
            break;
          case 'sales_credit_note':
            targetTable = salesCreditNotes;
            targetIdCol = salesCreditNotes.creditNoteId;
            break;
          case 'purchase_debit_note':
            targetTable = purchaseDebitNotes;
            targetIdCol = purchaseDebitNotes.debitNoteId;
            break;
        }

        if (targetTable && targetIdCol) {
          const doc = docMap.get(`${alloc.referenceType}:${alloc.referenceId}`);

          if (doc) {
            const outstandingDec = new Decimal(doc.outstandingAmount || '0');
            const allocAmtDec = new Decimal(alloc.allocatedAmount || '0');
            const newOutstandingDec = outstandingDec.plus(allocAmtDec);

            doc.outstandingAmount = newOutstandingDec.toFixed(2);

            await tx
              .update(targetTable)
              .set({
                outstandingAmount: newOutstandingDec.toFixed(2),
                modifiedOn: new Date(),
              })
              .where(eq(targetIdCol, alloc.referenceId));

            // Evaluate Invoice Lifecycle
            if (alloc.referenceType === 'sales_invoice') {
              await evaluateSalesInvoiceLifecycleRules(
                tx,
                alloc.referenceId,
                { entity: 'payment', id: paymentId, action: 'cancelled' },
                actor,
              );
            } else if (alloc.referenceType === 'purchase_invoice') {
              await evaluatePurchaseInvoiceLifecycleRules(
                tx,
                alloc.referenceId,
                { entity: 'payment', id: paymentId, action: 'cancelled' },
                actor,
              );
            }
          }
        }
      }

      // 3. Reverse the GL journal entry
      const amountDec = new Decimal(payment.totalAmount || '0');

      // Resolve Payment Lines (Split) vs Control Customer (AR/AP/Direct)
      const payLines = await tx
        .select()
        .from(paymentLines)
        .where(eq(paymentLines.paymentId, paymentId));

      let controlAccountId: string | null = null;
      let linePartyType: 'customer' | 'supplier' | null = null;

      if (payment.paymentType.startsWith('customer_'))
        linePartyType = 'customer';
      if (payment.paymentType.startsWith('supplier_'))
        linePartyType = 'supplier';

      if (payLines.length === 0) {
        if (linePartyType === 'customer') {
          const [custRow] = await tx
            .select({
              defaultArAccountId: customerGroups.defaultArAccountId,
            })
            .from(customers)
            .leftJoin(
              customerGroups,
              eq(customers.customerGroupId, customerGroups.customerGroupId),
            )
            .where(eq(customers.customerId, payment.partyId!));
          controlAccountId = custRow?.defaultArAccountId || null;
        } else if (linePartyType === 'supplier') {
          const [suppRow] = await tx
            .select({
              defaultApAccountId: supplierGroups.defaultApAccountId,
            })
            .from(suppliers)
            .leftJoin(
              supplierGroups,
              eq(suppliers.supplierGroupId, supplierGroups.supplierGroupId),
            )
            .where(eq(suppliers.vendorId, payment.partyId!));
          controlAccountId = suppRow?.defaultApAccountId || null;
        } else if (payment.paymentType.startsWith('direct_')) {
          controlAccountId = payment.partyId;
        }

        if (!controlAccountId && !payment.paymentType.startsWith('direct_')) {
          const settings = await this.glService.getSettings(tx);
          controlAccountId =
            linePartyType === 'customer'
              ? settings?.defaultArAccountId || null
              : settings?.defaultApAccountId || null;
        }

        if (!controlAccountId) {
          throw new BadRequestException(
            `Could not resolve control account for reversal.`,
          );
        }
      }

      // Reverse: swap debit/credit from original
      const reversalLines: JournalLineDto[] = [];
      const linePartyId =
        (linePartyType ? payment.partyId : undefined) ?? undefined;
      const isReceipt = (
        [
          PAYMENT_TYPE.CUSTOMER_RECEIPT,
          PAYMENT_TYPE.SUPPLIER_REFUND,
          PAYMENT_TYPE.DIRECT_RECEIPT,
        ] as string[]
      ).includes(payment.paymentType);

      if (isReceipt) {
        reversalLines.push({
          accountId: payment.glAccountBank,
          debit: 0,
          credit: amountDec.toNumber(),
          memo: `Reversal: ${payment.paymentNumber}`,
        });

        if (payLines.length > 0) {
          reversalLines.push(
            ...payLines.map((pl) => {
              const plAmountDec = new Decimal(pl.amount);
              return {
                accountId: pl.glAccountId,
                debit: plAmountDec.greaterThan(0) ? plAmountDec.toNumber() : 0,
                credit: plAmountDec.lessThan(0)
                  ? plAmountDec.abs().toNumber()
                  : 0,
                memo: `Reversal: ${pl.memo || payment.paymentNumber}`,
                partyType: linePartyType,
                partyId: linePartyId,
              };
            }),
          );
        } else {
          reversalLines.push({
            accountId: controlAccountId ?? undefined,
            debit: amountDec.toNumber(),
            credit: 0,
            memo: `Reversal: ${payment.paymentNumber}`,
            partyType: linePartyType,
            partyId: linePartyId,
          });
        }
      } else {
        reversalLines.push({
          accountId: payment.glAccountBank,
          debit: amountDec.toNumber(),
          credit: 0,
          memo: `Reversal: ${payment.paymentNumber}`,
        });

        if (payLines.length > 0) {
          reversalLines.push(
            ...payLines.map((pl) => {
              const plAmountDec = new Decimal(pl.amount);
              return {
                accountId: pl.glAccountId,
                debit: plAmountDec.lessThan(0)
                  ? plAmountDec.abs().toNumber()
                  : 0,
                credit: plAmountDec.greaterThan(0) ? plAmountDec.toNumber() : 0,
                memo: `Reversal: ${pl.memo || payment.paymentNumber}`,
                partyType: linePartyType,
                partyId: linePartyId,
              };
            }),
          );
        } else {
          reversalLines.push({
            accountId: controlAccountId ?? undefined,
            debit: 0,
            credit: amountDec.toNumber(),
            memo: `Reversal: ${payment.paymentNumber}`,
            partyType: linePartyType,
            partyId: linePartyId,
          });
        }
      }

      await this.glService.postJournalEntry(
        reversalLines,
        {
          sourceId: payment.paymentId,
          sourceType: JOURNAL_ENTRY_SOURCE_TYPE.PAYMENT_ENTRY,
          memo: `Cancellation of ${payment.paymentNumber}`,
          entryDate: new Date().toISOString().slice(0, 10),
          actor,
        },
        tx,
      );

      // 4. Update state
      const updated = await this.paymentsCoreService.changePaymentState(
        paymentId,
        PAYMENT_STATE.CANCELLED,
        actor,
        tx,
      );

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PAYMENT,
        entityId: paymentId,
        eventType: EventType.PAYMENT_CANCELLED,
        entityDisplayName: payment.paymentNumber,
        payload: { paymentId },
        actor,
      });

      return updated;
    });
  }
}
