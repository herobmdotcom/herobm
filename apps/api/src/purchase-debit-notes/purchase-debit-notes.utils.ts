import {
  organizations,
  procurementEvents,
  products,
  purchaseDebitNoteLines,
  purchaseDebitNotes,
  purchaseDebitNoteShipments,
  purchaseOrderLineItems,
  purchaseOrders,
  suppliers,
} from '@herobm/db-schema';
import { NotFoundException } from '@nestjs/common';
import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';

export async function findOnePurchaseDebitNote(db: DrizzleDB, id: string) {
  const [dn] = await db
    .select({
      debitNoteId: purchaseDebitNotes.debitNoteId,
      debitNoteNumber: purchaseDebitNotes.debitNoteNumber,
      supplierReferenceNumber: purchaseDebitNotes.supplierReferenceNumber,
      returnId: purchaseDebitNotes.returnId,
      purchaseOrderId: purchaseDebitNotes.purchaseOrderId,
      vendorId: purchaseDebitNotes.vendorId,
      totalAmount: purchaseDebitNotes.totalAmount,
      taxAmount: purchaseDebitNotes.taxAmount,
      feeAmount: purchaseDebitNotes.feeAmount,
      outstandingAmount: purchaseDebitNotes.outstandingAmount,
      currencyCode: purchaseDebitNotes.currencyCode,
      stateCode: purchaseDebitNotes.stateCode,
      notes: purchaseDebitNotes.notes,
      metadata: purchaseDebitNotes.metadata,
      createdBy: purchaseDebitNotes.createdBy,
      createdOn: purchaseDebitNotes.createdOn,
      modifiedOn: purchaseDebitNotes.modifiedOn,
      orderNumber: purchaseOrders.orderNumber,
      vendorName: organizations.name,
    })
    .from(purchaseDebitNotes)
    .leftJoin(
      purchaseOrders,
      eq(purchaseDebitNotes.purchaseOrderId, purchaseOrders.purchaseOrderId),
    )
    .leftJoin(suppliers, eq(purchaseDebitNotes.vendorId, suppliers.vendorId))
    .leftJoin(
      organizations,
      eq(suppliers.organizationId, organizations.organizationId),
    )
    .where(eq(purchaseDebitNotes.debitNoteId, id))
    .limit(1);

  if (!dn) {
    throw new NotFoundException(`Debit Note '${id}' not found`);
  }

  const lines = await db
    .select({
      debitNoteLineId: purchaseDebitNoteLines.debitNoteLineId,
      debitNoteId: purchaseDebitNoteLines.debitNoteId,
      purchaseOrderLineId: purchaseDebitNoteLines.purchaseOrderLineId,
      quantityInvoiced: purchaseDebitNoteLines.quantityInvoiced,
      pricePerUnit: purchaseDebitNoteLines.pricePerUnit,
      amount: purchaseDebitNoteLines.amount,
      taxAmount: purchaseDebitNoteLines.taxAmount,
      description: purchaseDebitNoteLines.description,
      productDescription: sql<
        string | null
      >`COALESCE(${purchaseOrderLineItems.productDescription}, ${purchaseDebitNoteLines.description})`,
      productNumber: products.productNumber,
    })
    .from(purchaseDebitNoteLines)
    .leftJoin(
      purchaseOrderLineItems,
      eq(
        purchaseDebitNoteLines.purchaseOrderLineId,
        purchaseOrderLineItems.purchaseOrderLineId,
      ),
    )
    .leftJoin(
      products,
      eq(purchaseOrderLineItems.productId, products.productId),
    )
    .where(eq(purchaseDebitNoteLines.debitNoteId, id));

  const lineIds = lines.map((l) => l.debitNoteLineId);
  const allAllocations =
    lineIds.length > 0
      ? await db
          .select()
          .from(purchaseDebitNoteShipments)
          .where(inArray(purchaseDebitNoteShipments.debitNoteLineId, lineIds))
      : [];

  const allocationsByLineId = new Map<string, typeof allAllocations>();
  for (const alloc of allAllocations) {
    const list = allocationsByLineId.get(alloc.debitNoteLineId) || [];
    list.push(alloc);
    allocationsByLineId.set(alloc.debitNoteLineId, list);
  }

  const linesWithAllocations = lines.map((line) => ({
    ...line,
    shipmentAllocations: allocationsByLineId.get(line.debitNoteLineId) || [],
  }));

  const events = await db
    .select({
      eventId: procurementEvents.eventId,
      eventType: procurementEvents.eventType,
      payload: procurementEvents.payload,
      actor: procurementEvents.actor,
      createdOn: procurementEvents.createdOn,
    })
    .from(procurementEvents)
    .where(
      or(
        eq(procurementEvents.entityId, id),
        sql`${procurementEvents.payload}->>'debitNoteId' = ${id}`,
        sql`${procurementEvents.payload}->>'debitNoteNumber' = ${dn.debitNoteNumber}`,
      ),
    )
    .orderBy(desc(procurementEvents.createdOn));

  return { ...dn, lines: linesWithAllocations, events };
}
