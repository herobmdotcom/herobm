import {
  opportunityOrganizations,
  projects,
  salesOrderLineItems,
  salesOrders,
  users,
} from '@herobm/db-schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';

export async function enrichOpportunitiesList<
  T extends { opportunityId: string; ownerId?: string | null },
>(
  db: DrizzleDB,
  items: T[],
): Promise<
  (T & {
    opportunityOrganizations?: unknown[];
    opportunityActors?: unknown[];
    owner?: unknown;
  })[]
> {
  if (!items || items.length === 0) return [];
  const oppIds = items.map((i) => i.opportunityId);

  const linkedOrgs = await db.query.opportunityOrganizations.findMany({
    where: inArray(opportunityOrganizations.opportunityId, oppIds),
    with: {
      organization: {
        with: {
          customers: true,
        },
      },
    },
  });

  const ownerIds = [
    ...new Set(items.map((i) => i.ownerId).filter(Boolean)),
  ] as string[];
  const loadedOwners =
    ownerIds.length > 0
      ? await db.query.users.findMany({
          where: inArray(users.userId, ownerIds),
        })
      : [];

  const orgsByOpp = new Map<string, unknown[]>();
  for (const lo of linkedOrgs) {
    const list = orgsByOpp.get(lo.opportunityId) || [];
    list.push(lo);
    orgsByOpp.set(lo.opportunityId, list);
  }

  const ownersById = new Map<string, unknown>();
  for (const u of loadedOwners) {
    ownersById.set(u.userId, u);
  }

  const revenueRows = await db
    .select({
      opportunityId: salesOrders.opportunityId,
      dealRevenue:
        sql<number>`COALESCE(SUM(${salesOrderLineItems.totalAmount}::numeric), 0)::float8`.mapWith(
          Number,
        ),
      quoteCount: sql<number>`COUNT(DISTINCT ${salesOrders.salesOrderId})::int`,
    })
    .from(salesOrders)
    .leftJoin(
      salesOrderLineItems,
      eq(salesOrders.salesOrderId, salesOrderLineItems.salesOrderId),
    )
    .where(
      and(
        inArray(salesOrders.opportunityId, oppIds),
        sql`${salesOrders.stateCode} NOT IN ('cancelled', 'archived')`,
      ),
    )
    .groupBy(salesOrders.opportunityId);

  const revenueByOpp = new Map<
    string,
    { dealRevenue: number; quoteCount: number }
  >();
  for (const r of revenueRows) {
    if (r.opportunityId) {
      revenueByOpp.set(r.opportunityId, {
        dealRevenue: Number(r.dealRevenue || 0),
        quoteCount: Number(r.quoteCount || 0),
      });
    }
  }

  const projectRows = await db
    .select({
      opportunityId: projects.opportunityId,
      projectCount: sql<number>`COUNT(DISTINCT ${projects.projectId})::int`,
    })
    .from(projects)
    .where(
      and(
        inArray(projects.opportunityId, oppIds),
        sql`${projects.stateCode} != 'cancelled'`,
      ),
    )
    .groupBy(projects.opportunityId);

  const projectsByOpp = new Map<string, number>();
  for (const p of projectRows) {
    if (p.opportunityId) {
      projectsByOpp.set(p.opportunityId, Number(p.projectCount || 0));
    }
  }

  return items.map((item) => ({
    ...item,
    opportunityOrganizations: orgsByOpp.get(item.opportunityId) || [],
    opportunityActors: orgsByOpp.get(item.opportunityId) || [],
    owner: item.ownerId ? ownersById.get(item.ownerId) : null,
    dealRevenue: revenueByOpp.get(item.opportunityId)?.dealRevenue ?? 0,
    quoteCount: revenueByOpp.get(item.opportunityId)?.quoteCount ?? 0,
    projectCount: projectsByOpp.get(item.opportunityId) ?? 0,
  }));
}
