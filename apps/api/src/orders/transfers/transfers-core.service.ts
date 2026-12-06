import {
  bins,
  products as coreProducts,
  locations,
  projects,
  transferOrderLines,
  transferOrderReceiptLines,
  transferOrderReceipts,
  transferOrders,
  transferOrderShipmentLines,
  transferOrderShipments,
  warehouseEvents,
} from '@herobm/db-schema';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { EntityType } from '../../common/event-types';
import {
  assertValidCursorNumber,
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../../common/pagination';
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { DRIZZLE } from '../../drizzle/drizzle.module';
import { TransferPaginationQuery } from './dto';

@Injectable()
export class TransfersCoreService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  async generateTransferNumber(tx: DrizzleDB): Promise<string> {
    const prefix = `TO-${new Date().toISOString().split('T')[0].replace(/-/g, '')}-`;
    const lastOrder = await tx
      .select({ orderNumber: transferOrders.orderNumber })
      .from(transferOrders)
      .where(sql`${transferOrders.orderNumber} LIKE ${prefix + '%'}`)
      .orderBy(desc(transferOrders.orderNumber))
      .limit(1);

    let nextNum = 1;
    if (lastOrder.length > 0) {
      const parts = lastOrder[0].orderNumber.split('-');
      nextNum = parseInt(parts[2], 10) + 1;
    }
    return `${prefix}${String(nextNum).padStart(3, '0')}`;
  }

  async generateShipmentNumber(tx: DrizzleDB): Promise<string> {
    const shipmentPrefix = `TSH-${new Date().toISOString().split('T')[0].replace(/-/g, '')}-`;
    const lastShipment = await tx
      .select({ shipmentNumber: transferOrderShipments.shipmentNumber })
      .from(transferOrderShipments)
      .where(
        sql`${transferOrderShipments.shipmentNumber} LIKE ${shipmentPrefix + '%'}`,
      )
      .orderBy(desc(transferOrderShipments.shipmentNumber))
      .limit(1);

    let nextNum = 1;
    if (lastShipment.length > 0) {
      const parts = lastShipment[0].shipmentNumber.split('-');
      nextNum = parseInt(parts[2], 10) + 1;
    }
    return `${shipmentPrefix}${String(nextNum).padStart(3, '0')}`;
  }

  async generateReceiptNumber(tx: DrizzleDB): Promise<string> {
    const receiptPrefix = `TRC-${new Date().toISOString().split('T')[0].replace(/-/g, '')}-`;
    const lastReceipt = await tx
      .select({ receiptNumber: transferOrderReceipts.receiptNumber })
      .from(transferOrderReceipts)
      .where(
        sql`${transferOrderReceipts.receiptNumber} LIKE ${receiptPrefix + '%'}`,
      )
      .orderBy(desc(transferOrderReceipts.receiptNumber))
      .limit(1);

    let nextNum = 1;
    if (lastReceipt.length > 0) {
      const parts = lastReceipt[0].receiptNumber.split('-');
      nextNum = parseInt(parts[2], 10) + 1;
    }
    return `${receiptPrefix}${String(nextNum).padStart(3, '0')}`;
  }

  async findAll(query?: TransferPaginationQuery) {
    const { limit, cursor, direction, searchTerm, states } =
      parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      score: assertValidCursorNumber,
      createdOn: assertValidIsoTimestamp,
      id: assertValidUuid,
    });

    const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
    const scoreSql = searchTerm
      ? sql<number>`
          CASE 
            WHEN ${transferOrders.orderNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${transferOrders.orderNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${transferOrders.notes} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${transferOrders.notes} ILIKE ${rawSearchTerm + '%'} THEN 2
            ELSE 1
          END
        `
      : sql<number>`0::int`;

    const conditions = [];

    if (searchTerm) {
      conditions.push(
        or(
          ilike(transferOrders.orderNumber, `%${rawSearchTerm}%`),
          ilike(transferOrders.notes, `%${rawSearchTerm}%`),
        ),
      );
    }

    if (states && states.length > 0) {
      if (states.length === 1) {
        conditions.push(eq(transferOrders.stateCode, states[0]));
      } else {
        conditions.push(inArray(transferOrders.stateCode, states));
      }
    }

    if (query?.destinationLocationId) {
      conditions.push(
        eq(transferOrders.destinationLocationId, query.destinationLocationId),
      );
    }

    if (query?.hasPendingReceipt) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM ${transferOrderLines} tol 
          WHERE tol.transfer_order_id = ${transferOrders.transferOrderId} 
            AND CAST(COALESCE(tol.quantity_shipped, '0') AS NUMERIC) > CAST(COALESCE(tol.quantity_received, '0') AS NUMERIC)
        )`,
      );
    }

    if (query?.projectId) {
      conditions.push(eq(transferOrders.projectId, query.projectId));
    }

    const destLoc = alias(locations, 'destLoc');
    const sourceLoc = alias(locations, 'sourceLoc');
    const stagingBin = alias(bins, 'stagingBin');

    let qb = this.db
      .select({
        id: transferOrders.transferOrderId,
        transferOrderId: transferOrders.transferOrderId,
        orderNumber: transferOrders.orderNumber,
        stateCode: transferOrders.stateCode,
        sourceLocationId: transferOrders.sourceLocationId,
        sourceLocationName: sourceLoc.name,
        destinationLocationId: transferOrders.destinationLocationId,
        destinationLocationName: destLoc.name,
        projectId: transferOrders.projectId,
        projectTaskId: transferOrders.projectTaskId,
        isProjectReturn: transferOrders.isProjectReturn,
        projectNumber: projects.projectNumber,
        projectName: projects.name,
        stagingBinId: projects.stagingBinId,
        stagingBinNumber: stagingBin.binNumber,
        sourceBinId: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN ${projects.stagingBinId} ELSE NULL END`,
        sourceBinNumber: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN ${stagingBin.binNumber} ELSE NULL END`,
        destinationBinId: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN NULL ELSE ${projects.stagingBinId} END`,
        destinationBinNumber: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN NULL ELSE ${stagingBin.binNumber} END`,
        createdBy: transferOrders.createdBy,
        createdOn: transferOrders.createdOn,
        createdOnCursor: sql<string>`to_char(${transferOrders.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        notes: transferOrders.notes,
        shippingNotes: transferOrders.shippingNotes,
        score: scoreSql,
      })
      .from(transferOrders)
      .leftJoin(
        sourceLoc,
        eq(transferOrders.sourceLocationId, sourceLoc.locationId),
      )
      .leftJoin(
        destLoc,
        eq(transferOrders.destinationLocationId, destLoc.locationId),
      )
      .leftJoin(projects, eq(transferOrders.projectId, projects.projectId))
      .leftJoin(stagingBin, eq(projects.stagingBinId, stagingBin.binId))
      .$dynamic();

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    if (whereClause) {
      qb = qb.where(whereClause);
    }

    const { data, nextCursor, prevCursor } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction: direction,
      applyWhere: (q, c, dir) => {
        const cDate = c.createdOn;
        if (dir === 'next') {
          const cursorCond = or(
            sql`${scoreSql} < ${c.score}`,
            and(
              eq(scoreSql, c.score),
              sql`${transferOrders.createdOn} < ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              eq(transferOrders.createdOn, sql`${cDate}::timestamptz`),
              sql`${transferOrders.transferOrderId} < ${c.id}`,
            ),
          );
          return q.where(
            whereClause ? and(whereClause, cursorCond) : cursorCond,
          );
        } else {
          const cursorCond = or(
            sql`${scoreSql} > ${c.score}`,
            and(
              eq(scoreSql, c.score),
              sql`${transferOrders.createdOn} > ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              eq(transferOrders.createdOn, sql`${cDate}::timestamptz`),
              sql`${transferOrders.transferOrderId} > ${c.id}`,
            ),
          );
          return q.where(
            whereClause ? and(whereClause, cursorCond) : cursorCond,
          );
        }
      },
      applyOrderBy: (q, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return q.orderBy(
          orderFn(scoreSql),
          orderFn(transferOrders.createdOn),
          orderFn(transferOrders.transferOrderId),
        );
      },
      encodeRow: (row) => ({
        score: Number(row.score) || 0,
        createdOn:
          row.createdOnCursor ?? (row.createdOn || new Date()).toISOString(),
        id: row.id,
      }),
    });

    let countQb = this.db
      .select({ count: sql<number>`count(*)` })
      .from(transferOrders)
      .$dynamic();

    if (conditions.length > 0) {
      countQb = countQb.where(and(...conditions));
    }

    const [{ count }] = await countQb;

    const orderIds = data.map((d) => d.transferOrderId);
    const linesMap = new Map<
      string,
      Array<{
        id: string;
        transferOrderLineId: string;
        productId: string;
        productNumber: string | null;
        productDescription: string | null;
        quantity: string;
        quantityShipped: string | null;
        quantityReceived: string | null;
        quantityPutaway?: string | null;
        projectTaskId: string | null;
      }>
    >();

    if (orderIds.length > 0) {
      const allLines = await this.db
        .select({
          id: transferOrderLines.transferOrderLineId,
          transferOrderLineId: transferOrderLines.transferOrderLineId,
          transferOrderId: transferOrderLines.transferOrderId,
          productId: transferOrderLines.productId,
          productNumber: coreProducts.productNumber,
          productDescription: coreProducts.name,
          quantity: transferOrderLines.quantity,
          quantityShipped: transferOrderLines.quantityShipped,
          quantityReceived: transferOrderLines.quantityReceived,
          projectTaskId: transferOrderLines.projectTaskId,
        })
        .from(transferOrderLines)
        .innerJoin(
          coreProducts,
          eq(transferOrderLines.productId, coreProducts.productId),
        )
        .where(inArray(transferOrderLines.transferOrderId, orderIds));

      const lineIds = allLines.map((l) => l.transferOrderLineId);
      const putawayMap = new Map<string, number>();
      if (lineIds.length > 0) {
        const putawayRows = await this.db
          .select({
            transferOrderLineId: transferOrderReceiptLines.transferOrderLineId,
            putawayQty:
              sql<number>`COALESCE(SUM(CASE WHEN ${transferOrderReceiptLines.putawayStatus} = 'completed' THEN ${transferOrderReceiptLines.quantity}::numeric ELSE 0 END), 0)`.mapWith(
                Number,
              ),
          })
          .from(transferOrderReceiptLines)
          .where(
            inArray(transferOrderReceiptLines.transferOrderLineId, lineIds),
          )
          .groupBy(transferOrderReceiptLines.transferOrderLineId);

        for (const pr of putawayRows) {
          putawayMap.set(pr.transferOrderLineId, pr.putawayQty);
        }
      }

      for (const line of allLines) {
        if (!linesMap.has(line.transferOrderId)) {
          linesMap.set(line.transferOrderId, []);
        }
        linesMap.get(line.transferOrderId)!.push({
          id: line.id,
          transferOrderLineId: line.transferOrderLineId,
          productId: line.productId,
          productNumber: line.productNumber,
          productDescription: line.productDescription,
          quantity: line.quantity,
          quantityShipped: line.quantityShipped,
          quantityReceived: line.quantityReceived,
          quantityPutaway: String(
            putawayMap.get(line.transferOrderLineId) || 0,
          ),
          projectTaskId: line.projectTaskId,
        });
      }
    }

    const enrichedData = data.map(({ createdOnCursor: _c, ...row }) => ({
      ...row,
      lines: linesMap.get(row.transferOrderId) || [],
    }));

    return {
      data: enrichedData,
      limit,
      total: Number(count),
      nextCursor,
      prevCursor,
    };
  }

  async findShipments(transferOrderId: string) {
    const data = await this.db
      .select({
        shipmentId: transferOrderShipments.shipmentId,
        shipmentNumber: transferOrderShipments.shipmentNumber,
        stateCode: transferOrderShipments.stateCode,
        notes: sql<string | null>`NULL`,
        trackingNumber: transferOrderShipments.trackingNumber,
        createdOn: transferOrderShipments.createdOn,
        createdBy: transferOrderShipments.shippedBy,
      })
      .from(transferOrderShipments)
      .where(eq(transferOrderShipments.transferOrderId, transferOrderId))
      .orderBy(desc(transferOrderShipments.createdOn));

    if (data.length === 0) return [];

    const shipmentIds = data.map((s) => s.shipmentId);

    const linesData = await this.db
      .select({
        shipmentLineId: transferOrderShipmentLines.shipmentLineId,
        shipmentId: transferOrderShipmentLines.shipmentId,
        salesOrderLineId: transferOrderShipmentLines.transferOrderLineId,
        quantityShipped: transferOrderShipmentLines.quantity,
      })
      .from(transferOrderShipmentLines)
      .where(
        sql`${transferOrderShipmentLines.shipmentId} IN (${sql.join(
          shipmentIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );

    const linesMap = new Map<string, typeof linesData>();
    for (const line of linesData) {
      if (!linesMap.has(line.shipmentId)) linesMap.set(line.shipmentId, []);
      linesMap.get(line.shipmentId)!.push(line);
    }

    return data.map((s) => ({
      ...s,
      lines: linesMap.get(s.shipmentId) || [],
    }));
  }

  async findOne(id: string) {
    const destLoc = alias(locations, 'destLoc');
    const sourceLoc = alias(locations, 'sourceLoc');
    const stagingBin = alias(bins, 'stagingBin');

    const [order] = await this.db
      .select({
        id: transferOrders.transferOrderId,
        transferOrderId: transferOrders.transferOrderId,
        orderNumber: transferOrders.orderNumber,
        stateCode: transferOrders.stateCode,
        sourceLocationId: transferOrders.sourceLocationId,
        sourceLocationName: sourceLoc.name,
        destinationLocationId: transferOrders.destinationLocationId,
        destinationLocationName: destLoc.name,
        projectId: transferOrders.projectId,
        projectTaskId: transferOrders.projectTaskId,
        isProjectReturn: transferOrders.isProjectReturn,
        projectNumber: projects.projectNumber,
        projectName: projects.name,
        stagingBinId: projects.stagingBinId,
        stagingBinNumber: stagingBin.binNumber,
        sourceBinId: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN ${projects.stagingBinId} ELSE NULL END`,
        sourceBinNumber: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN ${stagingBin.binNumber} ELSE NULL END`,
        destinationBinId: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN NULL ELSE ${projects.stagingBinId} END`,
        destinationBinNumber: sql<
          string | null
        >`CASE WHEN ${transferOrders.isProjectReturn} = true THEN NULL ELSE ${stagingBin.binNumber} END`,
        createdBy: transferOrders.createdBy,
        createdOn: transferOrders.createdOn,
        notes: transferOrders.notes,
        shippingNotes: transferOrders.shippingNotes,
      })
      .from(transferOrders)
      .leftJoin(
        sourceLoc,
        eq(transferOrders.sourceLocationId, sourceLoc.locationId),
      )
      .leftJoin(
        destLoc,
        eq(transferOrders.destinationLocationId, destLoc.locationId),
      )
      .leftJoin(projects, eq(transferOrders.projectId, projects.projectId))
      .leftJoin(stagingBin, eq(projects.stagingBinId, stagingBin.binId))
      .where(eq(transferOrders.transferOrderId, id));

    if (!order) {
      throw new NotFoundException('Transfer Order not found');
    }

    const lines = await this.db
      .select({
        id: transferOrderLines.transferOrderLineId,
        transferOrderLineId: transferOrderLines.transferOrderLineId,
        productId: transferOrderLines.productId,
        productNumber: coreProducts.productNumber,
        productDescription: coreProducts.name,
        quantity: transferOrderLines.quantity,
        quantityShipped: transferOrderLines.quantityShipped,
        quantityReceived: transferOrderLines.quantityReceived,
        projectTaskId: transferOrderLines.projectTaskId,
      })
      .from(transferOrderLines)
      .innerJoin(
        coreProducts,
        eq(transferOrderLines.productId, coreProducts.productId),
      )
      .where(eq(transferOrderLines.transferOrderId, id));

    const events = await this.db
      .select({
        eventId: warehouseEvents.eventId,
        eventType: warehouseEvents.eventType,
        payload: warehouseEvents.payload,
        actor: warehouseEvents.actor,
        createdOn: warehouseEvents.createdOn,
      })
      .from(warehouseEvents)
      .where(
        and(
          eq(warehouseEvents.entityType, EntityType.TRANSFER_ORDER),
          eq(warehouseEvents.entityId, id),
        ),
      )
      .orderBy(desc(warehouseEvents.createdOn));

    const lineIds = lines.map((l) => l.transferOrderLineId);
    const putawayMap = new Map<string, number>();
    if (lineIds.length > 0) {
      const putawayRows = await this.db
        .select({
          transferOrderLineId: transferOrderReceiptLines.transferOrderLineId,
          putawayQty:
            sql<number>`COALESCE(SUM(CASE WHEN ${transferOrderReceiptLines.putawayStatus} = 'completed' THEN ${transferOrderReceiptLines.quantity}::numeric ELSE 0 END), 0)`.mapWith(
              Number,
            ),
        })
        .from(transferOrderReceiptLines)
        .where(inArray(transferOrderReceiptLines.transferOrderLineId, lineIds))
        .groupBy(transferOrderReceiptLines.transferOrderLineId);

      for (const pr of putawayRows) {
        putawayMap.set(pr.transferOrderLineId, pr.putawayQty);
      }
    }

    const linesWithPutaway = lines.map((line) => ({
      ...line,
      quantityPutaway: String(putawayMap.get(line.transferOrderLineId) || 0),
    }));

    return { ...order, lines: linesWithPutaway, events };
  }

  async findEvents(transferOrderId: string) {
    const events = await this.db
      .select({
        eventId: warehouseEvents.eventId,
        eventType: warehouseEvents.eventType,
        payload: warehouseEvents.payload,
        actor: warehouseEvents.actor,
        createdOn: warehouseEvents.createdOn,
      })
      .from(warehouseEvents)
      .where(
        and(
          eq(warehouseEvents.entityType, EntityType.TRANSFER_ORDER),
          eq(warehouseEvents.entityId, transferOrderId),
        ),
      )
      .orderBy(desc(warehouseEvents.createdOn));

    return events;
  }
}
