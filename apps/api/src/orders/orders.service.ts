import {
  customers as coreAccounts,
  opportunities,
  organizations,
  productGroups,
  products,
  salesInvoiceLines,
  salesInvoices,
  salesOrderLineItems,
  salesOrders,
  salesSettings,
} from '@herobm/db-schema';
import {
  DATA_SOURCE_CONTEXT,
  SALES_INVOICE_STATE,
  SALES_ORDER_STATE,
} from '@herobm/shared';
import type { OnModuleInit } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import {
  assertValidCursorNumber,
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import {
  getAggregationPeriod,
  getAggregationSql,
} from '../common/utils/date-range.util';
import { DataSourcesRegistry } from '../data-sources/data-sources.registry';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import type {
  OrderListQueryDto,
  SalesOrderLinesQueryDto,
  UpdateSalesSettingsDto,
} from './dto';
import { findOrderLinesQuery } from './order-lines-query.helper';

export interface UnifiedOrderRow {
  id: string;
  orderNumber: string;
  name: string;
  customerName: string;
  customerOrderNumber: string;
  stateCode: string;
  source: string;
  createdBy: string;
  createdOn: string | null;
  totalPrice: string | null;
  currencyCode: string | null;
  opportunityId?: string | null;
  opportunityName?: string | null;
  metadata?: Record<string, unknown> | null;
  productQuantity?: number;
  productQuantityShipped?: number;
}

@Injectable()
export class OrdersService implements OnModuleInit {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly dataSourcesRegistry: DataSourcesRegistry,
  ) {}

  onModuleInit() {
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_CUSTOMER,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesPerformanceByCustomer(filters),
      },
    );
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_PRODUCT,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesPerformanceByProduct(filters),
      },
    );
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_PRODUCT_GROUP,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesPerformanceByProductGroup(filters),
      },
    );
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_TREND,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesPerformanceTrend(filters),
      },
    );
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_SALESPERSON,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesPerformanceBySalesperson(filters),
      },
    );
    this.dataSourcesRegistry.register(
      DATA_SOURCE_CONTEXT.SALES_PERFORMANCE_INVOICES,
      {
        fetchData: (filters: Record<string, unknown>) =>
          this.getSalesInvoicesTrend(filters),
      },
    );
  }

  private getSalesPerformanceConditions(filters: Record<string, unknown>) {
    const conditions = [];
    if (filters.fromDate) {
      conditions.push(
        sql`${salesOrders.createdOn} >= ${filters.fromDate}::timestamptz`,
      );
    }
    if (filters.toDate) {
      conditions.push(
        sql`${salesOrders.createdOn} < (${filters.toDate}::date + interval '1 day')`,
      );
    }
    conditions.push(
      inArray(salesOrders.stateCode, [
        SALES_ORDER_STATE.SHIPPED,
        SALES_ORDER_STATE.INVOICED,
      ]),
    );
    return conditions;
  }

  async getSalesPerformanceByCustomer(filters: Record<string, unknown>) {
    const conditions = this.getSalesPerformanceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;

    const selectCols: Record<string, SQL | PgColumn> = {
      customerId: coreAccounts.customerId,
      customerName: sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`,
      orderCount: sql<number>`count(distinct ${salesOrders.salesOrderId})::integer`,
      totalSales: sql<number>`coalesce(sum(${salesOrderLineItems.totalAmount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [
      coreAccounts.customerId,
      organizations.name,
      coreAccounts.customerNumber,
    ];

    if (drillDown === 'product') {
      selectCols.productName = sql<string>`coalesce(${products.name}, 'Unknown')`;
      groupCols.push(products.productId, products.name);
    } else if (drillDown === 'product-group') {
      selectCols.productGroupName = sql<string>`coalesce(${productGroups.name}, 'Unknown')`;
      groupCols.push(productGroups.productGroupId, productGroups.name);
    } else if (drillDown === 'period') {
      const period = getAggregationPeriod(filters);
      selectCols.period = getAggregationSql(salesOrders.createdOn, period);
      groupCols.push(selectCols.period);
    }

    let qb = this.db
      .select(selectCols)
      .from(salesOrders)
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .leftJoin(
        salesOrderLineItems,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .$dynamic();

    if (drillDown === 'product' || drillDown === 'product-group') {
      qb = qb.leftJoin(
        products,
        eq(products.productId, salesOrderLineItems.productId),
      );
      if (drillDown === 'product-group') {
        qb = qb.leftJoin(
          productGroups,
          eq(productGroups.productGroupId, products.productGroupId),
        );
      }
    }

    qb = qb.where(and(...conditions)).groupBy(...groupCols);

    return await qb;
  }

  async getSalesPerformanceByProduct(filters: Record<string, unknown>) {
    const conditions = this.getSalesPerformanceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;

    const selectCols: Record<string, SQL | PgColumn> = {
      productId: products.productId,
      productNumber: products.productNumber,
      productName: products.name,
      quantitySold: sql<number>`coalesce(sum(${salesOrderLineItems.quantity}::numeric), 0)::float`,
      totalSales: sql<number>`coalesce(sum(${salesOrderLineItems.totalAmount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [
      products.productId,
      products.productNumber,
      products.name,
    ];

    if (drillDown === 'customer') {
      selectCols.customerName = sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`;
      groupCols.push(
        coreAccounts.customerId,
        organizations.name,
        coreAccounts.customerNumber,
      );
    } else if (drillDown === 'period') {
      const period = getAggregationPeriod(filters);
      selectCols.period = getAggregationSql(salesOrders.createdOn, period);
      groupCols.push(selectCols.period);
    } else if (drillDown === 'channel') {
      selectCols.source = salesOrders.source;
      groupCols.push(salesOrders.source);
    }

    let qb = this.db
      .select(selectCols)
      .from(salesOrderLineItems)
      .innerJoin(
        salesOrders,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .leftJoin(products, eq(products.productId, salesOrderLineItems.productId))
      .$dynamic();

    if (drillDown === 'customer') {
      qb = qb
        .leftJoin(
          coreAccounts,
          eq(salesOrders.customerId, coreAccounts.customerId),
        )
        .leftJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        );
    }

    if (conditions.length > 0) qb = qb.where(and(...conditions));
    qb = qb.groupBy(...groupCols);

    return await qb;
  }

  async getSalesPerformanceByProductGroup(filters: Record<string, unknown>) {
    const conditions = this.getSalesPerformanceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;

    const selectCols: Record<string, SQL | PgColumn> = {
      productGroupId: productGroups.productGroupId,
      productGroupName: sql<string>`coalesce(${productGroups.name}, 'Unassigned')`,
      quantitySold: sql<number>`coalesce(sum(${salesOrderLineItems.quantity}::numeric), 0)::float`,
      totalSales: sql<number>`coalesce(sum(${salesOrderLineItems.totalAmount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [
      productGroups.productGroupId,
      productGroups.name,
    ];

    if (drillDown === 'product') {
      selectCols.productName = sql<string>`coalesce(${products.name}, 'Unknown')`;
      groupCols.push(products.productId, products.name);
    } else if (drillDown === 'customer') {
      selectCols.customerName = sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`;
      groupCols.push(
        coreAccounts.customerId,
        organizations.name,
        coreAccounts.customerNumber,
      );
    } else if (drillDown === 'period') {
      const period = getAggregationPeriod(filters);
      selectCols.period = getAggregationSql(salesOrders.createdOn, period);
      groupCols.push(selectCols.period);
    } else if (drillDown === 'channel') {
      selectCols.source = salesOrders.source;
      groupCols.push(salesOrders.source);
    }

    let qb = this.db
      .select(selectCols)
      .from(salesOrderLineItems)
      .innerJoin(
        salesOrders,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .leftJoin(products, eq(products.productId, salesOrderLineItems.productId))
      .leftJoin(
        productGroups,
        eq(productGroups.productGroupId, products.productGroupId),
      )
      .$dynamic();

    if (drillDown === 'customer') {
      qb = qb
        .leftJoin(
          coreAccounts,
          eq(salesOrders.customerId, coreAccounts.customerId),
        )
        .leftJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        );
    }

    if (conditions.length > 0) qb = qb.where(and(...conditions));
    qb = qb.groupBy(...groupCols);

    return await qb;
  }

  async getSalesPerformanceTrend(filters: Record<string, unknown>) {
    const conditions = this.getSalesPerformanceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;
    const period = getAggregationPeriod(filters);
    const periodSql = getAggregationSql(salesOrders.createdOn, period);

    const selectCols: Record<string, SQL | PgColumn> = {
      period: periodSql,
      orderCount: sql<number>`count(distinct ${salesOrders.salesOrderId})::integer`,
      totalSales: sql<number>`coalesce(sum(${salesOrderLineItems.totalAmount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [periodSql];

    if (drillDown === 'product') {
      selectCols.productName = sql<string>`coalesce(${products.name}, 'Unknown')`;
      groupCols.push(products.productId, products.name);
    } else if (drillDown === 'product-group') {
      selectCols.productGroupName = sql<string>`coalesce(${productGroups.name}, 'Unknown')`;
      groupCols.push(productGroups.productGroupId, productGroups.name);
    } else if (drillDown === 'customer') {
      selectCols.customerName = sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`;
      groupCols.push(
        coreAccounts.customerId,
        organizations.name,
        coreAccounts.customerNumber,
      );
    } else if (drillDown === 'channel') {
      selectCols.source = salesOrders.source;
      groupCols.push(salesOrders.source);
    }

    let qb = this.db
      .select(selectCols)
      .from(salesOrders)
      .leftJoin(
        salesOrderLineItems,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .$dynamic();

    if (drillDown === 'customer') {
      qb = qb
        .leftJoin(
          coreAccounts,
          eq(salesOrders.customerId, coreAccounts.customerId),
        )
        .leftJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        );
    }
    if (drillDown === 'product' || drillDown === 'product-group') {
      qb = qb.leftJoin(
        products,
        eq(products.productId, salesOrderLineItems.productId),
      );
      if (drillDown === 'product-group') {
        qb = qb.leftJoin(
          productGroups,
          eq(productGroups.productGroupId, products.productGroupId),
        );
      }
    }

    if (conditions.length > 0) qb = qb.where(and(...conditions));
    qb = qb.groupBy(...groupCols).orderBy(asc(periodSql));

    return await qb;
  }

  private getSalesInvoiceConditions(filters: Record<string, unknown>) {
    const conditions = [];
    if (filters.fromDate) {
      conditions.push(
        sql`coalesce(${salesInvoices.invoiceDate}, ${salesInvoices.createdOn}) >= ${filters.fromDate}::timestamptz`,
      );
    }
    if (filters.toDate) {
      conditions.push(
        sql`coalesce(${salesInvoices.invoiceDate}, ${salesInvoices.createdOn}) < (${filters.toDate}::date + interval '1 day')`,
      );
    }
    conditions.push(
      inArray(salesInvoices.stateCode, [
        SALES_INVOICE_STATE.INVOICED,
        SALES_INVOICE_STATE.PARTIALLY_PAID,
        SALES_INVOICE_STATE.PAID,
      ]),
    );
    return conditions;
  }

  async getSalesInvoicesTrend(filters: Record<string, unknown>) {
    const conditions = this.getSalesInvoiceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;
    const period = getAggregationPeriod(filters);
    const dateExpr = sql`coalesce(${salesInvoices.invoiceDate}, ${salesInvoices.createdOn})`;
    const periodSql = getAggregationSql(dateExpr, period);

    const selectCols: Record<string, SQL | PgColumn> = {
      period: periodSql,
      invoiceCount: sql<number>`count(distinct ${salesInvoices.invoiceId})::integer`,
      totalInvoiced: sql<number>`coalesce(sum(${salesInvoiceLines.amount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [periodSql];

    if (drillDown === 'product') {
      selectCols.productName = sql<string>`coalesce(${products.name}, 'Unknown')`;
      groupCols.push(products.productId, products.name);
    } else if (drillDown === 'product-group') {
      selectCols.productGroupName = sql<string>`coalesce(${productGroups.name}, 'Unknown')`;
      groupCols.push(productGroups.productGroupId, productGroups.name);
    } else if (drillDown === 'customer') {
      selectCols.customerName = sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, ${salesInvoices.customerNameDisplay}, 'Unknown')`;
      groupCols.push(
        coreAccounts.customerId,
        organizations.name,
        coreAccounts.customerNumber,
        salesInvoices.customerNameDisplay,
      );
    }

    let qb = this.db
      .select(selectCols)
      .from(salesInvoices)
      .leftJoin(
        salesInvoiceLines,
        eq(salesInvoices.invoiceId, salesInvoiceLines.invoiceId),
      )
      .$dynamic();

    if (drillDown === 'customer') {
      qb = qb
        .leftJoin(
          coreAccounts,
          eq(salesInvoices.customerId, coreAccounts.customerId),
        )
        .leftJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        );
    }
    if (drillDown === 'product' || drillDown === 'product-group') {
      qb = qb
        .leftJoin(
          salesOrderLineItems,
          eq(
            salesInvoiceLines.salesOrderLineId,
            salesOrderLineItems.salesOrderLineId,
          ),
        )
        .leftJoin(
          products,
          eq(products.productId, salesOrderLineItems.productId),
        );
      if (drillDown === 'product-group') {
        qb = qb.leftJoin(
          productGroups,
          eq(productGroups.productGroupId, products.productGroupId),
        );
      }
    }

    if (conditions.length > 0) qb = qb.where(and(...conditions));
    qb = qb.groupBy(...groupCols).orderBy(asc(periodSql));

    return await qb;
  }

  async getSalesPerformanceBySalesperson(filters: Record<string, unknown>) {
    const conditions = this.getSalesPerformanceConditions(filters);
    const drillDown = filters.drillDown as string | undefined;

    const selectCols: Record<string, SQL | PgColumn> = {
      createdBy: sql<string>`COALESCE(${salesOrders.createdBy}, 'System')`,
      source: salesOrders.source,
      orderCount: sql<number>`count(distinct ${salesOrders.salesOrderId})::integer`,
      totalSales: sql<number>`coalesce(sum(${salesOrderLineItems.totalAmount}::numeric), 0)::float`,
    };

    const groupCols: (SQL | PgColumn)[] = [
      sql`COALESCE(${salesOrders.createdBy}, 'System')`,
      salesOrders.source,
    ];

    if (drillDown === 'product') {
      selectCols.productName = sql<string>`coalesce(${products.name}, 'Unknown')`;
      groupCols.push(products.productId, products.name);
    } else if (drillDown === 'customer') {
      selectCols.customerName = sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`;
      groupCols.push(
        coreAccounts.customerId,
        organizations.name,
        coreAccounts.customerNumber,
      );
    } else if (drillDown === 'period') {
      const period = getAggregationPeriod(filters);
      selectCols.period = getAggregationSql(salesOrders.createdOn, period);
      groupCols.push(selectCols.period);
    }

    let qb = this.db
      .select(selectCols)
      .from(salesOrders)
      .leftJoin(
        salesOrderLineItems,
        eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
      )
      .$dynamic();

    if (drillDown === 'customer') {
      qb = qb
        .leftJoin(
          coreAccounts,
          eq(salesOrders.customerId, coreAccounts.customerId),
        )
        .leftJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        );
    }
    if (drillDown === 'product') {
      qb = qb.leftJoin(
        products,
        eq(products.productId, salesOrderLineItems.productId),
      );
    }

    if (conditions.length > 0) qb = qb.where(and(...conditions));
    qb = qb.groupBy(...groupCols);

    return await qb;
  }

  async findAll(query?: OrderListQueryDto) {
    const {
      limit,
      cursor,
      direction,
      searchTerm,
      includeArchived,
      customerId,
      days,
      states,
      productId,
      opportunityId,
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
            WHEN ${salesOrders.orderNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${salesOrders.orderNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${salesOrders.name} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${salesOrders.name} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${salesOrders.customerOrderNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${salesOrders.customerOrderNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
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
          ilike(salesOrders.orderNumber, `%${rawSearchTerm}%`),
          ilike(salesOrders.name, `%${rawSearchTerm}%`),
          ilike(salesOrders.customerOrderNumber, `%${rawSearchTerm}%`),
          ilike(organizations.name, `%${rawSearchTerm}%`),
        ),
      );
    }

    if (!includeArchived) {
      conditions.push(
        sql`${salesOrders.stateCode} != ${SALES_ORDER_STATE.ARCHIVED}`,
      );
    }

    if (customerId) {
      conditions.push(
        or(
          eq(salesOrders.customerId, customerId),
          eq(coreAccounts.sourceId, customerId),
        ),
      );
    }

    if (opportunityId) {
      conditions.push(eq(salesOrders.opportunityId, opportunityId));
    }

    if (String(days).toLowerCase() === 'mtd') {
      conditions.push(
        sql`${salesOrders.createdOn} >= DATE_TRUNC('month', NOW())`,
      );
    } else if (Number(days) > 0) {
      conditions.push(
        sql`${salesOrders.createdOn} >= NOW() - INTERVAL '1 day' * ${Number(days)}`,
      );
    }

    if (states && states.length > 0) {
      if (states.length === 1) {
        conditions.push(
          eq(
            salesOrders.stateCode,
            states[0] as NonNullable<typeof salesOrders.$inferInsert.stateCode>,
          ),
        );
      } else {
        conditions.push(
          inArray(
            salesOrders.stateCode,
            states as NonNullable<typeof salesOrders.$inferInsert.stateCode>[],
          ),
        );
      }
    }

    if (productId) {
      conditions.push(
        inArray(
          salesOrders.salesOrderId,
          this.db
            .select({ id: salesOrderLineItems.salesOrderId })
            .from(salesOrderLineItems)
            .where(eq(salesOrderLineItems.productId, productId)),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Count total matching rows
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(salesOrders)
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .where(whereClause);

    // Fetch paginated rows with customer name and line totals
    let qb = this.db
      .select({
        id: salesOrders.salesOrderId,
        orderNumber: salesOrders.orderNumber,
        name: salesOrders.name,
        customerName: sql<string>`coalesce(${organizations.name}, ${coreAccounts.customerNumber}, 'Unknown')`,
        customerOrderNumber: salesOrders.customerOrderNumber,
        stateCode: salesOrders.stateCode,
        source: salesOrders.source,
        createdBy: salesOrders.createdBy,
        createdOn: salesOrders.createdOn,
        createdOnCursor: sql<string>`to_char(COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        currencyCode: salesOrders.currencyCode,
        customFields: salesOrders.customFields,
        metadata: salesOrders.metadata,
        opportunityId: salesOrders.opportunityId,
        opportunityName: opportunities.name,
        score: scoreSql,
      })
      .from(salesOrders)
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .leftJoin(
        opportunities,
        eq(salesOrders.opportunityId, opportunities.opportunityId),
      )
      .$dynamic();

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    const {
      data: rows,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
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
              sql`COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) < ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              sql`COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) = ${cDate}::timestamptz`,
              sql`${salesOrders.salesOrderId} < ${c.id}`,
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
              sql`COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) > ${cDate}::timestamptz`,
            ),
            and(
              eq(scoreSql, c.score),
              sql`COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz) = ${cDate}::timestamptz`,
              sql`${salesOrders.salesOrderId} > ${c.id}`,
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
            sql`COALESCE(${salesOrders.createdOn}, '1970-01-01T00:00:00.000000Z'::timestamptz)`,
          ),
          orderFn(salesOrders.salesOrderId),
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

    // Aggregate line totals for the returned orders
    const orderIds = rows.map((r) => r.id);
    const totalMap = new Map<string, string>();
    const productQuantityMap = new Map<string, number>();
    const productQuantityShippedMap = new Map<string, number>();

    if (orderIds.length > 0) {
      const totals = await this.db
        .select({
          salesOrderId: salesOrderLineItems.salesOrderId,
          total: sql<string>`COALESCE(SUM(${salesOrderLineItems.totalAmount}::numeric), 0)::text`,
          prodQty: productId
            ? sql<number>`COALESCE(SUM(CASE WHEN ${salesOrderLineItems.productId} = ${productId} THEN ${salesOrderLineItems.quantity} ELSE 0 END), 0)`.mapWith(
                Number,
              )
            : sql<number>`0`.mapWith(Number),
          prodQtyShipped: productId
            ? sql<number>`COALESCE((
                SELECT SUM(sl.quantity_shipped)
                FROM herobm_core.sales_order_shipment_lines sl
                JOIN herobm_core.sales_order_lines sol ON sol.sales_order_line_id = sl.sales_order_line_id
                WHERE sol.sales_order_id = "herobm_core"."sales_order_lines"."sales_order_id"
                  AND sol.product_id = ${productId}
              ), 0)`.mapWith(Number)
            : sql<number>`0`.mapWith(Number),
        })
        .from(salesOrderLineItems)
        .where(inArray(salesOrderLineItems.salesOrderId, orderIds))
        .groupBy(salesOrderLineItems.salesOrderId);

      for (const row of totals) {
        totalMap.set(row.salesOrderId, row.total);
        if (productId) {
          productQuantityMap.set(row.salesOrderId, Number(row.prodQty || 0));
          productQuantityShippedMap.set(
            row.salesOrderId,
            Number(row.prodQtyShipped || 0),
          );
        }
      }
    }

    const data: UnifiedOrderRow[] = rows.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber ?? '',
      name: r.name ?? '',
      customerName: r.customerName ?? '',
      customerOrderNumber: r.customerOrderNumber ?? '',
      stateCode: r.stateCode ?? SALES_ORDER_STATE.DRAFT,
      source: r.source ?? 'app',
      createdBy: r.createdBy ?? '',
      createdOn: r.createdOn ? new Date(r.createdOn).toISOString() : null,
      totalPrice: totalMap.get(r.id) ?? null,
      currencyCode: r.currencyCode ?? 'EUR',
      opportunityId: r.opportunityId ?? null,
      opportunityName: r.opportunityName ?? null,
      metadata: r.metadata ?? null,
      ...(productId
        ? {
            productQuantity: productQuantityMap.get(r.id) ?? 0,
            productQuantityShipped: productQuantityShippedMap.get(r.id) ?? 0,
          }
        : {}),
    }));

    return { data, limit, total: Number(count), nextCursor, prevCursor };
  }

  async getSettings(tx?: DrizzleDB) {
    const db = tx || this.db;
    const [settings] = await db.select().from(salesSettings).limit(1);
    return (
      settings || {
        salesOrderMetadataSchema: null,
        salesInvoiceMetadataSchema: null,
        creditNoteMetadataSchema: null,
      }
    );
  }

  async updateSettings(data: UpdateSalesSettingsDto, tx?: DrizzleDB) {
    const db = tx || this.db;
    const [existing] = await db.select().from(salesSettings).limit(1);

    if (!existing) {
      const [created] = await db
        .insert(salesSettings)
        .values({
          salesOrderMetadataSchema: data.salesOrderMetadataSchema ?? null,
          salesInvoiceMetadataSchema: data.salesInvoiceMetadataSchema ?? null,
          creditNoteMetadataSchema: data.creditNoteMetadataSchema ?? null,
        })
        .returning();

      await emitEvent(db, {
        entityType: EntityType.SALES_SETTINGS,
        entityId: created.salesSettingsId,
        entityDisplayName: 'Sales Settings',
        eventType: EventType.UPDATED,
        payload: { changes: data },
        actor: 'system',
      });

      return created;
    }

    const [updated] = await db
      .update(salesSettings)
      .set({
        salesOrderMetadataSchema:
          data.salesOrderMetadataSchema !== undefined
            ? data.salesOrderMetadataSchema
            : existing.salesOrderMetadataSchema,
        salesInvoiceMetadataSchema:
          data.salesInvoiceMetadataSchema !== undefined
            ? data.salesInvoiceMetadataSchema
            : existing.salesInvoiceMetadataSchema,
        creditNoteMetadataSchema:
          data.creditNoteMetadataSchema !== undefined
            ? data.creditNoteMetadataSchema
            : existing.creditNoteMetadataSchema,
        modifiedOn: new Date(),
      })
      .where(eq(salesSettings.salesSettingsId, existing.salesSettingsId))
      .returning();

    await emitEvent(db, {
      entityType: EntityType.SALES_SETTINGS,
      entityId: updated.salesSettingsId,
      entityDisplayName: 'Sales Settings',
      eventType: EventType.UPDATED,
      payload: { changes: data },
      actor: 'system',
    });

    return updated;
  }

  /**
   * Retrieve paginated sales order line items across orders (e.g. for a customer "By Part" view).
   */
  async findOrderLines(query: SalesOrderLinesQueryDto) {
    return findOrderLinesQuery(this.db, query);
  }
}
