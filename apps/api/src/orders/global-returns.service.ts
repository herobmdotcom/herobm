import { SystemResource } from '@herobm/shared';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Enforcer } from 'casbin';
import { sql } from 'drizzle-orm';
import type { JwtUser } from '../auth/auth-user.decorator';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { parseOffsetPagination } from '../common/pagination';
import { UnifiedReturnsQueryDto } from './dto';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

type UserWithScopes = JwtUser & {
  scopes?: Array<{ resource: string; action: string }> | null;
};

@Injectable()
export class GlobalReturnsService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    @Inject(CASBIN_ENFORCER) private readonly enforcer: Enforcer,
  ) {}

  private async hasReturnAccess(
    user: UserWithScopes | undefined,
    resource: SystemResource,
  ): Promise<boolean> {
    if (!user?.role) {
      return false;
    }

    const roleAllowed = await this.enforcer.enforce(
      user.role,
      resource,
      'read',
    );
    if (!roleAllowed) {
      return false;
    }

    if (Array.isArray(user.scopes)) {
      const resourceName = String(resource);
      return user.scopes.some(
        (scope) =>
          (scope.resource === resourceName || scope.resource === '*') &&
          (scope.action === 'read' || scope.action === '*'),
      );
    }

    return true;
  }

  async findGlobalReturns(
    query: UnifiedReturnsQueryDto,
    user?: UserWithScopes,
  ) {
    const [canReadSales, canReadPurchase] = await Promise.all([
      this.hasReturnAccess(user, SystemResource.SALES_RETURNS),
      this.hasReturnAccess(user, SystemResource.PURCHASE_RETURNS),
    ]);

    if (!canReadSales && !canReadPurchase) {
      throw new ForbiddenException(
        'Insufficient permissions to view sales or purchase returns',
      );
    }

    const { limit, offset, page, sort } = parseOffsetPagination(query);
    const sortField = sort || 'createdOn';

    const salesBranch = sql`
      SELECT 
        'customer_return' as "type",
        r.return_id as "returnId",
        r.return_number as "returnNumber",
        o.order_number as "orderNumber",
        c.customer_number as "partyNumber",
        a.name as "partyName",
        r.created_on as "createdOn",
        r.state_code as "stateCode",
        r.notes as "notes",
        (SELECT COUNT(*) FROM herobm_core.sales_order_return_lines l WHERE l.return_id = r.return_id) as "linesCount",
        (SELECT MAX(l.putaway_status) FROM herobm_core.sales_order_return_lines l WHERE l.return_id = r.return_id) as "putawayStatus"
      FROM herobm_core.sales_order_returns r
      LEFT JOIN herobm_core.sales_orders o ON r.sales_order_id = o.sales_order_id
      LEFT JOIN herobm_core.customers c ON o.customer_id = c.customer_id
      LEFT JOIN herobm_core.organizations a ON c.organization_id = a.organization_id
      WHERE r.state_code = 'received'
        AND (r.created_by IS NULL OR r.created_by != 'abm-import')
        AND NOT EXISTS (SELECT 1 FROM herobm_core.sales_credit_notes scn WHERE scn.return_id = r.return_id)
    `;

    const purchaseBranch = sql`
      SELECT 
        'supplier_return' as "type",
        pr.return_id as "returnId",
        pr.return_number as "returnNumber",
        po.order_number as "orderNumber",
        s.vendor_number as "partyNumber",
        a2.name as "partyName",
        pr.created_on as "createdOn",
        pr.state_code as "stateCode",
        pr.notes as "notes",
        (SELECT COUNT(*) FROM herobm_core.purchase_order_return_lines pl WHERE pl.return_id = pr.return_id) as "linesCount",
        NULL as "putawayStatus"
      FROM herobm_core.purchase_order_returns pr
      JOIN herobm_core.purchase_orders po ON pr.purchase_order_id = po.purchase_order_id
      LEFT JOIN herobm_core.suppliers s ON po.vendor_id = s.vendor_id
      LEFT JOIN herobm_core.organizations a2 ON s.organization_id = a2.organization_id
      WHERE pr.state_code = 'shipped'
        AND (pr.created_by IS NULL OR pr.created_by != 'abm-import')
        AND NOT EXISTS (SELECT 1 FROM herobm_core.purchase_debit_notes pdn WHERE pdn.return_id = pr.return_id)
    `;

    const returnsUnion =
      canReadSales && canReadPurchase
        ? sql`${salesBranch} UNION ALL ${purchaseBranch}`
        : canReadSales
          ? salesBranch
          : purchaseBranch;

    // Base query for open returns requiring credit/debit note across authorized return domains
    const baseQuery = sql`
      WITH returns_data AS (
        ${returnsUnion}
      )
      SELECT * FROM returns_data
    `;

    // Add search and sorting
    let filterSql = sql``;
    if (query.q) {
      const search = `%${query.q}%`;
      filterSql = sql` WHERE "returnNumber" ILIKE ${search} OR "orderNumber" ILIKE ${search} OR "partyName" ILIKE ${search}`;
    }

    let orderSql = sql` ORDER BY "createdOn" DESC`;
    if (sortField === 'returnNumber') {
      orderSql =
        query.sortDirection === 'asc'
          ? sql` ORDER BY "returnNumber" ASC`
          : sql` ORDER BY "returnNumber" DESC`;
    } else if (sortField === 'orderNumber') {
      orderSql =
        query.sortDirection === 'asc'
          ? sql` ORDER BY "orderNumber" ASC`
          : sql` ORDER BY "orderNumber" DESC`;
    } else if (sortField === 'partyName') {
      orderSql =
        query.sortDirection === 'asc'
          ? sql` ORDER BY "partyName" ASC`
          : sql` ORDER BY "partyName" DESC`;
    }

    const finalQuery = sql`${baseQuery} ${filterSql} ${orderSql} LIMIT ${limit} OFFSET ${offset}`;
    const countQuery = sql`SELECT COUNT(*) as count FROM (${baseQuery} ${filterSql}) as c`;

    const [rows, [{ count }]] = await Promise.all([
      this.db.execute(finalQuery),
      this.db.execute(countQuery),
    ]);

    return {
      data: rows,
      meta: {
        total: Number(count),
        page,
        limit,
      },
    };
  }
}
