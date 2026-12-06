import {
  binContents,
  bins,
  goodsReceived,
  goodsReceivedLines,
  inventoryEntries,
  inventoryLedger,
  inventoryLevels,
  locations,
  productComponents,
  productDefaultBins,
  products,
  productUoms,
  projects,
  salesOrderLineItems,
  salesOrderReturnLines,
  salesOrderReturns,
  salesOrders,
  transferOrderReceiptLines,
  transferOrderReceipts,
  transferOrders,
  workOrders,
  zones,
} from '@herobm/db-schema';
import {
  calculateAvailableQuantity,
  compareBinNumbers,
  PUTAWAY_STATUS,
  toDecimal,
  WORK_ORDER_STATE,
} from '@herobm/shared';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import {
  assertValidCursorNumber,
  assertValidCursorString,
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import {
  InventoryBinsQueryDto,
  InventoryLedgerQueryDto,
  InventoryListQueryDto,
} from './dto';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { GlService } from '../gl/gl.service';
import { AppConfigService } from '../settings/app-config.service';
import {
  filterPickableBins,
  isPickableBinCondition,
  isQuarantineBinCondition,
} from './inventory-math.utils';
import { resolveLedgerRelatedEntities } from './ledger-source-resolver';
import { UomService } from './uom.service';

@Injectable()
export class InventoryQueryService {
  private readonly logger = new Logger(InventoryQueryService.name);

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private appConfig: AppConfigService,
    private uomService: UomService,
    private glService: GlService,
  ) {}

  // =========================================================================
  // Read-only queries (from inventory_levels view / bin_contents cache)
  // =========================================================================

  async findAll(query?: InventoryListQueryDto) {
    const { limit, cursor, direction, searchTerm, includeArchived } =
      parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      score: assertValidCursorNumber,
      name: assertValidCursorString,
      id: assertValidUuid,
    });

    const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
    const scoreSql = searchTerm
      ? sql<number>`
          CASE 
            WHEN ${products.name} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.name} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${products.productNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.productNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${products.alternateProductNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.alternateProductNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${locations.code} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${locations.code} ILIKE ${rawSearchTerm + '%'} THEN 2
            ELSE 1
          END
        `
      : sql<number>`0::int`;

    const filters = [];

    if (searchTerm) {
      const term = `%${rawSearchTerm}%`;
      filters.push(
        or(
          ilike(products.name, term),
          ilike(products.productNumber, term),
          ilike(products.alternateProductNumber, term),
          ilike(locations.code, term),
        ),
      );
    }

    if (query?.locationNo) {
      filters.push(eq(locations.code, query.locationNo));
    }

    if (!includeArchived) {
      filters.push(sql`${products.stateCode} != 'archived'`);
    }

    const whereClause = filters.length > 0 ? and(...filters) : undefined;

    let qb = this.db
      .select({
        inventoryLevelId: inventoryLevels.inventoryLevelId,
        productId: inventoryLevels.productId,
        productName: products.name,
        productNumber: products.productNumber,
        locationId: inventoryLevels.locationId,
        locationName: locations.name,
        locationCode: locations.code,
        quantityOnHand: inventoryLevels.quantityOnHand,
        quantityCommitted: inventoryLevels.quantityCommitted,
        quantityReserved: inventoryLevels.quantityReserved,
        quantityOnOrder: inventoryLevels.quantityOnOrder,
        score: scoreSql,
      })
      .from(inventoryLevels)
      .leftJoin(products, eq(inventoryLevels.productId, products.productId))
      .leftJoin(locations, eq(inventoryLevels.locationId, locations.locationId))
      .$dynamic();

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    const { data, nextCursor, prevCursor } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction: direction,
      applyWhere: (q, c, dir) => {
        const scoreOp = dir === 'next' ? sql`<` : sql`>`;
        const strOp = dir === 'next' ? sql`>` : sql`<`;
        const cursorCond = or(
          sql`${scoreSql} ${scoreOp} ${c.score}`,
          and(eq(scoreSql, c.score), sql`${products.name} ${strOp} ${c.name}`),
          and(
            eq(scoreSql, c.score),
            eq(products.name, c.name),
            sql`${inventoryLevels.inventoryLevelId} ${strOp} ${c.id}`,
          ),
        );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const scoreOp = dir === 'next' ? desc : asc;
        const orderFn = dir === 'next' ? asc : desc;
        return q.orderBy(
          scoreOp(scoreSql),
          orderFn(products.name),
          orderFn(inventoryLevels.inventoryLevelId),
        );
      },
      encodeRow: (row) => ({
        score: Number(row.score) || 0,
        name: row.productName ?? '',
        id: row.inventoryLevelId,
      }),
    });

    // Provide default backward-compatible fields
    const mappedRows = data.map((r) => ({
      ...r,
      quantityAvailable: calculateAvailableQuantity(
        r.quantityOnHand,
        r.quantityCommitted,
        r.quantityReserved,
      ),
      alternateProductNumber: null,
      defaultBinNumber: null,
    }));

    return { data: mappedRows, limit, nextCursor, prevCursor };
  }

  /**
   * Domain API: Retrieves the specific bins containing pickable stock for a given product.
   * Abstracts away the positive whitelist rules.
   */
  async getPickableBins(
    productId: string,
    locationId?: string,
    txClient?:
      | Parameters<Parameters<DrizzleDB['transaction']>[0]>[0]
      | DrizzleDB,
  ) {
    const client = txClient || this.db;

    let qb = client
      .select({
        binId: bins.binId,
        binNumber: bins.binNumber,
        binType: bins.binType,
        isUnavailable: bins.isUnavailable,
        isBonded: bins.isBonded,
        isConsignment: bins.isConsignment,
        onHand: binContents.actualQuantity,
      })
      .from(binContents)
      .innerJoin(bins, eq(binContents.binId, bins.binId))
      .$dynamic();

    if (locationId) {
      qb = qb
        .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
        .where(
          and(
            eq(binContents.productId, productId),
            eq(zones.locationId, locationId),
            sql`${binContents.actualQuantity}::numeric > 0`,
          ),
        );
    } else {
      qb = qb.where(
        and(
          eq(binContents.productId, productId),
          sql`${binContents.actualQuantity}::numeric > 0`,
        ),
      );
    }

    const rawBins = await qb;
    return filterPickableBins(rawBins);
  }

  /**
   * Domain API: Retrieves aggregate pickable inventory metrics for a single product.
   */
  async getAvailableInventory(productId: string, locationId?: string) {
    const { data } = await this.findByProductIds([productId], locationId);
    if (!data || data.length === 0) {
      return { quantityOnHand: 0, quantityCommitted: 0, quantityAvailable: 0 };
    }
    return data[0];
  }

  /**
   * Batch lookup: return all inventory rows for the given product IDs.
   * Used by the Sales Portal availability tab to show per-line stock info.
   */
  async findByProductIds(productIds: string[], locationId?: string) {
    if (productIds.length === 0) return { data: [] };

    const productsData = await this.db
      .select({
        productId: products.productId,
        productNumber: products.productNumber,
        name: products.name,
        structureType: products.structureType,
        productType: products.productType,
      })
      .from(products)
      .where(inArray(products.productId, productIds));

    const allKits = productsData.filter((p) => p.structureType === 'kit');
    const standardProducts = productsData.filter(
      (p) => p.structureType !== 'kit' || p.productType === 'inventory',
    );
    const standardProductIds = standardProducts.map((p) => p.productId);

    interface InventoryLevelRow {
      inventoryLevelId: string | null;
      productId: string | null;
      productNumber: string | null;
      productName: string | null;
      locationId: string | null;
      locationNo: string | null;
      locationName: string | null;
      quantityOnHand: string | null;
      quantityCommitted: string | null;
      quantityReserved: string | null;
      quantityOnOrder: string | null;
    }
    let rows: InventoryLevelRow[] = [];
    if (standardProductIds.length > 0) {
      const filters = [inArray(inventoryLevels.productId, standardProductIds)];
      if (locationId) {
        filters.push(eq(inventoryLevels.locationId, locationId));
      }
      try {
        rows = (await this.db
          .select({
            inventoryLevelId: inventoryLevels.inventoryLevelId,
            productId: inventoryLevels.productId,
            productNumber: products.productNumber,
            productName: products.name,
            locationId: inventoryLevels.locationId,
            locationNo: locations.code,
            locationName: locations.name,
            quantityOnHand: inventoryLevels.quantityOnHand,
            quantityCommitted: inventoryLevels.quantityCommitted,
            quantityReserved: inventoryLevels.quantityReserved,
            quantityOnOrder: inventoryLevels.quantityOnOrder,
          })
          .from(inventoryLevels)
          .leftJoin(products, eq(inventoryLevels.productId, products.productId))
          .leftJoin(
            locations,
            eq(inventoryLevels.locationId, locations.locationId),
          )
          .where(and(...filters))
          .orderBy(
            products.name,
            locations.code,
          )) as unknown as InventoryLevelRow[];
      } catch (err) {
        this.logger.error('Error in findByProductIds:', err);
        throw err;
      }
    }

    interface LedgerBalanceRow {
      productId: string;
      locationId: string;
      binId: string;
      binNumber: string;
      quantityOnHand: string;
    }
    let ledgerBalances: LedgerBalanceRow[] = [];
    if (standardProductIds.length > 0) {
      ledgerBalances = await this.db
        .select({
          productId: inventoryLedger.productId,
          locationId: inventoryLedger.locationId,
          binId: inventoryLedger.binId,
          binNumber: bins.binNumber,
          quantityOnHand: sql<string>`SUM(${inventoryLedger.quantity})`,
        })
        .from(inventoryLedger)
        .innerJoin(bins, eq(inventoryLedger.binId, bins.binId))
        .where(inArray(inventoryLedger.productId, standardProductIds))
        .groupBy(
          inventoryLedger.productId,
          inventoryLedger.locationId,
          inventoryLedger.binId,
          bins.binNumber,
        )
        .having(sql`SUM(${inventoryLedger.quantity}) > 0`);
    }

    // Provide default backward-compatible fields
    const mappedRows = rows.map((r) => {
      const binBalances = ledgerBalances
        .filter(
          (b) => b.productId === r.productId && b.locationId === r.locationId,
        )
        .map((b) => ({
          binId: b.binId,
          binNumber: b.binNumber,
          quantityOnHand: Number(b.quantityOnHand ?? '0'),
        }));
      return {
        ...r,
        quantityAvailable: calculateAvailableQuantity(
          r.quantityOnHand,
          r.quantityCommitted,
          r.quantityReserved,
        ),
        binBalances,
        alternateProductNumber: null,
        defaultBinNumber: null,
      };
    });

    // Handle kit component availability for all kits (stock and non-stock)
    const kitProductIds = allKits.map((k) => k.productId);
    const allKitComponents =
      kitProductIds.length > 0
        ? await this.db
            .select()
            .from(productComponents)
            .where(inArray(productComponents.parentProductId, kitProductIds))
        : [];

    const componentsByParent = new Map<
      string,
      (typeof productComponents.$inferSelect)[]
    >();
    const allChildProductIds = new Set<string>();

    for (const comp of allKitComponents) {
      if (!comp.parentProductId) continue;
      const list = componentsByParent.get(comp.parentProductId) || [];
      list.push(comp);
      componentsByParent.set(comp.parentProductId, list);
      if (comp.childProductId) {
        allChildProductIds.add(comp.childProductId);
      }
    }

    const allCompsInventory =
      allChildProductIds.size > 0
        ? await this.findByProductIds(
            Array.from(allChildProductIds),
            locationId,
          )
        : { data: [] };

    // Group inventory data by childProductId
    const compsInventoryByProduct = new Map<
      string,
      (typeof allCompsInventory.data)[0][]
    >();
    for (const inv of allCompsInventory.data) {
      const prodId = inv.productId;
      if (!prodId) continue;
      const list = compsInventoryByProduct.get(prodId) || [];
      list.push(inv);
      compsInventoryByProduct.set(prodId, list);
    }

    for (const kit of allKits) {
      const components = componentsByParent.get(kit.productId) || [];
      if (components.length === 0) continue;

      const compIds = components.map((c) => c.childProductId).filter(Boolean);
      if (compIds.length === 0) continue;

      const inventoryByLocation: Record<
        string,
        {
          locationId: string;
          locationNo: string | null;
          locationName: string | null;
          compAvailable: Record<string, number>;
        }
      > = {};

      for (const compId of compIds) {
        const invList = compsInventoryByProduct.get(compId) || [];
        for (const inv of invList) {
          const locId = inv.locationId;
          const prodId = inv.productId;
          if (!locId || !prodId) continue;
          if (!inventoryByLocation[locId]) {
            inventoryByLocation[locId] = {
              locationId: locId,
              locationNo: inv.locationNo || null,
              locationName: inv.locationName || null,
              compAvailable: {},
            };
          }
          inventoryByLocation[locId].compAvailable[prodId] =
            (inventoryByLocation[locId].compAvailable[prodId] || 0) +
            (Number(inv.quantityAvailable) || 0);
        }
      }

      for (const locId in inventoryByLocation) {
        const locInv = inventoryByLocation[locId];
        let buildableUnits = Number.MAX_SAFE_INTEGER;

        for (const c of components) {
          if (!c.childProductId) continue;
          const available = Math.max(
            0,
            locInv.compAvailable[c.childProductId] || 0,
          );
          const reqQty =
            (toDecimal(c.quantity).toNumber() || 1) /
            (toDecimal(c.parentQuantity).toNumber() || 1);
          const buildable = reqQty > 0 ? Math.floor(available / reqQty) : 0;
          if (buildable < buildableUnits) {
            buildableUnits = buildable;
          }
        }

        if (buildableUnits === Number.MAX_SAFE_INTEGER) buildableUnits = 0;

        const existingIndex = mappedRows.findIndex(
          (r) => r.productId === kit.productId && r.locationId === locId,
        );

        if (existingIndex >= 0) {
          const current = mappedRows[existingIndex];
          const currOnHand = Number(current.quantityOnHand) || 0;
          const currAvail = Number(current.quantityAvailable) || 0;
          mappedRows[existingIndex] = {
            ...current,
            quantityOnHand: String(currOnHand + buildableUnits),
            quantityAvailable: currAvail + buildableUnits,
          };
        } else {
          mappedRows.push({
            inventoryLevelId: 'synthetic-' + kit.productId + '-' + locId,
            productId: kit.productId,
            productNumber: kit.productNumber,
            productName: kit.name,
            locationId: locInv.locationId,
            locationNo: locInv.locationNo,
            locationName: locInv.locationName,
            quantityOnHand: String(buildableUnits),
            quantityCommitted: '0',
            quantityReserved: '0',
            quantityOnOrder: '0',
            quantityAvailable: buildableUnits,
            binBalances: [],
            alternateProductNumber: null,
            defaultBinNumber: null,
          });
        }
      }
    }

    return { data: mappedRows };
  }

  async findBins(query?: InventoryBinsQueryDto) {
    const { limit, cursor, direction, searchTerm } =
      parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      score: assertValidCursorNumber,
      bin: assertValidCursorString,
      name: assertValidCursorString,
      id: assertValidUuid,
    });

    const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
    const scoreSql = searchTerm
      ? sql<number>`
          CASE 
            WHEN ${products.name} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.name} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${products.productNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.productNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${products.alternateProductNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${products.alternateProductNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            WHEN ${bins.binNumber} ILIKE ${rawSearchTerm} THEN 3
            WHEN ${bins.binNumber} ILIKE ${rawSearchTerm + '%'} THEN 2
            ELSE 1
          END
        `
      : sql<number>`0::int`;

    let qb = this.db
      .select({
        binContentId: sql<string>`COALESCE(${binContents.binContentId}, ${bins.binId})`,
        binId: bins.binId,
        binNumber: bins.binNumber,
        locationNo: locations.code,
        locationName: locations.name,
        productId: binContents.productId,
        productNumber: sql<string>`COALESCE(${products.productNumber}, '')`,
        productName: sql<string>`COALESCE(${products.name}, '')`,
        barcode: products.barcode,
        alternateProductNumber: products.alternateProductNumber,
        imagePath: products.imagePath,
        description: products.alternateInvoiceDescription,
        actualQuantity: sql<string>`COALESCE(${binContents.actualQuantity}, '0')`,
        baseUom: sql<string>`COALESCE(${products.baseUom}, 'EA')`,
        baseQuantity: sql<number>`COALESCE(${binContents.actualQuantity}, '0')::float`,
        zoneCode: zones.code,
        isConsignment: bins.isConsignment,
        isBonded: bins.isBonded,
        isUnavailable: bins.isUnavailable,
        binType: bins.binType,
        score: scoreSql,
      })
      .from(bins)
      .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
      .innerJoin(locations, eq(zones.locationId, locations.locationId))
      .leftJoin(
        binContents,
        and(
          eq(bins.binId, binContents.binId),
          sql`CAST(${binContents.actualQuantity} AS numeric) > 0`,
        ),
      )
      .leftJoin(products, eq(binContents.productId, products.productId))
      .$dynamic();

    const filters = [];

    if (searchTerm) {
      const term = `%${rawSearchTerm}%`;
      filters.push(
        or(
          ilike(products.name, term),
          ilike(products.productNumber, term),
          ilike(products.alternateProductNumber, term),
          ilike(bins.binNumber, term),
        ),
      );
    }

    if (query?.locationNo) {
      filters.push(eq(locations.code, query.locationNo));
    }

    if (query?.binType) {
      filters.push(
        eq(
          bins.binType,
          query.binType as NonNullable<typeof bins.$inferSelect.binType>,
        ),
      );
    }

    if (query?.hasStock) {
      filters.push(isNotNull(binContents.productId));
    }

    const whereClause = filters.length > 0 ? and(...filters) : undefined;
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
        const scoreOp = dir === 'next' ? sql`<` : sql`>`;
        const strOp = dir === 'next' ? sql`>` : sql`<`;
        const cursorCond = or(
          sql`${scoreSql} ${scoreOp} ${c.score}`,
          and(eq(scoreSql, c.score), sql`${bins.binNumber} ${strOp} ${c.bin}`),
          and(
            eq(scoreSql, c.score),
            eq(bins.binNumber, c.bin),
            sql`COALESCE(${products.name}, '') ${strOp} ${c.name}`,
          ),
          and(
            eq(scoreSql, c.score),
            eq(bins.binNumber, c.bin),
            sql`COALESCE(${products.name}, '') = ${c.name}`,
            sql`COALESCE(${binContents.binContentId}, ${bins.binId}) ${strOp} ${c.id}`,
          ),
        );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const scoreOp = dir === 'next' ? desc : asc;
        const orderFn = dir === 'next' ? asc : desc;
        return q.orderBy(
          scoreOp(scoreSql),
          orderFn(bins.binNumber),
          orderFn(sql`COALESCE(${products.name}, '')`),
          orderFn(bins.binId),
        );
      },
      encodeRow: (row) => ({
        score: Number(row.score) || 0,
        bin: row.binNumber,
        name: row.productName || '',
        id: row.binContentId || row.binId,
      }),
    });

    const productIds = Array.from(
      new Set(
        rows.map((r) => r.productId).filter((id): id is string => Boolean(id)),
      ),
    );

    let allUoms: (typeof productUoms.$inferSelect)[] = [];
    if (productIds.length > 0) {
      allUoms = await this.db
        .select()
        .from(productUoms)
        .where(inArray(productUoms.productId, productIds));
    }

    const rowsWithUoms = rows.map((row) => ({
      ...row,
      productUoms: row.productId
        ? allUoms.filter((u) => u.productId === row.productId)
        : [],
    }));

    return { data: rowsWithUoms, limit, nextCursor, prevCursor };
  }

  async getPutawayContext(
    productId: string,
    locationId: string,
    projectId?: string,
    isProjectReturn?: boolean,
  ) {
    // 1. Get all available bins in the location
    const locationBins = await this.db
      .select({
        binId: bins.binId,
        binNumber: bins.binNumber,
        binType: bins.binType,
        zoneCode: zones.code,
      })
      .from(bins)
      .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
      .where(
        and(
          eq(zones.locationId, locationId),
          or(isPickableBinCondition(bins), isQuarantineBinCondition(bins)),
        ),
      );

    let primaryBinId: string | null = null;
    let primaryBinNumber: string | null = null;

    // 2. If this is a project staging putaway, prioritize project staging bin
    if (projectId && !isProjectReturn) {
      const [project] = await this.db
        .select({
          stagingBinId: projects.stagingBinId,
        })
        .from(projects)
        .where(eq(projects.projectId, projectId))
        .limit(1);

      if (project?.stagingBinId) {
        const [projBin] = await this.db
          .select({
            binId: bins.binId,
            binNumber: bins.binNumber,
          })
          .from(bins)
          .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
          .where(
            and(
              eq(bins.binId, project.stagingBinId),
              eq(zones.locationId, locationId),
            ),
          )
          .limit(1);

        if (projBin) {
          primaryBinId = projBin.binId;
          primaryBinNumber = projBin.binNumber;
        }
      }
    }

    // 3. Find primary bin from productDefaultBins if not resolved via project
    if (!primaryBinId) {
      const [defaultBin] = await this.db
        .select({
          binId: productDefaultBins.binId,
          binNumber: bins.binNumber,
        })
        .from(productDefaultBins)
        .innerJoin(bins, eq(productDefaultBins.binId, bins.binId))
        .where(
          and(
            eq(productDefaultBins.productId, productId),
            eq(productDefaultBins.locationId, locationId),
            eq(productDefaultBins.isPrimaryPerLocation, true),
          ),
        )
        .limit(1);

      if (defaultBin) {
        primaryBinId = defaultBin.binId;
        primaryBinNumber = defaultBin.binNumber;
      }
    }

    // 4. Fetch current quantity in primary bin (if exists)
    let currentQuantity = 0;
    if (primaryBinId) {
      const [content] = await this.db
        .select({ actualQuantity: binContents.actualQuantity })
        .from(binContents)
        .where(
          and(
            eq(binContents.productId, productId),
            eq(binContents.binId, primaryBinId),
          ),
        )
        .limit(1);

      if (content) {
        currentQuantity = toDecimal(content.actualQuantity).toNumber();
      }
    }

    return {
      primaryBinId: primaryBinId || null,
      primaryBinNumber: primaryBinNumber || null,
      currentQuantity,
      availableBins: locationBins,
    };
  }

  /**
   * Return a flat list of locations.
   * Optionally enriched with per-product availability if productId is provided.
   */
  async findAllLocations(productId?: string) {
    const locRows = await this.db
      .select({
        locationId: locations.locationId,
        code: locations.code,
        name: locations.name,
        city: locations.city,
        country: locations.country,
        source: locations.source,
      })
      .from(locations)
      .orderBy(locations.code);

    const availabilityByLocation = new Map<string, number>();
    if (productId) {
      const invRows = await this.db
        .select({
          locationId: inventoryLevels.locationId,
          quantityOnHand: inventoryLevels.quantityOnHand,
          quantityCommitted: inventoryLevels.quantityCommitted,
          quantityReserved: inventoryLevels.quantityReserved,
        })
        .from(inventoryLevels)
        .where(eq(inventoryLevels.productId, productId));
      for (const r of invRows) {
        if (!r.locationId) continue;
        const available = calculateAvailableQuantity(
          r.quantityOnHand,
          r.quantityCommitted,
          r.quantityReserved,
        );
        availabilityByLocation.set(r.locationId, available);
      }
    }

    return locRows.map((loc) => ({
      ...loc,
      ...(productId
        ? { availableQty: availabilityByLocation.get(loc.locationId) ?? 0 }
        : {}),
    }));
  }

  /**
   * Return all bins for a specific location.
   */
  async findBinsByLocation(
    locationId: string,
    binType?: string,
    zoneCode?: string,
  ) {
    const conditions = [eq(zones.locationId, locationId)];
    if (binType) {
      conditions.push(
        eq(
          bins.binType,
          binType as NonNullable<typeof bins.$inferSelect.binType>,
        ),
      );
    }
    if (zoneCode) {
      conditions.push(eq(zones.code, zoneCode));
    }

    const binList = await this.db
      .select({
        binId: bins.binId,
        zoneId: bins.zoneId,
        zoneCode: zones.code,
        binNumber: bins.binNumber,
        binType: bins.binType,
        isConsignment: bins.isConsignment,
        isBonded: bins.isBonded,
        isUnavailable: bins.isUnavailable,
        source: bins.source,
      })
      .from(bins)
      .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
      .where(and(...conditions));

    return binList.sort((a, b) => compareBinNumbers(a.binNumber, b.binNumber));
  }

  /**
   * Return the full warehouse topography hierarchy:
   * Location → Zone[] → Bin[]
   * Used by the Ops-Portal Topography read-only view.
   */
  async getTopography() {
    const locRows = await this.db
      .select({
        locationId: locations.locationId,
        code: locations.code,
        name: locations.name,
        city: locations.city,
        country: locations.country,
        source: locations.source,
      })
      .from(locations)
      .orderBy(locations.code);

    const zoneRows = await this.db
      .select({
        zoneId: zones.zoneId,
        locationId: zones.locationId,
        code: zones.code,
        name: zones.name,
        source: zones.source,
      })
      .from(zones)
      .orderBy(zones.code);

    const binRows = await this.db
      .select({
        binId: bins.binId,
        zoneId: bins.zoneId,
        binNumber: bins.binNumber,
        binType: bins.binType,
        isConsignment: bins.isConsignment,
        isBonded: bins.isBonded,
        isUnavailable: bins.isUnavailable,
        source: bins.source,
      })
      .from(bins)
      .orderBy(bins.binNumber);

    // Assemble the tree in-memory
    const zonesByLocation = new Map<
      string,
      ({
        zoneId: string;
        bins: Record<string, unknown>[];
      } & (typeof zoneRows)[0])[]
    >();
    for (const z of zoneRows) {
      const arr = zonesByLocation.get(z.locationId) ?? [];
      arr.push({ ...z, bins: [] as Record<string, unknown>[] });
      zonesByLocation.set(z.locationId, arr);
    }

    for (const b of binRows) {
      for (const [, zArr] of zonesByLocation) {
        const zone = zArr.find((z) => z.zoneId === b.zoneId);
        if (zone) {
          zone.bins.push(b);
          break;
        }
      }
    }

    return locRows.map((loc) => ({
      ...loc,
      zones: zonesByLocation.get(loc.locationId) ?? [],
    }));
  }

  async getLedger(daysOrQuery: number | InventoryLedgerQueryDto = 30) {
    const queryObj: InventoryLedgerQueryDto =
      typeof daysOrQuery === 'number'
        ? { days: daysOrQuery }
        : daysOrQuery || {};
    const { limit, cursor, direction, searchTerm } =
      parseCursorPagination(queryObj);
    const validatedCursor = validateCursor(cursor, {
      date: assertValidIsoTimestamp,
      ledgerId: assertValidUuid,
    });

    const conditions = [ne(inventoryEntries.sourceType, 'INITIAL_IMPORT')];

    const effectiveDays = queryObj.days === undefined ? 30 : queryObj.days;
    if (String(effectiveDays).toLowerCase() === 'mtd') {
      conditions.push(
        sql`date_trunc('month', ${inventoryEntries.entryDate}) = date_trunc('month', CURRENT_DATE)`,
      );
    } else if (
      String(effectiveDays).toLowerCase() !== 'all' &&
      Number(effectiveDays) > 0
    ) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - Number(effectiveDays));
      conditions.push(sql`${inventoryEntries.entryDate} >= ${cutoff}`);
    }

    if (queryObj.productId) {
      conditions.push(eq(inventoryLedger.productId, queryObj.productId));
    }
    if (queryObj.sourceType) {
      conditions.push(eq(inventoryEntries.sourceType, queryObj.sourceType));
    }
    if (searchTerm) {
      const rawSearch = searchTerm.replace(/^%+|%+$/g, '');
      const pattern = `%${rawSearch}%`;
      conditions.push(
        or(
          ilike(inventoryEntries.entryNumber, pattern),
          ilike(inventoryEntries.sourceType, pattern),
          ilike(inventoryEntries.createdBy, pattern),
          ilike(products.productNumber, pattern),
          ilike(products.name, pattern),
        )!,
      );
    }

    const whereClause = and(...conditions);

    const qb = this.db
      .select({
        ledgerId: inventoryLedger.ledgerId,
        entryId: inventoryEntries.entryId,
        date: inventoryEntries.entryDate,
        dateCursor: sql<string>`to_char(${inventoryEntries.entryDate} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        document: inventoryEntries.entryNumber,
        sourceType: inventoryEntries.sourceType,
        productId: inventoryLedger.productId,
        productNumber: products.productNumber,
        productName: products.name,
        change: sql<string>`${inventoryLedger.quantity}::numeric`,
        unitCost: sql<string | null>`${inventoryLedger.unitCost}::numeric`,
        totalValue: sql<string | null>`${inventoryLedger.totalValue}::numeric`,
        uomId: inventoryLedger.uomId,
        originalQuantity: sql<
          string | null
        >`${inventoryLedger.originalQuantity}::numeric`,
        actor: inventoryEntries.createdBy,
      })
      .from(inventoryLedger)
      .innerJoin(
        inventoryEntries,
        eq(inventoryLedger.entryId, inventoryEntries.entryId),
      )
      .innerJoin(products, eq(inventoryLedger.productId, products.productId))
      .where(whereClause)
      .$dynamic();

    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(inventoryLedger)
      .innerJoin(
        inventoryEntries,
        eq(inventoryLedger.entryId, inventoryEntries.entryId),
      )
      .innerJoin(products, eq(inventoryLedger.productId, products.productId))
      .where(whereClause);

    const {
      data: rows,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const cursorTs = sql`${c.date}::timestamptz`;
        const cursorCond =
          dir === 'next'
            ? or(
                sql`${inventoryEntries.entryDate} < ${cursorTs}`,
                and(
                  sql`${inventoryEntries.entryDate} = ${cursorTs}`,
                  sql`${inventoryLedger.ledgerId} < ${c.ledgerId}`,
                ),
              )
            : or(
                sql`${inventoryEntries.entryDate} > ${cursorTs}`,
                and(
                  sql`${inventoryEntries.entryDate} = ${cursorTs}`,
                  sql`${inventoryLedger.ledgerId} > ${c.ledgerId}`,
                ),
              );
        return q.where(and(whereClause, cursorCond));
      },
      applyOrderBy: (q, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return q.orderBy(
          orderFn(inventoryEntries.entryDate),
          orderFn(inventoryLedger.ledgerId),
        );
      },
      encodeRow: (row) => ({
        date: row.dateCursor,
        ledgerId: row.ledgerId,
      }),
    });

    const productIds = Array.from(new Set(rows.map((r) => r.productId)));
    const onHandByProduct = new Map<string, string>();
    if (productIds.length > 0) {
      const onHandRows = await this.db
        .select({
          productId: binContents.productId,
          qty: sql<string>`COALESCE(SUM(${binContents.actualQuantity}), 0)`,
        })
        .from(binContents)
        .innerJoin(bins, eq(binContents.binId, bins.binId))
        .where(
          and(
            inArray(binContents.productId, productIds),
            isPickableBinCondition(bins),
          ),
        )
        .groupBy(binContents.productId);
      for (const r of onHandRows) {
        onHandByProduct.set(r.productId, String(r.qty));
      }
    }

    return {
      data: rows.map(({ dateCursor: _dc, ...rest }) => ({
        ...rest,
        date:
          rest.date instanceof Date
            ? rest.date.toISOString()
            : String(rest.date),
        change: String(rest.change),
        unitCost: rest.unitCost !== null ? String(rest.unitCost) : null,
        totalValue: rest.totalValue !== null ? String(rest.totalValue) : null,
        originalQuantity:
          rest.originalQuantity !== null ? String(rest.originalQuantity) : null,
        onHand: onHandByProduct.get(rest.productId) ?? '0',
      })),
      limit,
      total: Number(count || 0),
      nextCursor,
      prevCursor,
    };
  }

  async getEntryDetails(entryId: string) {
    // 1. Fetch header
    const [entry] = await this.db
      .select()
      .from(inventoryEntries)
      .where(eq(inventoryEntries.entryId, entryId))
      .limit(1);

    if (!entry) {
      throw new NotFoundException(`Entry ${entryId} not found`);
    }

    const { relatedDocument, relatedParty } =
      await resolveLedgerRelatedEntities(
        this.db,
        entry.sourceType,
        entry.sourceId,
      );

    // 2. Fetch ledger lines
    const linesQuery = sql`
      SELECT
        l.ledger_id AS "ledgerId",
        l.product_id AS "productId",
        p.product_number AS "productNumber",
        p.name AS "productName",
        l.quantity::numeric AS "change",
        l.unit_cost::numeric AS "unitCost",
        l.total_value::numeric AS "totalValue",
        l.uom_id AS "uomId",
        l.original_quantity::numeric AS "originalQuantity",
        b.bin_number AS "binCode",
        loc.name AS "locationName"
      FROM herobm_core.inventory_ledger l
      JOIN herobm_core.products p ON p.product_id = l.product_id
      JOIN herobm_core.bins b ON b.bin_id = l.bin_id
      JOIN herobm_core.locations loc ON loc.location_id = l.location_id
      WHERE l.entry_id = ${entryId}
      ORDER BY p.name ASC
    `;
    const linesResult = await this.db.execute(linesQuery);
    const lines = Array.isArray(linesResult)
      ? linesResult
      : (linesResult as { rows: unknown[] }).rows;

    return {
      ...entry,
      relatedDocument,
      relatedParty,
      lines: lines as Array<{
        ledgerId: string;
        productId: string;
        productNumber: string;
        productName: string;
        change: string;
        unitCost: string;
        totalValue: string;
        uomId: string;
        originalQuantity: string;
        binCode: string;
        locationName: string;
      }>,
    };
  }

  // ── Ledger Mutations (Modern Approach) ───────────────────────────────
  // ── Putaway Queue (Polymorphic) ──────────────────────────────────────

  async getPendingPutaway(locationId?: string) {
    // 1. Goods Receipts
    const grConditions = [
      inArray(goodsReceivedLines.putawayStatus, [
        PUTAWAY_STATUS.PENDING_PUTAWAY,
        PUTAWAY_STATUS.QUARANTINED,
      ]),
    ];
    if (locationId) {
      grConditions.push(eq(goodsReceived.locationId, locationId));
    }

    const grQb = this.db
      .select({
        id: goodsReceivedLines.goodsReceivedLineId,
        sourceType: sql<'goods_receipt'>`'goods_receipt'`,
        referenceNumber: goodsReceived.receiptNumber,
        productId: goodsReceivedLines.productId,
        productName: products.name,
        productNumber: products.productNumber,
        quantity: goodsReceivedLines.quantityReceived,
        putawayStatus: goodsReceivedLines.putawayStatus,
        locationId: goodsReceived.locationId,
        createdOn: goodsReceived.createdOn,
        sourceBinCode: sql`CASE WHEN ${goodsReceivedLines.putawayStatus} = 'quarantined' THEN 'QUARANTINE' ELSE 'RECEIVING' END`,
        returnReason: sql<string | null>`NULL`,
        projectId: sql<string | null>`NULL`,
        projectNumber: sql<string | null>`NULL`,
        projectName: sql<string | null>`NULL`,
        projectStagingBinId: sql<string | null>`NULL`,
        projectStagingBinNumber: sql<string | null>`NULL`,
        isProjectReturn: sql<boolean | null>`NULL`,
      })
      .from(goodsReceivedLines)
      .innerJoin(
        goodsReceived,
        eq(goodsReceivedLines.goodsReceivedId, goodsReceived.goodsReceivedId),
      )
      .innerJoin(products, eq(goodsReceivedLines.productId, products.productId))
      .where(and(...grConditions));

    // 2. Sales Returns
    const retConditions = [
      inArray(salesOrderReturnLines.putawayStatus, [
        PUTAWAY_STATUS.PENDING_PUTAWAY,
        PUTAWAY_STATUS.QUARANTINED,
      ]),
    ];
    if (locationId) {
      retConditions.push(eq(salesOrders.fulfillmentLocationId, locationId));
    }

    const retQb = this.db
      .select({
        id: salesOrderReturnLines.returnLineId,
        sourceType: sql<'sales_return'>`'sales_return'`,
        referenceNumber: salesOrderReturns.returnNumber,
        productId: salesOrderLineItems.productId,
        productName: products.name,
        productNumber: products.productNumber,
        quantity: salesOrderReturnLines.quantityReturned,
        putawayStatus: salesOrderReturnLines.putawayStatus,
        locationId: salesOrders.fulfillmentLocationId,
        createdOn: salesOrderReturns.createdOn,
        sourceBinCode: sql`CASE WHEN ${salesOrderReturnLines.putawayStatus} = 'quarantined' THEN 'QUARANTINE' ELSE 'CUSTOMER_RETURNS' END`,
        returnReason: sql<
          string | null
        >`COALESCE(NULLIF(TRIM(${salesOrderReturnLines.reason}), ''), ${salesOrderReturns.notes})`,
        projectId: sql<string | null>`NULL`,
        projectNumber: sql<string | null>`NULL`,
        projectName: sql<string | null>`NULL`,
        projectStagingBinId: sql<string | null>`NULL`,
        projectStagingBinNumber: sql<string | null>`NULL`,
        isProjectReturn: sql<boolean | null>`NULL`,
      })
      .from(salesOrderReturnLines)
      .innerJoin(
        salesOrderReturns,
        eq(salesOrderReturnLines.returnId, salesOrderReturns.returnId),
      )
      .innerJoin(
        salesOrders,
        eq(salesOrderReturns.salesOrderId, salesOrders.salesOrderId),
      )
      .innerJoin(
        salesOrderLineItems,
        eq(
          salesOrderReturnLines.salesOrderLineId,
          salesOrderLineItems.salesOrderLineId,
        ),
      )
      .innerJoin(
        products,
        eq(salesOrderLineItems.productId, products.productId),
      )
      .where(and(...retConditions));

    // 3. Transfer Receipts
    const toConditions = [
      inArray(transferOrderReceiptLines.putawayStatus, [
        PUTAWAY_STATUS.PENDING_PUTAWAY,
        PUTAWAY_STATUS.QUARANTINED,
      ]),
    ];
    if (locationId) {
      toConditions.push(eq(transferOrders.destinationLocationId, locationId));
    }

    const stagingBins = aliasedTable(bins, 'staging_bins');
    const toQb = this.db
      .select({
        id: transferOrderReceiptLines.receiptLineId,
        sourceType: sql<'transfer_receipt'>`'transfer_receipt'`,
        referenceNumber: transferOrderReceipts.receiptNumber,
        productId: transferOrderReceiptLines.productId,
        productName: products.name,
        productNumber: products.productNumber,
        quantity: transferOrderReceiptLines.quantity,
        putawayStatus: transferOrderReceiptLines.putawayStatus,
        locationId: transferOrders.destinationLocationId,
        createdOn: transferOrderReceipts.createdOn,
        sourceBinCode: sql`CASE WHEN ${transferOrderReceiptLines.putawayStatus} = 'quarantined' THEN 'QUARANTINE' ELSE 'RECEIVING' END`,
        returnReason: sql<string | null>`NULL`,
        projectId: transferOrders.projectId,
        projectNumber: projects.projectNumber,
        projectName: projects.name,
        projectStagingBinId: projects.stagingBinId,
        projectStagingBinNumber: stagingBins.binNumber,
        isProjectReturn: transferOrders.isProjectReturn,
      })
      .from(transferOrderReceiptLines)
      .innerJoin(
        transferOrderReceipts,
        eq(
          transferOrderReceiptLines.receiptId,
          transferOrderReceipts.receiptId,
        ),
      )
      .innerJoin(
        transferOrders,
        eq(
          transferOrderReceipts.transferOrderId,
          transferOrders.transferOrderId,
        ),
      )
      .innerJoin(
        products,
        eq(transferOrderReceiptLines.productId, products.productId),
      )
      .leftJoin(projects, eq(transferOrders.projectId, projects.projectId))
      .leftJoin(stagingBins, eq(projects.stagingBinId, stagingBins.binId))
      .where(and(...toConditions));

    // 4. Work Orders
    const woConditions = [
      inArray(workOrders.putawayStatus, [
        PUTAWAY_STATUS.PENDING_PUTAWAY,
        PUTAWAY_STATUS.QUARANTINED,
      ]),
      eq(workOrders.stateCode, WORK_ORDER_STATE.COMPLETED),
    ];
    if (locationId) {
      woConditions.push(eq(workOrders.locationId, locationId));
    }

    const woQb = this.db
      .select({
        id: workOrders.workOrderId,
        sourceType: sql<'work_order'>`'work_order'`,
        referenceNumber: workOrders.orderNumber,
        productId: workOrders.productId,
        productName: products.name,
        productNumber: products.productNumber,
        quantity: workOrders.targetQuantity,
        putawayStatus: workOrders.putawayStatus,
        locationId: workOrders.locationId,
        createdOn: workOrders.modifiedOn,
        sourceBinCode: sql`COALESCE(${bins.binNumber}, CASE WHEN ${workOrders.putawayStatus} = 'quarantined' THEN 'QUARANTINE' ELSE 'WIP' END)`,
        returnReason: sql<string | null>`NULL`,
        projectId: sql<string | null>`NULL`,
        projectNumber: sql<string | null>`NULL`,
        projectName: sql<string | null>`NULL`,
        projectStagingBinId: sql<string | null>`NULL`,
        projectStagingBinNumber: sql<string | null>`NULL`,
        isProjectReturn: sql<boolean | null>`NULL`,
      })
      .from(workOrders)
      .innerJoin(products, eq(workOrders.productId, products.productId))
      .leftJoin(
        bins,
        eq(
          sql`COALESCE(${workOrders.outputBinId}, ${workOrders.wipBinId})`,
          bins.binId,
        ),
      )
      .where(and(...woConditions));

    const [grLines, retLines, toLines, woLines] = await Promise.all([
      grQb,
      retQb,
      toQb,
      woQb,
    ]);

    const combined = [...grLines, ...retLines, ...toLines, ...woLines].sort(
      (a, b) => {
        const dateA = a.createdOn ? new Date(a.createdOn).getTime() : 0;
        const dateB = b.createdOn ? new Date(b.createdOn).getTime() : 0;
        return dateB - dateA; // descending
      },
    );

    return combined;
  }
}
