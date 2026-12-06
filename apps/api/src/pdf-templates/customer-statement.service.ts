import {
  customerGroups,
  customers,
  glAccounts,
  glSettings,
  organizations,
  paymentEntries,
  salesCreditNotes,
  salesInvoices,
  tradingTerms,
} from '@herobm/db-schema';
import {
  PAYMENT_STATE,
  PAYMENT_TYPE,
  SALES_CREDIT_NOTE_STATE,
  SALES_INVOICE_STATE,
  formatReportDate,
  parseLocalDate,
  toDecimal,
} from '@herobm/shared';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

export interface CustomerStatementData {
  header: {
    customerId: string;
    customerNumber: string;
    customerName: string;
    billingAddress: string;
    customerContact: string;
    statementDate: string;
    paymentTerms: string;
    creditLimit: string;
    currencyCode: string;
    state?: string;
  };
  lines: Array<{
    date: string;
    type: string;
    documentNumber: string;
    reference: string;
    dueDate: string;
    debit: string;
    credit: string;
    runningBalance: string;
  }>;
  aging: {
    current: string;
    days1To30: string;
    days31To60: string;
    days61To90: string;
    days90Plus: string;
  };
  summary: {
    totalDebits: string;
    totalCredits: string;
    totalOutstanding: string;
  };
  bank: {
    bankName: string;
    accountName: string;
    bsb: string;
    accountNumber: string;
    remittanceEmail?: string;
  };
  customPdfText?: string;
  quoteIntroText?: string;
  generatedAt: string;
}

@Injectable()
export class CustomerStatementService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  private readonly logger = new Logger(CustomerStatementService.name);

  async assembleData(
    customerId: string,
    options?: Record<string, unknown>,
  ): Promise<CustomerStatementData> {
    const [cust] = await this.db
      .select({
        customerId: customers.customerId,
        customerNumber: customers.customerNumber,
        currencyCode: customers.currencyCode,
        creditLimit: sql<string>`COALESCE(${customers.creditLimit}, ${customerGroups.creditLimit})`,
        stateCode: customers.stateCode,
        termsDescription: tradingTerms.description,
        termsCode: tradingTerms.code,
        name: organizations.name,
        headquartersAddressLine1: organizations.headquartersAddressLine1,
        city: organizations.headquartersCity,
        stateOrProvince: organizations.headquartersStateOrProvince,
        postalCode: organizations.headquartersPostalCode,
        country: organizations.headquartersCountry,
      })
      .from(customers)
      .leftJoin(
        customerGroups,
        eq(customers.customerGroupId, customerGroups.customerGroupId),
      )
      .leftJoin(
        organizations,
        eq(customers.organizationId, organizations.organizationId),
      )
      .leftJoin(
        tradingTerms,
        eq(
          sql`COALESCE(${customers.tradingTermsId}, ${customerGroups.tradingTermsId})`,
          tradingTerms.tradingTermsId,
        ),
      )
      .where(eq(customers.customerId, customerId))
      .limit(1);

    if (!cust) {
      throw new NotFoundException(`Customer '${customerId}' not found`);
    }

    const [gl] = await this.db
      .select({ baseCurrency: glSettings.baseCurrency })
      .from(glSettings)
      .limit(1);
    const baseCurrency = gl?.baseCurrency || 'AUD';

    // 1. Fetch Open Sales Invoices (outstanding > 0 only — open-item statement)
    const invoices = await this.db
      .select({
        invoiceId: salesInvoices.invoiceId,
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
        dueDate: salesInvoices.dueDate,
        totalAmount: salesInvoices.totalAmount,
        outstandingAmount: salesInvoices.outstandingAmount,
        stateCode: salesInvoices.stateCode,
        createdOn: salesInvoices.createdOn,
      })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.customerId, customerId),
          notInArray(salesInvoices.stateCode, [
            SALES_INVOICE_STATE.DRAFT,
            SALES_INVOICE_STATE.CANCELLED,
            SALES_INVOICE_STATE.PAID,
          ]),
          sql`COALESCE(${salesInvoices.outstandingAmount}, 0) > 0`,
        ),
      )
      .orderBy(asc(salesInvoices.invoiceDate));

    // 2. Fetch Unapplied Sales Credit Notes (outstanding > 0 only)
    const creditNotes = await this.db
      .select({
        creditNoteId: salesCreditNotes.creditNoteId,
        creditNoteNumber: salesCreditNotes.creditNoteNumber,
        totalAmount: salesCreditNotes.totalAmount,
        outstandingAmount: salesCreditNotes.outstandingAmount,
        stateCode: salesCreditNotes.stateCode,
        createdOn: salesCreditNotes.createdOn,
      })
      .from(salesCreditNotes)
      .where(
        and(
          eq(salesCreditNotes.customerId, customerId),
          notInArray(salesCreditNotes.stateCode, [
            SALES_CREDIT_NOTE_STATE.DRAFT,
            SALES_CREDIT_NOTE_STATE.CANCELLED,
          ]),
          sql`COALESCE(${salesCreditNotes.outstandingAmount}, 0) > 0`,
        ),
      )
      .orderBy(asc(salesCreditNotes.createdOn));

    // 3. Fetch Unapplied Customer Payments & Refunds (unallocated > 0 only)
    const payments = await this.db
      .select({
        paymentId: paymentEntries.paymentId,
        paymentNumber: paymentEntries.paymentNumber,
        paymentType: paymentEntries.paymentType,
        paymentDate: paymentEntries.paymentDate,
        modeOfPayment: paymentEntries.modeOfPayment,
        totalAmount: paymentEntries.totalAmount,
        unallocatedAmount: paymentEntries.unallocatedAmount,
        createdOn: paymentEntries.createdOn,
      })
      .from(paymentEntries)
      .where(
        and(
          eq(paymentEntries.partyId, customerId),
          inArray(paymentEntries.paymentType, [
            PAYMENT_TYPE.CUSTOMER_RECEIPT,
            PAYMENT_TYPE.CUSTOMER_REFUND,
          ]),
          notInArray(paymentEntries.stateCode, [
            PAYMENT_STATE.DRAFT,
            PAYMENT_STATE.EXPORTED,
            PAYMENT_STATE.CANCELLED,
          ]),
          sql`COALESCE(${paymentEntries.unallocatedAmount}, 0) > 0`,
        ),
      )
      .orderBy(asc(paymentEntries.paymentDate));

    // 4. Combine open items & unapplied credits into chronological statement
    interface RawTx {
      date: Date;
      type: string;
      documentNumber: string;
      reference: string;
      dueDate: string;
      debit: number;
      credit: number;
    }

    const txs: RawTx[] = [];

    for (const inv of invoices) {
      const outstanding = parseFloat(inv.outstandingAmount || '0');
      if (outstanding <= 0) continue;

      const invDate =
        parseLocalDate(inv.invoiceDate) ||
        parseLocalDate(inv.createdOn) ||
        new Date();
      const dueDateStr = formatReportDate(inv.dueDate, undefined, '—');
      const total = parseFloat(inv.totalAmount || '0');
      const isPartiallyPaid = total > 0 && outstanding < total - 0.005;

      txs.push({
        date: invDate,
        type: isPartiallyPaid ? 'Invoice (Part Paid)' : 'Invoice',
        documentNumber: inv.invoiceNumber,
        reference: '',
        dueDate: dueDateStr,
        debit: outstanding,
        credit: 0,
      });
    }

    for (const cr of creditNotes) {
      const outstanding = parseFloat(cr.outstandingAmount || '0');
      if (outstanding <= 0) continue;

      const crDate = parseLocalDate(cr.createdOn) || new Date();
      const total = parseFloat(cr.totalAmount || '0');
      const isPartiallyApplied = total > 0 && outstanding < total - 0.005;

      txs.push({
        date: crDate,
        type: isPartiallyApplied ? 'Credit Note (Unapplied)' : 'Credit Note',
        documentNumber: cr.creditNoteNumber,
        reference: '',
        dueDate: '—',
        debit: 0,
        credit: outstanding,
      });
    }

    for (const pmt of payments) {
      const unallocated = parseFloat(pmt.unallocatedAmount || '0');
      if (unallocated <= 0) continue;

      const pmtDate =
        parseLocalDate(pmt.paymentDate) ||
        parseLocalDate(pmt.createdOn) ||
        new Date();
      const isRefund = pmt.paymentType === PAYMENT_TYPE.CUSTOMER_REFUND;

      txs.push({
        date: pmtDate,
        type: isRefund ? 'Refund' : 'Unapplied Payment',
        documentNumber: pmt.paymentNumber || (isRefund ? 'Refund' : 'Receipt'),
        reference: pmt.modeOfPayment || '',
        dueDate: '—',
        debit: isRefund ? unallocated : 0,
        credit: isRefund ? 0 : unallocated,
      });
    }

    // Sort by date ascending
    txs.sort((a, b) => a.date.getTime() - b.date.getTime());

    let runningBalance = toDecimal(0);
    let totalDebits = toDecimal(0);
    let totalCredits = toDecimal(0);

    const lines = txs.map((t) => {
      const debitDec = toDecimal(t.debit);
      const creditDec = toDecimal(t.credit);
      totalDebits = totalDebits.plus(debitDec);
      totalCredits = totalCredits.plus(creditDec);
      runningBalance = runningBalance.plus(debitDec).minus(creditDec);

      return {
        date: formatReportDate(t.date, undefined, '—'),
        type: t.type,
        documentNumber: t.documentNumber,
        reference: t.reference,
        dueDate: t.dueDate,
        debit: debitDec.greaterThan(0) ? debitDec.toFixed(2) : '0.00',
        credit: creditDec.greaterThan(0) ? creditDec.toFixed(2) : '0.00',
        runningBalance: runningBalance.toFixed(2),
      };
    });

    // 5. Calculate Aged Receivables breakdown from outstanding invoices
    const now = new Date();
    let current = 0;
    let days1To30 = 0;
    let days31To60 = 0;
    let days61To90 = 0;
    let days90Plus = 0;

    for (const inv of invoices) {
      const outstanding = parseFloat(inv.outstandingAmount || '0');
      if (outstanding <= 0) continue;

      const dueDate = inv.dueDate
        ? new Date(inv.dueDate)
        : inv.invoiceDate
          ? new Date(inv.invoiceDate)
          : now;
      const diffMs = now.getTime() - dueDate.getTime();
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays <= 0) {
        current += outstanding;
      } else if (diffDays <= 30) {
        days1To30 += outstanding;
      } else if (diffDays <= 60) {
        days31To60 += outstanding;
      } else if (diffDays <= 90) {
        days61To90 += outstanding;
      } else {
        days90Plus += outstanding;
      }
    }

    // 6. Fetch Bank Account details for remittance slip
    const [bankAccount] = await this.db
      .select({
        accountName: glAccounts.name,
        metadata: glAccounts.metadata,
      })
      .from(glAccounts)
      .where(eq(glAccounts.isBankAccount, true))
      .limit(1);

    const bankMeta = bankAccount?.metadata || {};
    const bankDetails = {
      bankName: (bankMeta.bankName as string) || 'Standard Bank',
      accountName: bankAccount?.accountName || 'Accounts Department',
      bsb:
        (bankMeta.bsb as string) ||
        (bankMeta.routingNumber as string) ||
        '000-000',
      accountNumber: (bankMeta.accountNumber as string) || '12345678',
      remittanceEmail:
        (bankMeta.remittanceEmail as string) ||
        (bankMeta.email as string) ||
        '',
    };

    const billingAddressParts = [
      cust.headquartersAddressLine1,
      cust.city,
      cust.stateOrProvince,
      cust.postalCode,
      cust.country,
    ].filter(Boolean);

    const customText =
      (options?.customPdfText as string) || (options?.quoteIntroText as string);

    return {
      header: {
        customerId: cust.customerId,
        customerNumber: cust.customerNumber,
        customerName: cust.name || '—',
        billingAddress: billingAddressParts.join(', '),
        customerContact: '',
        statementDate: formatReportDate(now, undefined, '—'),
        paymentTerms: cust.termsDescription || cust.termsCode || '30 Days',
        creditLimit: cust.creditLimit?.toString() || '',
        currencyCode: cust.currencyCode || baseCurrency,
        state: cust.stateCode,
      },
      lines,
      aging: {
        current: current.toFixed(2),
        days1To30: days1To30.toFixed(2),
        days31To60: days31To60.toFixed(2),
        days61To90: days61To90.toFixed(2),
        days90Plus: days90Plus.toFixed(2),
      },
      summary: {
        totalDebits: totalDebits.toFixed(2),
        totalCredits: totalCredits.toFixed(2),
        totalOutstanding: runningBalance.toFixed(2),
      },
      bank: bankDetails,
      customPdfText: customText || undefined,
      quoteIntroText: customText || undefined,
      generatedAt: now.toISOString().replace('T', ' ').substring(0, 19),
    };
  }
}
