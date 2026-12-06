import {
  suppliers as coreSuppliers,
  locations,
  organizations,
  procurementEvents,
  products,
  productSuppliers,
  productUoms,
  purchaseInvoiceLines,
  purchaseOrderLineItems,
  purchaseOrders,
} from '@herobm/db-schema';
import { PURCHASE_ORDER_STATE, type PurchaseOrderState } from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  assertValidCursorNumber,
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import { PurchaseOrderListQueryDto } from './dto';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

export interface UnifiedPurchaseOrderRow {
  id: string;
  orderNumber: string;
  name: string;
  vendorName: string;
  referenceNumber: string;
  stateCode: string;

  createdBy: string;
  createdOn: string | null;
  expectedDate?: string | null;
  totalPrice: string | null;
  currencyCode: string | null;

  productQuantity?: string | null;
  productQuantityReceived?: string | null;
  productUnitPrice?: string | null;
  productLineTotal?: string | null;
  productDiscountPercentage?: string | null;
}

@Injectable()
export class PurchaseOrdersQueryService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  async findAll(query?: PurchaseOrderListQueryDto) {
    const {
      limit,
      cursor,
      direction,
      searchTerm,
      includeArchived,
      days,
      states,
      supplierId,
      productId,
    } = parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      score: assertValidCursorNumber,
      createdOn: assertValidIsoTimestamp,
      id: assertValidUuid,
    });

    const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
    const scoreSql = searchTerm
      ? sql<number>`
          CASE 
            WHEN ${purchaseOrders.orderNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${purchaseOrders.orderNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${purchaseOrders.name} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${purchaseOrders.name} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${organizations.name} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${organizations.name} ILIKE ${rawSearchTerm + '%'} THEN 2
            ELSE 1
          END
        `
      : sql<number>`0::int`;

    const conditions = [];

    if (searchTerm) {
      conditions.push(
        or(
          ilike(purchaseOrders.orderNumber, `%${rawSearchTerm}%`),
          ilike(purchaseOrders.name, `%${rawSearchTerm}%`),
          ilike(organizations.name, `%${rawSearchTerm}%`),
        ),
      );
    }

    if (!includeArchived) {
      conditions.push(
        sql`${purchaseOrders.stateCode} != ${PURCHASE_ORDER_STATE.ARCHIVED}`,
      );
    }

    if (String(days).toLowerCase() === 'mtd') {
      conditions.push(
        sql`${purchaseOrders.createdOn} >= DATE_TRUNC('month', NOW())`,
      );
    } else if (Number(days) > 0) {
      conditions.push(
        sql`${purchaseOrders.createdOn} >= NOW() - INTERVAL '1 day' * ${Number(days)}`,
      );
    }

    if (states && states.length > 0) {
      if (states.length === 1) {
        conditions.push(
          eq(purchaseOrders.stateCode, states[0] as PurchaseOrderState),
        );
      } else {
        conditions.push(
          inArray(purchaseOrders.stateCode, states as PurchaseOrderState[]),
        );
      }
    }

    if (supplierId) {
      conditions.push(eq(purchaseOrders.vendorId, supplierId));
    }

    if (productId) {
      conditions.push(
        inArray(
          purchaseOrders.purchaseOrderId,
          this.db
            .select({ purchaseOrderId: purchaseOrderLineItems.purchaseOrderId })
            .from(purchaseOrderLineItems)
            .where(eq(purchaseOrderLineItems.productId, productId)),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Count total
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(purchaseOrders)
      .leftJoin(
        coreSuppliers,
        eq(purchaseOrders.vendorId, coreSuppliers.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(whereClause);

    // --- App orders ---
    let appQuery = this.db
      .select({
        id: purchaseOrders.purchaseOrderId,
        orderNumber: purchaseOrders.orderNumber,
        name: purchaseOrders.name,
        vendorName: organizations.name,
        referenceNumber: purchaseOrders.referenceNumber,
        stateCode: purchaseOrders.stateCode,
        source: sql<string>`'app'`.as('source'),
        createdBy: purchaseOrders.createdBy,
        createdOn: purchaseOrders.createdOn,
        createdOnCursor: sql<string>`to_char(COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        expectedDate: purchaseOrders.expectedDate,
        currencyCode: purchaseOrders.currencyCode,
        score: scoreSql,
      })
      .from(purchaseOrders)
      .leftJoin(
        coreSuppliers,
        eq(purchaseOrders.vendorId, coreSuppliers.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .$dynamic();

    if (whereClause) {
      appQuery = appQuery.where(whereClause);
    }

    const {
      data: appRows,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
      qb: appQuery,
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
              sql`COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) < ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              sql`COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) = ${cDate}::timestamptz`,
              sql`${purchaseOrders.purchaseOrderId} < ${c.id}`,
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
              sql`COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) > ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              sql`COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) = ${cDate}::timestamptz`,
              sql`${purchaseOrders.purchaseOrderId} > ${c.id}`,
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
          orderFn(
            sql`COALESCE(${purchaseOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz)`,
          ),
          orderFn(purchaseOrders.purchaseOrderId),
        );
      },
      encodeRow: (row) => ({
        score: Number(row.score) || 0,
        createdOn:
          row.createdOnCursor ??
          (row.createdOn
            ? row.createdOn.toISOString()
            : '1970-01-01T00:00:00.000000Z'),
        id: row.id,
      }),
    });

    // --- Aggregate line totals per app order ---
    const appTotalMap = new Map<string, string>();
    const appProductQtyMap = new Map<string, string>();
    const appProductReceivedMap = new Map<string, string>();
    const appProductUnitPriceMap = new Map<string, string>();
    const appProductLineTotalMap = new Map<string, string>();
    const appProductDiscountMap = new Map<string, string>();

    const appOrderIds = appRows.map((r) => r.id);
    if (appOrderIds.length > 0) {
      const totals = await this.db
        .select({
          purchaseOrderId: purchaseOrderLineItems.purchaseOrderId,
          total: sql<string>`COALESCE(SUM(${purchaseOrderLineItems.totalAmount}::numeric), 0)::text`,
        })
        .from(purchaseOrderLineItems)
        .where(inArray(purchaseOrderLineItems.purchaseOrderId, appOrderIds))
        .groupBy(purchaseOrderLineItems.purchaseOrderId);

      for (const row of totals) {
        appTotalMap.set(row.purchaseOrderId, row.total);
      }

      if (productId) {
        const productQtys = await this.db
          .select({
            purchaseOrderId: purchaseOrderLineItems.purchaseOrderId,
            qty: sql<string>`COALESCE(SUM(${purchaseOrderLineItems.quantity}::numeric), 0)::text`,
            received: sql<string>`COALESCE(SUM(${purchaseOrderLineItems.quantityReceived}::numeric), 0)::text`,
            unitPrice: sql<string>`COALESCE(AVG(${purchaseOrderLineItems.pricePerUnit}::numeric), 0)::text`,
            lineTotal: sql<string>`COALESCE(SUM(${purchaseOrderLineItems.totalAmount}::numeric), 0)::text`,
            discountPercentage: sql<string>`COALESCE(MAX(${purchaseOrderLineItems.discountPercentage}::numeric), 0)::text`,
          })
          .from(purchaseOrderLineItems)
          .where(
            and(
              inArray(purchaseOrderLineItems.purchaseOrderId, appOrderIds),
              eq(purchaseOrderLineItems.productId, productId),
            ),
          )
          .groupBy(purchaseOrderLineItems.purchaseOrderId);

        for (const row of productQtys) {
          appProductQtyMap.set(row.purchaseOrderId, row.qty);
          appProductReceivedMap.set(row.purchaseOrderId, row.received);
          appProductUnitPriceMap.set(row.purchaseOrderId, row.unitPrice);
          appProductLineTotalMap.set(row.purchaseOrderId, row.lineTotal);
          appProductDiscountMap.set(
            row.purchaseOrderId,
            row.discountPercentage,
          );
        }
      }
    }

    const unified: UnifiedPurchaseOrderRow[] = appRows.map((r) => {
      return {
        id: r.id,
        orderNumber: r.orderNumber ?? '',
        name: r.name ?? '',
        vendorName: r.vendorName ?? '',
        referenceNumber: r.referenceNumber ?? '',
        stateCode: r.stateCode ?? PURCHASE_ORDER_STATE.DRAFT,
        createdBy: r.createdBy ?? '',
        createdOn: r.createdOn ? new Date(r.createdOn).toISOString() : null,
        expectedDate: r.expectedDate
          ? new Date(r.expectedDate).toISOString()
          : null,
        totalPrice: appTotalMap.get(r.id) ?? null,
        currencyCode: r.currencyCode ?? 'EUR',
        productQuantity: productId
          ? (appProductQtyMap.get(r.id) ?? '0')
          : undefined,
        productQuantityReceived: productId
          ? (appProductReceivedMap.get(r.id) ?? '0')
          : undefined,
        productUnitPrice: productId
          ? (appProductUnitPriceMap.get(r.id) ?? null)
          : undefined,
        productLineTotal: productId
          ? (appProductLineTotalMap.get(r.id) ?? null)
          : undefined,
        productDiscountPercentage: productId
          ? (appProductDiscountMap.get(r.id) ?? null)
          : undefined,
      };
    });

    return {
      data: unified,
      limit,
      total: Number(count),
      nextCursor,
      prevCursor,
    };
  }

  async findOne(id: string, tx: DrizzleDB = this.db) {
    const rawOrder = await tx
      .select()
      .from(purchaseOrders)
      .leftJoin(
        coreSuppliers,
        eq(purchaseOrders.vendorId, coreSuppliers.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .leftJoin(
        locations,
        eq(purchaseOrders.deliveryLocationId, locations.locationId),
      )
      .where(eq(purchaseOrders.purchaseOrderId, id))
      .limit(1)
      .then((res) => res[0]);

    if (!rawOrder) {
      throw new NotFoundException(`Purchase Order ${id} not found`);
    }

    const poEntity = rawOrder.purchase_orders || rawOrder;
    const vendorName = rawOrder.organizations?.name || poEntity.vendorId;
    const locationName =
      rawOrder.locations?.name || poEntity.deliveryLocationId;

    const order = {
      ...poEntity,
      vendorName,
      locationName,
      customerName: vendorName,
    };

    const rawLines = await tx
      .select()
      .from(purchaseOrderLineItems)
      .leftJoin(
        products,
        eq(purchaseOrderLineItems.productId, products.productId),
      )
      .where(eq(purchaseOrderLineItems.purchaseOrderId, id))
      .orderBy(purchaseOrderLineItems.lineNumber);

    const lines = rawLines.map((r) => {
      const lineEntity = r.purchase_order_lines || r;
      return {
        ...lineEntity,
        productNumber: r.products?.productNumber || lineEntity.productId,
        productType: r.products?.productType,
        baseUom: r.products?.baseUom,
      };
    });

    const productIds: string[] = Array.from(
      new Set(
        lines
          .map((l) => l.productId)
          .filter(
            (id): id is string =>
              id !== null && id !== '00000000-0000-4000-8000-000000000000',
          ),
      ),
    );

    let allUoms: (typeof productUoms.$inferSelect)[] = [];
    let allProductSuppliers: (typeof productSuppliers.$inferSelect)[] = [];
    if (productIds.length > 0) {
      allUoms = await tx
        .select()
        .from(productUoms)
        .where(inArray(productUoms.productId, productIds));

      if (order.vendorId) {
        allProductSuppliers = await tx
          .select()
          .from(productSuppliers)
          .where(
            and(
              inArray(productSuppliers.productId, productIds),
              eq(productSuppliers.vendorId, order.vendorId),
            ),
          );
      }
    }

    const linesWithUoms = lines.map((line) => {
      const supp = allProductSuppliers.find(
        (s) => s.productId === line.productId,
      );
      return {
        ...line,
        minPurchaseQty: supp?.minPurchaseQty ?? null,
        purchaseUnit: supp?.purchaseUnit ?? null,
        supplierPartNumber: supp?.supplierPartNumber ?? null,
        productUoms: allUoms.filter((u) => u.productId === line.productId),
      };
    });

    const events = await tx
      .select()
      .from(procurementEvents)
      .where(eq(procurementEvents.entityId, id))
      .orderBy(procurementEvents.createdOn);

    return {
      ...order,
      name: order.name,
      vendorId: order.vendorId,
      currencyCode: order.currencyCode,
      notes: order.notes,
      referenceNumber: order.referenceNumber,
      stateCode: order.stateCode,
      deliveryLocationId: order.deliveryLocationId,
      expectedDate: order.expectedDate,
      salesOrderId: order.purchaseOrderId,
      source: 'app' as const,
      lines: linesWithUoms.map((l) => ({
        ...l,
        salesOrderLineId: l.purchaseOrderLineId,
      })),
      events,
    };
  }

  async findPendingLines(productId?: string, vendorId?: string) {
    if (!productId && !vendorId) {
      throw new BadRequestException(
        'Either productId or vendorId is required to find pending lines',
      );
    }

    const conditions = [
      inArray(purchaseOrders.stateCode, [
        PURCHASE_ORDER_STATE.ORDERED,
        PURCHASE_ORDER_STATE.PARTIALLY_RECEIVED,
        PURCHASE_ORDER_STATE.RECEIVED,
      ]),
    ];

    if (productId) {
      conditions.push(eq(purchaseOrderLineItems.productId, productId));
      conditions.push(
        sql`COALESCE(CAST(${purchaseOrderLineItems.quantityReceived} AS NUMERIC), 0) < CAST(${purchaseOrderLineItems.quantity} AS NUMERIC)`,
      );
    }

    if (vendorId) {
      conditions.push(eq(purchaseOrders.vendorId, vendorId));
    }

    const invoicedSubquery = this.db
      .select({
        purchaseOrderLineId: purchaseInvoiceLines.purchaseOrderLineId,
        totalInvoiced:
          sql<string>`COALESCE(SUM(CAST(${purchaseInvoiceLines.quantityInvoiced} AS NUMERIC)), 0)::text`.as(
            'total_invoiced',
          ),
      })
      .from(purchaseInvoiceLines)
      .where(sql`${purchaseInvoiceLines.purchaseOrderLineId} IS NOT NULL`)
      .groupBy(purchaseInvoiceLines.purchaseOrderLineId)
      .as('invoiced_agg');

    return await this.db
      .select({
        purchaseOrderId: purchaseOrders.purchaseOrderId,
        orderNumber: purchaseOrders.orderNumber,
        purchaseOrderName: purchaseOrders.name,
        vendorName: organizations.name,
        stateCode: purchaseOrders.stateCode,
        vendorId: purchaseOrders.vendorId,
        deliveryLocationId: purchaseOrders.deliveryLocationId,
        locationName: locations.name,
        currencyCode: purchaseOrders.currencyCode,
        purchaseOrderLineId: purchaseOrderLineItems.purchaseOrderLineId,
        lineNumber: purchaseOrderLineItems.lineNumber,
        lineType: purchaseOrderLineItems.lineType,
        productId: purchaseOrderLineItems.productId,
        productNumber: products.productNumber,
        productDescription: purchaseOrderLineItems.productDescription,
        quantity: purchaseOrderLineItems.quantity,
        pricePerUnit: purchaseOrderLineItems.pricePerUnit,
        quantityReceived: purchaseOrderLineItems.quantityReceived,
        quantityInvoiced:
          sql<string>`COALESCE(${invoicedSubquery.totalInvoiced}, '0')`.as(
            'quantity_invoiced',
          ),
      })
      .from(purchaseOrderLineItems)
      .innerJoin(
        purchaseOrders,
        eq(
          purchaseOrderLineItems.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(
        coreSuppliers,
        eq(purchaseOrders.vendorId, coreSuppliers.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .leftJoin(
        products,
        eq(purchaseOrderLineItems.productId, products.productId),
      )
      .leftJoin(
        invoicedSubquery,
        eq(
          purchaseOrderLineItems.purchaseOrderLineId,
          invoicedSubquery.purchaseOrderLineId,
        ),
      )
      .leftJoin(
        locations,
        eq(purchaseOrders.deliveryLocationId, locations.locationId),
      )
      .where(and(...conditions))
      .orderBy(
        desc(purchaseOrders.createdOn),
        purchaseOrderLineItems.lineNumber,
      );
  }

  async findReturnableLines(productId: string) {
    if (!productId) {
      throw new BadRequestException(
        'productId is required to find returnable lines',
      );
    }

    return await this.db
      .select({
        purchaseOrderId: purchaseOrders.purchaseOrderId,
        orderNumber: purchaseOrders.orderNumber,
        purchaseOrderName: purchaseOrders.name,
        vendorName: organizations.name,
        stateCode: purchaseOrders.stateCode,
        vendorId: purchaseOrders.vendorId,
        currencyCode: purchaseOrders.currencyCode,
        purchaseOrderLineId: purchaseOrderLineItems.purchaseOrderLineId,
        lineNumber: purchaseOrderLineItems.lineNumber,
        productDescription: purchaseOrderLineItems.productDescription,
        quantity: purchaseOrderLineItems.quantity,
        pricePerUnit: purchaseOrderLineItems.pricePerUnit,
        quantityReceived: purchaseOrderLineItems.quantityReceived,
      })
      .from(purchaseOrderLineItems)
      .innerJoin(
        purchaseOrders,
        eq(
          purchaseOrderLineItems.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(
        coreSuppliers,
        eq(purchaseOrders.vendorId, coreSuppliers.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(
        and(
          eq(purchaseOrderLineItems.productId, productId),
          inArray(purchaseOrders.stateCode, [
            PURCHASE_ORDER_STATE.RECEIVED,
            PURCHASE_ORDER_STATE.PARTIALLY_RECEIVED,
            PURCHASE_ORDER_STATE.INVOICED,
          ]),
          sql`${purchaseOrderLineItems.quantityReceived} > 0`,
        ),
      );
  }
}
