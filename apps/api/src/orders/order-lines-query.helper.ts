import {
  customers as coreAccounts,
  products,
  salesOrderLineItems,
  salesOrders,
} from '@herobm/db-schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import type { SalesOrderLinesQueryDto } from './dto';

/**
 * Retrieve paginated sales order line items across orders (e.g. for a customer "By Part" view).
 */
export async function findOrderLinesQuery(
  db: DrizzleDB,
  query: SalesOrderLinesQueryDto,
) {
  const { limit, cursor, direction, searchTerm } = parseCursorPagination(query);
  const validatedCursor = validateCursor(cursor, {
    orderDate: assertValidIsoTimestamp,
    salesOrderLineId: assertValidUuid,
  });
  const conditions: SQL[] = [];

  if (query.customerId) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        query.customerId,
      );
    if (isUuid) {
      const orCond = or(
        eq(salesOrders.customerId, query.customerId),
        eq(coreAccounts.externalId, query.customerId),
      );
      if (orCond) conditions.push(orCond);
    } else {
      conditions.push(eq(coreAccounts.externalId, query.customerId));
    }
  }

  if (query.productId) {
    conditions.push(eq(salesOrderLineItems.productId, query.productId));
  }

  const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
  if (rawSearchTerm) {
    const searchCond = or(
      ilike(products.productNumber, `%${rawSearchTerm}%`),
      ilike(salesOrderLineItems.productDescription, `%${rawSearchTerm}%`),
      ilike(products.name, `%${rawSearchTerm}%`),
      ilike(salesOrders.orderNumber, `%${rawSearchTerm}%`),
      ilike(salesOrders.customerOrderNumber, `%${rawSearchTerm}%`),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  let dataQuery = db
    .select({
      salesOrderLineId: salesOrderLineItems.salesOrderLineId,
      salesOrderId: salesOrders.salesOrderId,
      orderNumber: salesOrders.orderNumber,
      customerOrderNumber: salesOrders.customerOrderNumber,
      orderDate: salesOrders.createdOn,
      orderDateCursor: sql<string>`to_char(${salesOrders.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      stateCode: salesOrders.stateCode,
      productId: salesOrderLineItems.productId,
      productNumber: products.productNumber,
      productDescription:
        sql<string>`COALESCE(${salesOrderLineItems.productDescription}, ${products.name}, '')`.as(
          'product_description',
        ),
      quantity: salesOrderLineItems.quantity,
      quantityPicked: salesOrderLineItems.quantityPicked,
      unitOfMeasure: salesOrderLineItems.unitOfMeasure,
      pricePerUnit: salesOrderLineItems.pricePerUnit,
      discountPercentage: salesOrderLineItems.discountPercentage,
      totalAmount: sql<
        string | null
      >`COALESCE(${salesOrderLineItems.totalAmount}, ${salesOrderLineItems.amount})`.as(
        'line_total_amount',
      ),
      currencyCode: salesOrders.currencyCode,
    })
    .from(salesOrderLineItems)
    .innerJoin(
      salesOrders,
      eq(salesOrderLineItems.salesOrderId, salesOrders.salesOrderId),
    )
    .leftJoin(products, eq(salesOrderLineItems.productId, products.productId))
    .leftJoin(coreAccounts, eq(salesOrders.customerId, coreAccounts.customerId))
    .$dynamic();

  if (whereClause) {
    dataQuery = dataQuery.where(whereClause);
  }

  const result = await withCursorPagination({
    qb: dataQuery,
    limit,
    cursorObj: validatedCursor,
    direction,
    applyWhere: (q, c, dir) => {
      const cursorTs = sql`${c.orderDate}::timestamptz`;
      const dateOp = dir === 'next' ? sql`<` : sql`>`;
      const idOp = dir === 'next' ? lt : gt;
      const cursorCond = or(
        sql`${salesOrders.createdOn} ${dateOp} ${cursorTs}`,
        and(
          sql`${salesOrders.createdOn} = ${cursorTs}`,
          idOp(salesOrderLineItems.salesOrderLineId, c.salesOrderLineId),
        ),
      ) as SQL;
      return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
    },
    applyOrderBy: (q, dir) => {
      const op = dir === 'next' ? desc : asc;
      return q.orderBy(
        op(salesOrders.createdOn),
        op(salesOrderLineItems.salesOrderLineId),
      );
    },
    encodeRow: (row) => ({
      orderDate:
        row.orderDateCursor ??
        (row.orderDate
          ? new Date(row.orderDate).toISOString()
          : new Date(0).toISOString()),
      salesOrderLineId: row.salesOrderLineId,
    }),
  });

  return {
    ...result,
    data: result.data.map(({ orderDateCursor: _odc, ...rest }) => rest),
  };
}
