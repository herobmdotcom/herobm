import {
  backorders,
  bins,
  customers as coreAccounts,
  products as coreProducts,
  locations,
  organizations,
  projects,
  purchaseOrders,
  salesOrderLineItems,
  salesOrders,
  salesOrderShipmentLines,
  salesOrderShipments,
  transferOrderLines,
  transferOrders,
  transferOrderShipmentLines,
  transferOrderShipments,
  warehouseEvents,
} from '@herobm/db-schema';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { EntityType } from '../../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../../common/pagination';
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { DRIZZLE } from '../../drizzle/drizzle.module';
import { GlService } from '../../gl/gl.service';
import { AppConfigService } from '../../settings/app-config.service';
import type { ShipmentListQueryDto } from '../dto';

import {
  getValidStates,
  SHIPMENT_TRANSITIONS as SHIPMENT_STATE_TRANSITIONS,
} from '@herobm/shared';
import { InventoryMovementService } from '../../inventory/inventory-movement.service';

const _VALID_SHIPMENT_STATES = getValidStates(SHIPMENT_STATE_TRANSITIONS);

// ============================================================================
// DTOs
// ============================================================================

// DTOs imported from ./dto

// ============================================================================
// Service
// ============================================================================

@Injectable()
export class ShipmentsCoreService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly appConfig: AppConfigService,
    private readonly glService: GlService,
    private readonly inventoryMovementService: InventoryMovementService,
  ) {}

  private readonly logger = new Logger(ShipmentsCoreService.name);

  // -------------------------------------------------------------------------
  // Number generation
  // -------------------------------------------------------------------------

  async generateShipmentNumber(tx?: DrizzleDB): Promise<string> {
    const db = tx || this.db;
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const prefix = `SHP-${today}-`;

    const result = await db
      .select({ shipmentNumber: salesOrderShipments.shipmentNumber })
      .from(salesOrderShipments)
      .where(sql`${salesOrderShipments.shipmentNumber} LIKE ${prefix + '%'}`)
      .orderBy(sql`${salesOrderShipments.shipmentNumber} DESC`)
      .limit(1);

    const seq =
      result.length > 0
        ? parseInt(result[0].shipmentNumber.replace(prefix, ''), 10) + 1
        : 1;

    return `${prefix}${String(seq).padStart(4, '0')}`;
  }

  // -------------------------------------------------------------------------
  // CRUD
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // Read operations
  // -------------------------------------------------------------------------

  async findOne(shipmentId: string) {
    const rows = await this.db
      .select({
        shipmentId: salesOrderShipments.shipmentId,
        shipmentNumber: salesOrderShipments.shipmentNumber,
        salesOrderId: salesOrderShipments.salesOrderId,
        orderNumber: salesOrders.orderNumber,
        customerId: salesOrders.customerId,
        customerName: organizations.name,
        stateCode: salesOrderShipments.stateCode,
        notes: salesOrderShipments.notes,
        trackingNumber: salesOrderShipments.trackingNumber,
        createdBy: salesOrderShipments.createdBy,
        createdOn: salesOrderShipments.createdOn,
        modifiedOn: salesOrderShipments.modifiedOn,
        deliveryCompanyName: sql<
          string | null
        >`COALESCE(${salesOrders.deliveryCompanyName}, ${organizations.name})`,
        deliveryName: salesOrders.deliveryName,
        deliveryPhone: salesOrders.deliveryPhone,
        deliveryAddressLine1: salesOrders.deliveryAddressLine1,
        deliveryAddressLine2: salesOrders.deliveryAddressLine2,
        deliveryCity: salesOrders.deliveryCity,
        deliveryState: salesOrders.deliveryState,
        deliveryPostalCode: salesOrders.deliveryPostalCode,
        deliveryCountry: salesOrders.deliveryCountry,
        shippingNotes: salesOrderShipments.shippingNotes,
      })
      .from(salesOrderShipments)
      .innerJoin(
        salesOrders,
        eq(salesOrderShipments.salesOrderId, salesOrders.salesOrderId),
      )
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .where(eq(salesOrderShipments.shipmentId, shipmentId))
      .limit(1);

    if (rows.length === 0) {
      // Try fetching as a Transfer Order Shipment instead
      const stagingBin = alias(bins, 'stagingBin');
      const transferRows = await this.db
        .select({
          shipmentId: transferOrderShipments.shipmentId,
          shipmentNumber: transferOrderShipments.shipmentNumber,
          salesOrderId: transferOrderShipments.transferOrderId,
          orderNumber: transferOrders.orderNumber,
          customerId: locations.locationId,
          customerName: locations.name,
          stateCode: transferOrderShipments.stateCode,
          notes: transferOrders.notes,
          trackingNumber: transferOrderShipments.trackingNumber,
          createdBy: transferOrderShipments.shippedBy,
          createdOn: transferOrderShipments.createdOn,
          modifiedOn: transferOrderShipments.shippedOn,
          deliveryCompanyName: sql<string | null>`NULL`,
          deliveryName: locations.name,
          deliveryPhone: sql<string | null>`NULL`,
          deliveryAddressLine1: locations.addressLine1,
          deliveryAddressLine2: sql<string | null>`NULL`,
          deliveryCity: locations.city,
          deliveryState: locations.stateOrProvince,
          deliveryPostalCode: locations.postalCode,
          deliveryCountry: locations.country,
          shippingNotes: transferOrderShipments.shippingNotes,
          sourceLocationId: transferOrders.sourceLocationId,
          destinationLocationId: transferOrders.destinationLocationId,
          isSameSite: sql<boolean>`CASE WHEN ${transferOrders.sourceLocationId} = ${transferOrders.destinationLocationId} THEN true ELSE false END`,
          projectId: transferOrders.projectId,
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
        })
        .from(transferOrderShipments)
        .innerJoin(
          transferOrders,
          eq(
            transferOrderShipments.transferOrderId,
            transferOrders.transferOrderId,
          ),
        )
        .leftJoin(
          locations,
          eq(transferOrders.destinationLocationId, locations.locationId),
        )
        .leftJoin(projects, eq(transferOrders.projectId, projects.projectId))
        .leftJoin(stagingBin, eq(projects.stagingBinId, stagingBin.binId))
        .where(eq(transferOrderShipments.shipmentId, shipmentId))
        .limit(1);

      if (transferRows.length === 0) {
        throw new NotFoundException(`Shipment '${shipmentId}' not found`);
      }

      const shipment = transferRows[0];

      const lines = await this.db
        .select({
          shipmentLineId: transferOrderShipmentLines.shipmentLineId,
          salesOrderLineId: transferOrderShipmentLines.transferOrderLineId,
          quantityShipped: transferOrderShipmentLines.quantity,
          productId: transferOrderLines.productId,
          productNumber: coreProducts.productNumber,
          productDescription: coreProducts.name,
          orderNumber: transferOrders.orderNumber,
        })
        .from(transferOrderShipmentLines)
        .innerJoin(
          transferOrderLines,
          eq(
            transferOrderShipmentLines.transferOrderLineId,
            transferOrderLines.transferOrderLineId,
          ),
        )
        .innerJoin(
          transferOrders,
          eq(
            transferOrderLines.transferOrderId,
            transferOrders.transferOrderId,
          ),
        )
        .leftJoin(
          coreProducts,
          eq(transferOrderLines.productId, coreProducts.productId),
        )
        .where(eq(transferOrderShipmentLines.shipmentId, shipmentId));

      const events = await this.db
        .select({
          eventId: warehouseEvents.eventId,
          entityType: warehouseEvents.entityType,
          entityId: warehouseEvents.entityId,
          eventType: warehouseEvents.eventType,
          payload: warehouseEvents.payload,
          actor: warehouseEvents.actor,
          createdOn: warehouseEvents.createdOn,
        })
        .from(warehouseEvents)
        .where(
          and(
            eq(warehouseEvents.entityType, EntityType.SHIPMENT),
            eq(warehouseEvents.entityId, shipmentId),
          ),
        )
        .orderBy(desc(warehouseEvents.createdOn));

      return { ...shipment, lines, events };
    }

    const shipment = rows[0];

    const lines = await this.db
      .select({
        shipmentLineId: salesOrderShipmentLines.shipmentLineId,
        salesOrderLineId: salesOrderShipmentLines.salesOrderLineId,
        quantityShipped: salesOrderShipmentLines.quantityShipped,
        productId: salesOrderLineItems.productId,
        productNumber: coreProducts.productNumber,
        productDescription: salesOrderLineItems.productDescription,
        orderNumber: salesOrders.orderNumber,
      })
      .from(salesOrderShipmentLines)
      .innerJoin(
        salesOrderLineItems,
        eq(
          salesOrderShipmentLines.salesOrderLineId,
          salesOrderLineItems.salesOrderLineId,
        ),
      )
      .innerJoin(
        salesOrders,
        eq(salesOrderLineItems.salesOrderId, salesOrders.salesOrderId),
      )
      .leftJoin(
        coreProducts,
        eq(salesOrderLineItems.productId, coreProducts.productId),
      )
      .where(eq(salesOrderShipmentLines.shipmentId, shipmentId));

    const events = await this.db
      .select({
        eventId: warehouseEvents.eventId,
        entityType: warehouseEvents.entityType,
        entityId: warehouseEvents.entityId,
        eventType: warehouseEvents.eventType,
        payload: warehouseEvents.payload,
        actor: warehouseEvents.actor,
        createdOn: warehouseEvents.createdOn,
      })
      .from(warehouseEvents)
      .where(
        and(
          eq(warehouseEvents.entityType, EntityType.SHIPMENT),
          eq(warehouseEvents.entityId, shipmentId),
        ),
      )
      .orderBy(desc(warehouseEvents.createdOn));

    return { ...shipment, lines, events };
  }

  async findByOrder(salesOrderId: string) {
    const shipments = await this.db
      .select()
      .from(salesOrderShipments)
      .where(eq(salesOrderShipments.salesOrderId, salesOrderId))
      .orderBy(desc(salesOrderShipments.createdOn));

    const shipmentIds = shipments.map((s) => s.shipmentId);
    const allLines =
      shipmentIds.length > 0
        ? await this.db
            .select({
              shipmentId: salesOrderShipmentLines.shipmentId,
              shipmentLineId: salesOrderShipmentLines.shipmentLineId,
              salesOrderLineId: salesOrderShipmentLines.salesOrderLineId,
              quantityShipped: salesOrderShipmentLines.quantityShipped,
              productId: salesOrderLineItems.productId,
              productNumber: coreProducts.productNumber,
            })
            .from(salesOrderShipmentLines)
            .innerJoin(
              salesOrderLineItems,
              eq(
                salesOrderShipmentLines.salesOrderLineId,
                salesOrderLineItems.salesOrderLineId,
              ),
            )
            .leftJoin(
              coreProducts,
              eq(salesOrderLineItems.productId, coreProducts.productId),
            )
            .where(inArray(salesOrderShipmentLines.shipmentId, shipmentIds))
        : [];

    const linesByShipmentId = new Map<string, typeof allLines>();
    for (const l of allLines) {
      const list = linesByShipmentId.get(l.shipmentId) || [];
      list.push(l);
      linesByShipmentId.set(l.shipmentId, list);
    }

    return shipments.map((shipment) => ({
      ...shipment,
      lines: linesByShipmentId.get(shipment.shipmentId) || [],
    }));
  }

  /**
   * Fetch a flattened, global list of Sales Order Shipments.
   * Useful for the "All Shipments" page.
   */
  async findAll(query: ShipmentListQueryDto = {}) {
    const { limit, cursor, direction, searchTerm, states } =
      parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      createdOn: assertValidIsoTimestamp,
      shipmentId: assertValidUuid,
    });
    const conditions: SQL[] = [];

    const effectiveDays = query.days === undefined ? 30 : query.days;
    if (String(effectiveDays).toLowerCase() === 'mtd') {
      conditions.push(
        sql`date_trunc('month', ${salesOrderShipments.createdOn}) = date_trunc('month', CURRENT_DATE)`,
      );
    } else if (
      String(effectiveDays).toLowerCase() !== 'all' &&
      Number(effectiveDays) > 0
    ) {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - Number(effectiveDays));
      conditions.push(gte(salesOrderShipments.createdOn, cutoffDate));
    }

    if (query.salesOrderId) {
      conditions.push(eq(salesOrderShipments.salesOrderId, query.salesOrderId));
    }

    if (states && states.length > 0) {
      conditions.push(
        inArray(
          salesOrderShipments.stateCode,
          states as (typeof salesOrderShipments.$inferSelect.stateCode)[],
        ),
      );
    }

    if (searchTerm) {
      const rawSearch = searchTerm.replace(/^%+|%+$/g, '');
      const pattern = `%${rawSearch}%`;
      conditions.push(
        or(
          ilike(salesOrderShipments.shipmentNumber, pattern),
          ilike(salesOrders.orderNumber, pattern),
          ilike(organizations.name, pattern),
          ilike(salesOrderShipments.trackingNumber, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let qb = this.db
      .select({
        shipmentId: salesOrderShipments.shipmentId,
        shipmentNumber: salesOrderShipments.shipmentNumber,
        salesOrderId: salesOrderShipments.salesOrderId,
        orderNumber: salesOrders.orderNumber,
        customerId: salesOrders.customerId,
        customerName: organizations.name,
        stateCode: salesOrderShipments.stateCode,
        createdOn: salesOrderShipments.createdOn,
        createdOnCursor: sql<string>`to_char(${salesOrderShipments.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        notes: salesOrderShipments.notes,
        trackingNumber: salesOrderShipments.trackingNumber,
      })
      .from(salesOrderShipments)
      .innerJoin(
        salesOrders,
        eq(salesOrderShipments.salesOrderId, salesOrders.salesOrderId),
      )
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .$dynamic();

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    let countQb = this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(salesOrderShipments)
      .innerJoin(
        salesOrders,
        eq(salesOrderShipments.salesOrderId, salesOrders.salesOrderId),
      )
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .$dynamic();
    if (whereClause) {
      countQb = countQb.where(whereClause);
    }
    const [{ count }] = await countQb;
    const total = Number(count || 0);

    const { data, nextCursor, prevCursor } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const cursorTs = sql`${c.createdOn}::timestamptz`;
        const cursorCond =
          dir === 'next'
            ? or(
                sql`${salesOrderShipments.createdOn} < ${cursorTs}`,
                and(
                  sql`${salesOrderShipments.createdOn} = ${cursorTs}`,
                  sql`${salesOrderShipments.shipmentId} < ${c.shipmentId}`,
                ),
              )
            : or(
                sql`${salesOrderShipments.createdOn} > ${cursorTs}`,
                and(
                  sql`${salesOrderShipments.createdOn} = ${cursorTs}`,
                  sql`${salesOrderShipments.shipmentId} > ${c.shipmentId}`,
                ),
              );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return q.orderBy(
          orderFn(salesOrderShipments.createdOn),
          orderFn(salesOrderShipments.shipmentId),
        );
      },
      encodeRow: (row) => ({
        createdOn: row.createdOnCursor,
        shipmentId: row.shipmentId,
      }),
    });

    if (data.length === 0) {
      return { data: [], limit, total, nextCursor, prevCursor };
    }

    const shipmentIds = data.map((s) => s.shipmentId);

    // Fetch PO mappings for these shipments via backorder allocations
    const poLinks = await this.db
      .select({
        shipmentId: salesOrderShipmentLines.shipmentId,
        poNumber: purchaseOrders.orderNumber,
      })
      .from(salesOrderShipmentLines)
      .innerJoin(
        backorders,
        eq(
          salesOrderShipmentLines.salesOrderLineId,
          backorders.salesOrderLineId,
        ),
      )
      .innerJoin(
        purchaseOrders,
        eq(backorders.purchaseOrderId, purchaseOrders.purchaseOrderId),
      )
      .where(
        sql`${salesOrderShipmentLines.shipmentId} IN (${sql.join(
          shipmentIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );

    const poMap = new Map<string, Set<string>>();
    for (const link of poLinks) {
      if (!poMap.has(link.shipmentId)) poMap.set(link.shipmentId, new Set());
      if (link.poNumber) poMap.get(link.shipmentId)!.add(link.poNumber);
    }

    return {
      data: data.map(({ createdOnCursor: _c, ...s }) => ({
        ...s,
        purchaseOrders: Array.from(poMap.get(s.shipmentId) || []),
      })),
      limit,
      total,
      nextCursor,
      prevCursor,
    };
  }
}
