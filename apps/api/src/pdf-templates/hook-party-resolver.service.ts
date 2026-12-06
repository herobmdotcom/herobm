import {
  customerGroupPdfHooks,
  customers,
  paymentEntries,
  projects,
  purchaseDebitNotes,
  purchaseOrderReturns,
  purchaseOrders,
  salesCreditNotes,
  salesInvoices,
  salesOrderReturns,
  salesOrders,
  supplierGroupPdfHooks,
  suppliers,
} from '@herobm/db-schema';
import { DATA_SOURCE_CONTEXT } from '@herobm/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class HookPartyResolverService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  /**
   * Resolves the overridden reportId for a (hookSlug, contextSlug, recordId) tuple
   * by looking up the associated Customer Group or Supplier Group.
   * Returns null if no override is configured or if the record/group is not found.
   */
  async resolveGroupOverrideReportId(
    hookSlug: string,
    contextSlug: string,
    recordId: string,
  ): Promise<string | null> {
    if (!recordId || !UUID_REGEX.test(recordId)) {
      return null;
    }

    const customerGroupId = await this.resolveCustomerGroupId(
      contextSlug,
      recordId,
    );
    if (customerGroupId) {
      const [override] = await this.db
        .select({ reportId: customerGroupPdfHooks.reportId })
        .from(customerGroupPdfHooks)
        .where(
          and(
            eq(customerGroupPdfHooks.customerGroupId, customerGroupId),
            eq(customerGroupPdfHooks.hookSlug, hookSlug),
          ),
        )
        .limit(1);
      return override?.reportId ?? null;
    }

    const supplierGroupId = await this.resolveSupplierGroupId(
      contextSlug,
      recordId,
    );
    if (supplierGroupId) {
      const [override] = await this.db
        .select({ reportId: supplierGroupPdfHooks.reportId })
        .from(supplierGroupPdfHooks)
        .where(
          and(
            eq(supplierGroupPdfHooks.supplierGroupId, supplierGroupId),
            eq(supplierGroupPdfHooks.hookSlug, hookSlug),
          ),
        )
        .limit(1);
      return override?.reportId ?? null;
    }

    return null;
  }

  private async resolveCustomerGroupId(
    contextSlug: string,
    recordId: string,
  ): Promise<string | null> {
    switch (contextSlug) {
      case DATA_SOURCE_CONTEXT.SALES_ORDER: {
        const [row] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(salesOrders)
          .innerJoin(
            customers,
            eq(salesOrders.customerId, customers.customerId),
          )
          .where(eq(salesOrders.salesOrderId, recordId))
          .limit(1);
        return row?.customerGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.SALES_INVOICE: {
        const [invRow] = await this.db
          .select({
            invoiceCustomerId: salesInvoices.customerId,
            orderCustomerId: salesOrders.customerId,
            projectCustomerId: projects.customerId,
          })
          .from(salesInvoices)
          .leftJoin(
            salesOrders,
            eq(salesInvoices.salesOrderId, salesOrders.salesOrderId),
          )
          .leftJoin(projects, eq(salesInvoices.projectId, projects.projectId))
          .where(eq(salesInvoices.invoiceId, recordId))
          .limit(1);

        const resolvedCustomerId =
          invRow?.invoiceCustomerId ??
          invRow?.orderCustomerId ??
          invRow?.projectCustomerId ??
          null;

        if (resolvedCustomerId) {
          const [cust] = await this.db
            .select({ customerGroupId: customers.customerGroupId })
            .from(customers)
            .where(eq(customers.customerId, resolvedCustomerId))
            .limit(1);
          return cust?.customerGroupId ?? null;
        }

        // Fallback: running invoice hook with a salesOrderId
        const [soRow] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(salesOrders)
          .innerJoin(
            customers,
            eq(salesOrders.customerId, customers.customerId),
          )
          .where(eq(salesOrders.salesOrderId, recordId))
          .limit(1);
        return soRow?.customerGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.SALES_RETURN: {
        const [retRow] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(salesOrderReturns)
          .innerJoin(
            salesOrders,
            eq(salesOrderReturns.salesOrderId, salesOrders.salesOrderId),
          )
          .innerJoin(
            customers,
            eq(salesOrders.customerId, customers.customerId),
          )
          .where(eq(salesOrderReturns.returnId, recordId))
          .limit(1);
        if (retRow?.customerGroupId) {
          return retRow.customerGroupId;
        }

        // Fallback: standalone sales credit note ID
        const [cnRow] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(salesCreditNotes)
          .innerJoin(
            customers,
            eq(salesCreditNotes.customerId, customers.customerId),
          )
          .where(eq(salesCreditNotes.creditNoteId, recordId))
          .limit(1);
        return cnRow?.customerGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.CUSTOMER_STATEMENT:
      case DATA_SOURCE_CONTEXT.CUSTOMER_OVERDUE_NOTICE: {
        const [cust] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(customers)
          .where(eq(customers.customerId, recordId))
          .limit(1);
        return cust?.customerGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT: {
        const [payment] = await this.db
          .select({ partyId: paymentEntries.partyId })
          .from(paymentEntries)
          .where(eq(paymentEntries.paymentId, recordId))
          .limit(1);
        if (!payment?.partyId) {
          return null;
        }
        const [cust] = await this.db
          .select({ customerGroupId: customers.customerGroupId })
          .from(customers)
          .where(eq(customers.customerId, payment.partyId))
          .limit(1);
        return cust?.customerGroupId ?? null;
      }

      default:
        return null;
    }
  }

  private async resolveSupplierGroupId(
    contextSlug: string,
    recordId: string,
  ): Promise<string | null> {
    switch (contextSlug) {
      case DATA_SOURCE_CONTEXT.PURCHASE_ORDER: {
        const [row] = await this.db
          .select({ supplierGroupId: suppliers.supplierGroupId })
          .from(purchaseOrders)
          .innerJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
          .where(eq(purchaseOrders.purchaseOrderId, recordId))
          .limit(1);
        return row?.supplierGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.PURCHASE_RETURN: {
        const [row] = await this.db
          .select({ supplierGroupId: suppliers.supplierGroupId })
          .from(purchaseOrderReturns)
          .innerJoin(
            purchaseOrders,
            eq(
              purchaseOrderReturns.purchaseOrderId,
              purchaseOrders.purchaseOrderId,
            ),
          )
          .innerJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
          .where(eq(purchaseOrderReturns.returnId, recordId))
          .limit(1);
        return row?.supplierGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.PURCHASE_DEBIT_NOTE: {
        const [row] = await this.db
          .select({ supplierGroupId: suppliers.supplierGroupId })
          .from(purchaseDebitNotes)
          .innerJoin(
            suppliers,
            eq(purchaseDebitNotes.vendorId, suppliers.vendorId),
          )
          .where(eq(purchaseDebitNotes.debitNoteId, recordId))
          .limit(1);
        return row?.supplierGroupId ?? null;
      }

      case DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE: {
        const [payment] = await this.db
          .select({ partyId: paymentEntries.partyId })
          .from(paymentEntries)
          .where(eq(paymentEntries.paymentId, recordId))
          .limit(1);
        if (!payment?.partyId) {
          return null;
        }
        const [sup] = await this.db
          .select({ supplierGroupId: suppliers.supplierGroupId })
          .from(suppliers)
          .where(eq(suppliers.vendorId, payment.partyId))
          .limit(1);
        return sup?.supplierGroupId ?? null;
      }

      default:
        return null;
    }
  }
}
