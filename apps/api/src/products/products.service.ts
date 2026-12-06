import {
  bins,
  products as coreProducts,
  inventoryLedger,
  inventoryLevels,
  locations,
  masterDataEvents,
  organizations,
  productComponents,
  productDefaultBins,
  productGroups,
  productImages,
  productSettings,
  productSuppliers,
  productUoms,
  projectResources,
  purchaseOrderLineItems,
  purchaseOrders,
  suppliers,
  users,
} from '@herobm/db-schema';
import {
  PRODUCT_STATE,
  ProductType,
  RESOURCE_TYPE,
  calculateAvailableQuantity,
  toDecimal,
} from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  or,
  sql,
} from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import {
  assertValidCursorNumber,
  assertValidCursorString,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { ProductCostSummaryResponseDto, ProductListQueryDto } from './dto';

@Injectable()
export class ProductsService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  async findAll(query?: ProductListQueryDto) {
    const {
      limit,
      cursor,
      direction,
      searchTerm,
      includeArchived,
      productType,
    } = parseCursorPagination(query);
    const validatedCursor = validateCursor(cursor, {
      score: assertValidCursorNumber,
      name: assertValidCursorString,
      productId: assertValidUuid,
    });

    const rawSearchTerm = searchTerm ? searchTerm.replace(/^%+|%+$/g, '') : '';
    const scoreSql = searchTerm
      ? sql<number>`
          CASE 
            WHEN ${coreProducts.name} ILIKE ${rawSearchTerm}::text THEN 3
            WHEN ${coreProducts.name} ILIKE ${rawSearchTerm + '%'}::text THEN 2
            WHEN ${coreProducts.productNumber} ILIKE ${rawSearchTerm}::text THEN 3
            WHEN ${coreProducts.productNumber} ILIKE ${rawSearchTerm + '%'}::text THEN 2
            WHEN ${coreProducts.barcode} ILIKE ${rawSearchTerm}::text THEN 3
            WHEN ${coreProducts.barcode} ILIKE ${rawSearchTerm + '%'}::text THEN 2
            WHEN ${coreProducts.alternateProductNumber} ILIKE ${rawSearchTerm}::text THEN 3
            WHEN ${coreProducts.alternateProductNumber} ILIKE ${rawSearchTerm + '%'}::text THEN 2
            ELSE 1
          END
        `
      : sql<number>`0::int`;

    let qb = this.db
      .select({
        ...getTableColumns(coreProducts),
        productGroupName: productGroups.name,
        productGroupCode: productGroups.groupCode,
        score: scoreSql,
        quantityOnHand:
          sql<number>`(SELECT COALESCE(SUM(quantity_on_hand), 0) FROM herobm_core.inventory_levels WHERE product_id = ${coreProducts.productId})`.mapWith(
            Number,
          ),
      })
      .from(coreProducts)
      .leftJoin(
        productGroups,
        eq(coreProducts.productGroupId, productGroups.productGroupId),
      )
      .$dynamic();

    const conditions = [];

    if (searchTerm) {
      conditions.push(
        or(
          ilike(coreProducts.name, `%${rawSearchTerm}%`),
          ilike(coreProducts.productNumber, `%${rawSearchTerm}%`),
          ilike(coreProducts.barcode, `%${rawSearchTerm}%`),
          ilike(coreProducts.alternateProductNumber, `%${rawSearchTerm}%`),
        ),
      );
    }

    if (!includeArchived) {
      conditions.push(
        sql`${coreProducts.stateCode} != ${PRODUCT_STATE.ARCHIVED}`,
      );
    }

    if (productType) {
      if (productType.includes(',')) {
        const types = productType
          .split(',')
          .map((s) => s.trim().toLowerCase() as ProductType);
        conditions.push(inArray(coreProducts.productType, types));
      } else {
        conditions.push(
          eq(
            coreProducts.productType,
            productType.toLowerCase() as ProductType,
          ),
        );
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    // Keyset Pagination Setup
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
          and(
            eq(scoreSql, c.score),
            sql`${coreProducts.name} ${strOp} ${c.name}`,
          ),
          and(
            eq(scoreSql, c.score),
            eq(coreProducts.name, c.name),
            sql`${coreProducts.productId} ${strOp} ${c.productId}`,
          ),
        );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const scoreOp = dir === 'next' ? desc : asc;
        const orderFn = dir === 'next' ? asc : desc;
        return q.orderBy(
          scoreOp(scoreSql),
          orderFn(coreProducts.name),
          orderFn(coreProducts.productId),
        );
      },
      encodeRow: (row) => ({
        score: Number(row.score) || 0,
        name: row.name,
        productId: row.productId,
      }),
    });

    // Post-process kit product quantities based on components
    const kitProducts = data.filter((p) => p.structureType === 'kit');
    if (kitProducts.length > 0) {
      const kitIds = kitProducts.map((p) => p.productId);
      const components = await this.db
        .select()
        .from(productComponents)
        .where(inArray(productComponents.parentProductId, kitIds));

      if (components.length > 0) {
        const childIds = Array.from(
          new Set(components.map((c) => c.childProductId).filter(Boolean)),
        );

        if (childIds.length > 0) {
          const compLevels = await this.db
            .select({
              productId: inventoryLevels.productId,
              totalOnHand:
                sql<number>`COALESCE(SUM(${inventoryLevels.quantityOnHand}), 0)`.mapWith(
                  Number,
                ),
              totalCommitted:
                sql<number>`COALESCE(SUM(${inventoryLevels.quantityCommitted}), 0)`.mapWith(
                  Number,
                ),
            })
            .from(inventoryLevels)
            .where(inArray(inventoryLevels.productId, childIds))
            .groupBy(inventoryLevels.productId);

          const availableMap = new Map<string, number>();
          for (const lvl of compLevels) {
            if (lvl.productId) {
              const avail = Math.max(
                0,
                calculateAvailableQuantity(lvl.totalOnHand, lvl.totalCommitted),
              );
              availableMap.set(lvl.productId, avail);
            }
          }

          const componentsByParent = new Map<string, typeof components>();
          for (const c of components) {
            const list = componentsByParent.get(c.parentProductId) || [];
            list.push(c);
            componentsByParent.set(c.parentProductId, list);
          }

          for (const row of data) {
            if (row.structureType === 'kit') {
              const comps = componentsByParent.get(row.productId);
              if (comps && comps.length > 0) {
                let maxBuildable = Number.MAX_SAFE_INTEGER;
                for (const c of comps) {
                  if (!c.childProductId) continue;
                  const avail = availableMap.get(c.childProductId) || 0;
                  const req = toDecimal(c.quantity).toNumber() || 1;
                  const buildable = Math.floor(avail / req);
                  if (buildable < maxBuildable) {
                    maxBuildable = buildable;
                  }
                }
                if (maxBuildable === Number.MAX_SAFE_INTEGER) maxBuildable = 0;

                const physicalOnHand = toDecimal(row.quantityOnHand).toNumber();
                if (row.productType === 'non-stock') {
                  row.quantityOnHand = maxBuildable;
                } else {
                  row.quantityOnHand = toDecimal(physicalOnHand)
                    .plus(maxBuildable)
                    .toNumber();
                }
              }
            }
          }
        }
      }
    }

    // Count query for total (optional, could be removed later if too slow)
    let countQb = this.db
      .select({ count: sql<number>`count(*)` })
      .from(coreProducts)
      .$dynamic();

    if (conditions.length > 0) {
      countQb = countQb.where(and(...conditions));
    }

    const [{ count: rowCount }] = await countQb;

    return {
      data,
      limit,
      total: Number(rowCount),
      nextCursor,
      prevCursor,
    };
  }

  async findOne(id: string, tx?: DrizzleDB) {
    const db = tx || this.db;
    // Reject non-UUID strings early — product_id is a uuid column
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      );
    if (!isUuid) {
      throw new NotFoundException(`Product '${id}' not found`);
    }

    const rows = await db
      .select({
        product: coreProducts,
        productGroupName: productGroups.name,
        productGroupCode: productGroups.groupCode,
      })
      .from(coreProducts)
      .leftJoin(
        productGroups,
        eq(coreProducts.productGroupId, productGroups.productGroupId),
      )
      .where(eq(coreProducts.productId, id))
      .limit(1);

    if (rows.length > 0) {
      const events = await db
        .select()
        .from(masterDataEvents)
        .where(eq(masterDataEvents.entityId, id))
        .orderBy(sql`${masterDataEvents.createdOn} DESC`);

      const uoms = await db
        .select()
        .from(productUoms)
        .where(eq(productUoms.productId, id));

      const defaultBins = await db
        .select({
          productDefaultBinId: productDefaultBins.productDefaultBinId,
          productId: productDefaultBins.productId,
          locationId: productDefaultBins.locationId,
          binId: productDefaultBins.binId,
          isPrimaryPerLocation: productDefaultBins.isPrimaryPerLocation,
          minQuantity: productDefaultBins.minQuantity,
          maxQuantity: productDefaultBins.maxQuantity,
          locationName: locations.name,
          locationNo: locations.code,
          binNumber: bins.binNumber,
          binType: bins.binType,
          quantityOnHand:
            sql<number>`COALESCE(SUM(${inventoryLedger.quantity}), 0)`.mapWith(
              Number,
            ),
        })
        .from(productDefaultBins)
        .leftJoin(
          locations,
          eq(productDefaultBins.locationId, locations.locationId),
        )
        .leftJoin(bins, eq(productDefaultBins.binId, bins.binId))
        .leftJoin(
          inventoryLedger,
          and(
            eq(productDefaultBins.binId, inventoryLedger.binId),
            eq(productDefaultBins.productId, inventoryLedger.productId),
          ),
        )
        .where(eq(productDefaultBins.productId, id))
        .groupBy(
          productDefaultBins.productDefaultBinId,
          locations.name,
          locations.code,
          bins.binNumber,
          bins.binType,
        );

      const images = await db
        .select()
        .from(productImages)
        .where(eq(productImages.productId, id))
        .orderBy(asc(productImages.sortOrder), desc(productImages.createdOn));

      const serviceMembers = await this.getServiceMembers(id, db);

      return {
        ...rows[0].product,
        productGroupName: rows[0].productGroupName,
        productGroupCode: rows[0].productGroupCode,
        events,
        productUoms: uoms,
        defaultBins,
        images,
        serviceMembers,
      };
    }

    throw new NotFoundException(`Product '${id}' not found`);
  }

  async getComponents(productId: string) {
    const components = await this.db
      .select({
        componentId: productComponents.componentId,
        parentProductId: productComponents.parentProductId,
        childProductId: productComponents.childProductId,
        parentQuantity: productComponents.parentQuantity,
        quantity: productComponents.quantity,
        sequenceNumber: productComponents.sequenceNumber,
        fractionalBehavior: productComponents.fractionalBehavior,
        productNumber: coreProducts.productNumber,
        name: coreProducts.name,
        baseUom: coreProducts.baseUom,
        stateCode: coreProducts.stateCode,
      })
      .from(productComponents)
      .innerJoin(
        coreProducts,
        eq(productComponents.childProductId, coreProducts.productId),
      )
      .where(eq(productComponents.parentProductId, productId))
      .orderBy(productComponents.sequenceNumber, coreProducts.productNumber);

    return {
      data: components.map((c) => ({
        ...c,
        parentQuantity: toDecimal(c.parentQuantity).toNumber(),
        quantity: toDecimal(c.quantity).toNumber(),
      })),
    };
  }

  async getCostSummary(
    id: string,
    tx?: DrizzleDB,
  ): Promise<ProductCostSummaryResponseDto> {
    const db = tx || this.db;
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id,
      );
    if (!isUuid) {
      throw new NotFoundException(`Product '${id}' not found`);
    }

    const [product] = await db
      .select({
        productId: coreProducts.productId,
        standardCost: coreProducts.standardCost,
        weightedAverageCost: coreProducts.weightedAverageCost,
        listPrice: coreProducts.listPrice,
        tradePrice: coreProducts.tradePrice,
      })
      .from(coreProducts)
      .where(eq(coreProducts.productId, id))
      .limit(1);

    if (!product) {
      throw new NotFoundException(`Product '${id}' not found`);
    }

    // 1. Preferred or primary supplier
    const supplierRows = await db
      .select({
        vendorId: productSuppliers.vendorId,
        costPrice: productSuppliers.costPrice,
        discountPercent: productSuppliers.discountPercent,
        isPreferred: productSuppliers.isPreferred,
        vendorName: organizations.name,
        vendorNumber: suppliers.vendorNumber,
      })
      .from(productSuppliers)
      .innerJoin(suppliers, eq(productSuppliers.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .where(eq(productSuppliers.productId, id))
      .orderBy(
        desc(productSuppliers.isPreferred),
        desc(productSuppliers.createdOn),
      )
      .limit(1);

    const preferredSupplier = supplierRows[0] || null;

    // 2. Latest purchase order line
    const latestPoRows = await db
      .select({
        pricePerUnit: purchaseOrderLineItems.pricePerUnit,
        orderNumber: purchaseOrders.orderNumber,
        createdOn: purchaseOrders.createdOn,
        purchaseOrderId: purchaseOrders.purchaseOrderId,
        vendorName: organizations.name,
      })
      .from(purchaseOrderLineItems)
      .innerJoin(
        purchaseOrders,
        eq(
          purchaseOrderLineItems.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .where(eq(purchaseOrderLineItems.productId, id))
      .orderBy(desc(purchaseOrders.createdOn), desc(purchaseOrders.orderNumber))
      .limit(1);

    const latestPo = latestPoRows[0] || null;

    return {
      productId: product.productId,
      standardCost: product.standardCost
        ? new Decimal(product.standardCost).toFixed(2)
        : null,
      weightedAverageCost: product.weightedAverageCost
        ? new Decimal(product.weightedAverageCost).toFixed(2)
        : null,
      listPrice: product.listPrice
        ? new Decimal(product.listPrice).toFixed(2)
        : null,
      tradePrice: product.tradePrice
        ? new Decimal(product.tradePrice).toFixed(2)
        : null,
      preferredSupplierCost: preferredSupplier?.costPrice
        ? new Decimal(preferredSupplier.costPrice).toFixed(2)
        : null,
      preferredSupplierDiscount: preferredSupplier?.discountPercent
        ? new Decimal(preferredSupplier.discountPercent).toFixed(2)
        : null,
      preferredSupplierVendorId: preferredSupplier?.vendorId ?? null,
      preferredSupplierName: preferredSupplier?.vendorName ?? null,
      preferredSupplierVendorNumber: preferredSupplier?.vendorNumber ?? null,
      lastPurchasePrice: latestPo?.pricePerUnit
        ? new Decimal(latestPo.pricePerUnit).toFixed(2)
        : null,
      lastPurchaseDate: latestPo?.createdOn
        ? new Date(latestPo.createdOn).toISOString()
        : null,
      lastPurchaseOrderNumber: latestPo?.orderNumber ?? null,
      lastPurchaseVendorName: latestPo?.vendorName ?? null,
      lastPurchaseOrderId: latestPo?.purchaseOrderId ?? null,
    };
  }

  async getSettings(tx?: DrizzleDB) {
    const db = tx || this.db;
    const [settings] = await db.select().from(productSettings).limit(1);
    return settings || { productMetadataSchema: null };
  }

  async updateSettings(
    data: { productMetadataSchema?: Record<string, unknown> | null },
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;
    const [existing] = await db.select().from(productSettings).limit(1);

    if (!existing) {
      const [created] = await db
        .insert(productSettings)
        .values({
          productMetadataSchema: data.productMetadataSchema ?? null,
        })
        .returning();

      await emitEvent(db, {
        entityType: EntityType.PRODUCT_SETTINGS,
        entityId: created.settingsId,
        entityDisplayName: 'Product Settings',
        eventType: EventType.UPDATED,
        payload: { changes: data },
        actor: 'system',
      });

      return created;
    }

    const [updated] = await db
      .update(productSettings)
      .set({
        productMetadataSchema:
          data.productMetadataSchema !== undefined
            ? data.productMetadataSchema
            : existing.productMetadataSchema,
        modifiedOn: new Date(),
      })
      .where(eq(productSettings.settingsId, existing.settingsId))
      .returning();

    await emitEvent(db, {
      entityType: EntityType.PRODUCT_SETTINGS,
      entityId: existing.settingsId,
      entityDisplayName: 'Product Settings',
      eventType: EventType.UPDATED,
      payload: { changes: data },
      actor: 'system',
    });

    return updated;
  }

  async getServiceMembers(productId: string, tx?: DrizzleDB) {
    const db = tx || this.db;
    return db
      .select({
        memberId: projectResources.resourceId,
        productId: projectResources.serviceProductId,
        resourceId: projectResources.resourceId,
        resourceNumber: projectResources.resourceNumber,
        name: projectResources.name,
        resourceType: projectResources.resourceType,
        directUnitCost: projectResources.directUnitCost,
        unitPrice: projectResources.unitPrice,
        baseUom: projectResources.baseUom,
        userId: projectResources.userId,
        createdOn: projectResources.createdOn,
        username: users.username,
        displayName: users.displayName,
        email: users.email,
      })
      .from(projectResources)
      .leftJoin(users, eq(projectResources.userId, users.userId))
      .where(
        and(
          eq(projectResources.serviceProductId, productId),
          eq(projectResources.resourceType, RESOURCE_TYPE.PERSON),
        ),
      )
      .orderBy(
        asc(projectResources.name),
        asc(projectResources.resourceNumber),
      );
  }

  async addServiceMember(
    productId: string,
    resourceId: string,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;
    const [prod] = await db
      .select()
      .from(coreProducts)
      .where(eq(coreProducts.productId, productId))
      .limit(1);

    if (!prod) {
      throw new NotFoundException(`Product '${productId}' not found`);
    }

    if (prod.productType !== 'service') {
      throw new BadRequestException(
        `Product '${productId}' is not a service product`,
      );
    }

    const [res] = await db
      .select()
      .from(projectResources)
      .where(eq(projectResources.resourceId, resourceId))
      .limit(1);

    if (!res) {
      throw new NotFoundException(`Resource '${resourceId}' not found`);
    }

    if (res.resourceType !== RESOURCE_TYPE.PERSON) {
      throw new BadRequestException(
        `Only person resources can be assigned to a service product`,
      );
    }

    await db
      .update(projectResources)
      .set({
        serviceProductId: productId,
        modifiedOn: new Date(),
      })
      .where(eq(projectResources.resourceId, resourceId));

    await emitEvent(db, {
      entityType: EntityType.PRODUCT,
      entityId: productId,
      eventType: EventType.UPDATED,
      entityDisplayName: prod.name,
      payload: {
        action: 'service_member_added',
        productId,
        productName: prod.name,
        resourceId,
        resourceNumber: res.resourceNumber,
        resourceName: res.name,
      },
      actor,
    });

    const all = await this.getServiceMembers(productId, db);
    return all.find((m) => m.resourceId === resourceId);
  }

  async removeServiceMember(
    productId: string,
    resourceId: string,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;
    const [prod] = await db
      .select()
      .from(coreProducts)
      .where(eq(coreProducts.productId, productId))
      .limit(1);

    if (!prod) {
      throw new NotFoundException(`Product '${productId}' not found`);
    }

    const [res] = await db
      .select()
      .from(projectResources)
      .where(eq(projectResources.resourceId, resourceId))
      .limit(1);

    await db
      .update(projectResources)
      .set({
        serviceProductId: null,
        modifiedOn: new Date(),
      })
      .where(
        and(
          eq(projectResources.resourceId, resourceId),
          eq(projectResources.serviceProductId, productId),
        ),
      );

    await emitEvent(db, {
      entityType: EntityType.PRODUCT,
      entityId: productId,
      eventType: EventType.UPDATED,
      entityDisplayName: prod.name,
      payload: {
        action: 'service_member_removed',
        productId,
        productName: prod.name,
        resourceId,
        resourceNumber: res?.resourceNumber,
        resourceName: res?.name,
      },
      actor,
    });

    return { deleted: true, productId, resourceId };
  }
}
