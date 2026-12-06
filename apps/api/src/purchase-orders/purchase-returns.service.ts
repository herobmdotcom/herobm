import {
  organizations,
  purchaseOrderLineItems,
  purchaseOrderReturnLines,
  purchaseOrderReturns,
  purchaseOrderReturnShipmentLines,
  purchaseOrderReturnShipments,
  purchaseOrders,
  suppliers,
} from '@herobm/db-schema';
import {
  getValidStates,
  PURCHASE_ORDER_STATE,
  PURCHASE_RETURN_SHIPMENT_STATE,
  PURCHASE_RETURN_STATE,
  PURCHASE_RETURN_TRANSITIONS,
  PurchaseReturnShipmentState,
  PurchaseReturnState,
  toDecimal,
} from '@herobm/shared';
import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { GlService } from '../gl/gl.service';
import { getAccountingStrategy } from '../inventory/inventory-accounting';
import { InventoryMovementService } from '../inventory/inventory-movement.service';
import { AppConfigService } from '../settings/app-config.service';
import {
  CreatePurchaseReturnDto,
  PurchaseReturnListQueryDto,
  ShipPurchaseReturnDto,
} from './dto';
import { evaluatePOLifecycleRules } from './purchase-order-lifecycle-rules';
import { PurchaseOrdersWriteService } from './purchase-orders-write.service';
import {
  buildPurchaseReturnsGlobalWhereClause,
  executeStageReturnMovements,
  executeUnshipReturnMovements,
  executeUnstageReturnMovements,
  findOnePurchaseReturn,
  findReturnsByPurchaseOrder,
  generateReturnNumber,
  generateShipmentNumber,
  getSupplierReturnsBinId,
  recalculateShipReturnWac,
} from './purchase-returns.utils';

const VALID_RETURN_STATES = getValidStates(PURCHASE_RETURN_TRANSITIONS);

@Injectable()
export class PurchaseReturnsService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly appConfig: AppConfigService,
    private readonly glService: GlService,
    private readonly inventoryMovementService: InventoryMovementService,
    @Inject(forwardRef(() => PurchaseOrdersWriteService))
    private readonly purchaseOrdersWriteService: PurchaseOrdersWriteService,
  ) {}

  private readonly logger = new Logger(PurchaseReturnsService.name);

  async findGlobal(query?: PurchaseReturnListQueryDto) {
    const normalizedQuery: PurchaseReturnListQueryDto = {
      ...query,
      q: query?.q ?? query?.search,
    };
    const { limit, cursor, direction, searchTerm, supplierId, states } =
      parseCursorPagination(normalizedQuery);
    const validatedCursor = validateCursor(cursor, {
      createdOn: assertValidIsoTimestamp,
      returnId: assertValidUuid,
    });

    const whereClause = buildPurchaseReturnsGlobalWhereClause({
      states,
      supplierId,
      searchTerm,
      requireDebitNote: query?.requireDebitNote,
    });

    let qb = this.db
      .select({
        returnId: purchaseOrderReturns.returnId,
        returnNumber: purchaseOrderReturns.returnNumber,
        stateCode: purchaseOrderReturns.stateCode,
        createdOn: purchaseOrderReturns.createdOn,
        createdOnCursor: sql<string>`to_char(${purchaseOrderReturns.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        notes: purchaseOrderReturns.notes,
        orderNumber: purchaseOrders.orderNumber,
        purchaseOrderId: purchaseOrders.purchaseOrderId,
        vendorId: suppliers.vendorId,
        vendorCode: suppliers.vendorNumber,
        vendorName: organizations.name,
        debitNoteId: sql<string | null>`(
          SELECT pdn.debit_note_id
          FROM herobm_core.purchase_debit_notes pdn
          WHERE pdn.return_id = ${purchaseOrderReturns.returnId}
          ORDER BY pdn.created_on DESC
          LIMIT 1
        )`,
        debitNoteNumber: sql<string | null>`(
          SELECT pdn.debit_note_number
          FROM herobm_core.purchase_debit_notes pdn
          WHERE pdn.return_id = ${purchaseOrderReturns.returnId}
          ORDER BY pdn.created_on DESC
          LIMIT 1
        )`,
        debitNoteState: sql<string | null>`(
          SELECT pdn.state_code
          FROM herobm_core.purchase_debit_notes pdn
          WHERE pdn.return_id = ${purchaseOrderReturns.returnId}
          ORDER BY pdn.created_on DESC
          LIMIT 1
        )`,
        debitNoteTotalAmount: sql<string | null>`(
          SELECT (COALESCE(pdn.total_amount, 0) + COALESCE(pdn.tax_amount, 0) - COALESCE(pdn.fee_amount, 0))::text
          FROM herobm_core.purchase_debit_notes pdn
          WHERE pdn.return_id = ${purchaseOrderReturns.returnId}
          ORDER BY pdn.created_on DESC
          LIMIT 1
        )`,
      })
      .from(purchaseOrderReturns)
      .leftJoin(
        purchaseOrders,
        eq(
          purchaseOrderReturns.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .$dynamic();

    if (whereClause) {
      qb = qb.where(whereClause);
    }

    let countQb = this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(purchaseOrderReturns)
      .leftJoin(
        purchaseOrders,
        eq(
          purchaseOrderReturns.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .$dynamic();
    if (whereClause) {
      countQb = countQb.where(whereClause);
    }
    const [{ count }] = await countQb;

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
        const cursorTs = sql`${c.createdOn}::timestamptz`;
        const cursorCond =
          dir === 'next'
            ? or(
                sql`${purchaseOrderReturns.createdOn} < ${cursorTs}`,
                and(
                  sql`${purchaseOrderReturns.createdOn} = ${cursorTs}`,
                  sql`${purchaseOrderReturns.returnId} < ${c.returnId}`,
                ),
              )
            : or(
                sql`${purchaseOrderReturns.createdOn} > ${cursorTs}`,
                and(
                  sql`${purchaseOrderReturns.createdOn} = ${cursorTs}`,
                  sql`${purchaseOrderReturns.returnId} > ${c.returnId}`,
                ),
              );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return q.orderBy(
          orderFn(purchaseOrderReturns.createdOn),
          orderFn(purchaseOrderReturns.returnId),
        );
      },
      encodeRow: (row) => ({
        createdOn: row.createdOnCursor,
        returnId: row.returnId,
      }),
    });

    return {
      data: rows.map(({ createdOnCursor: _c, ...rest }) => rest),
      limit,
      total: Number(count || 0),
      nextCursor,
      prevCursor,
    };
  }

  async createReturn(
    purchaseOrderId: string,
    dto: CreatePurchaseReturnDto,
    actor: string,
  ) {
    const [order] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, purchaseOrderId))
      .limit(1);

    if (!order) throw new NotFoundException('Purchase order not found');

    if (
      order.stateCode !== PURCHASE_ORDER_STATE.RECEIVED &&
      order.stateCode !== PURCHASE_ORDER_STATE.PARTIALLY_RECEIVED &&
      order.stateCode !== PURCHASE_ORDER_STATE.INVOICED
    ) {
      throw new BadRequestException(
        'Cannot return against a PO that has no receptions.',
      );
    }

    const returnNumber = await generateReturnNumber(this.db);

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const [ret] = await tx
        .insert(purchaseOrderReturns)
        .values({
          returnNumber,
          purchaseOrderId,
          stateCode: PURCHASE_RETURN_STATE.DRAFT,
          notes: dto.notes,
          createdBy: actor,
        })
        .returning();

      const lineValues = dto.lines.map((line) => ({
        returnId: ret.returnId,
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantityReturned: line.quantityReturned,
        reason: line.reason,
        returnFee: line.returnFee ?? '0',
        sourceBinId: line.sourceBinId || null,
      }));

      if (lineValues.length > 0) {
        await tx.insert(purchaseOrderReturnLines).values(lineValues);
      }

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: purchaseOrderId,
        eventType: EventType.RETURN_CREATED,
        entityDisplayName: order.orderNumber,
        payload: { returnId: ret.returnId, returnNumber },
        actor,
      });

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_RETURN,
        entityId: ret.returnId,
        eventType: EventType.CREATED,
        entityDisplayName: returnNumber,
        payload: {
          purchaseOrderId,
          lineCount: lineValues.length,
        },
        actor,
      });

      return ret;
    });

    return result;
  }

  async findByOrder(purchaseOrderId: string) {
    return findReturnsByPurchaseOrder(this.db, purchaseOrderId);
  }

  async findOne(returnId: string) {
    return findOnePurchaseReturn(this.db, returnId);
  }

  async stageReturn(returnId: string, actor: string) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (ret.stateCode !== PURCHASE_RETURN_STATE.DRAFT) {
      throw new BadRequestException(
        'Return must be in DRAFT state to be staged',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    const returnLines = await this.db
      .select()
      .from(purchaseOrderReturnLines)
      .where(eq(purchaseOrderReturnLines.returnId, returnId));

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      // Move inventory from warehouse storage bins INTO SUPPLIER_RETURNS bin
      if (po.deliveryLocationId && returnLines.length > 0) {
        const supplierReturnsBinId = await getSupplierReturnsBinId(
          tx,
          po.deliveryLocationId,
        );

        const poLineIds = returnLines.map((rl) => rl.purchaseOrderLineId);
        const orderLineRows =
          poLineIds.length > 0
            ? await tx
                .select()
                .from(purchaseOrderLineItems)
                .where(
                  inArray(
                    purchaseOrderLineItems.purchaseOrderLineId,
                    poLineIds,
                  ),
                )
            : [];

        const orderLinesMap = new Map(
          orderLineRows.map((ol) => [ol.purchaseOrderLineId, ol]),
        );

        await executeStageReturnMovements(
          tx,
          returnLines,
          orderLinesMap,
          supplierReturnsBinId,
          returnId,
          actor,
          this.inventoryMovementService,
        );
      }

      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.STAGED,
        actor,
        tx,
      );

      // @herobm-skip-audit
      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: po.purchaseOrderId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: po.orderNumber,
        payload: {
          entity: 'return',
          entityId: returnId,
          returnNumber: ret.returnNumber,
          from: ret.stateCode,
          to: PURCHASE_RETURN_STATE.STAGED,
        },
        actor,
      });

      return updated;
    });

    return result;
  }

  async unstageReturn(returnId: string, actor: string) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (ret.stateCode !== PURCHASE_RETURN_STATE.STAGED) {
      throw new BadRequestException(
        'Return must be in STAGED state to be unstaged',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    const returnLines = await this.db
      .select()
      .from(purchaseOrderReturnLines)
      .where(eq(purchaseOrderReturnLines.returnId, returnId));

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      if (po.deliveryLocationId && returnLines.length > 0) {
        const supplierReturnsBinId = await getSupplierReturnsBinId(
          tx,
          po.deliveryLocationId,
        );

        const poLineIds = returnLines.map((rl) => rl.purchaseOrderLineId);
        const orderLineRows =
          poLineIds.length > 0
            ? await tx
                .select()
                .from(purchaseOrderLineItems)
                .where(
                  inArray(
                    purchaseOrderLineItems.purchaseOrderLineId,
                    poLineIds,
                  ),
                )
            : [];

        const orderLinesMap = new Map(
          orderLineRows.map((ol) => [ol.purchaseOrderLineId, ol]),
        );

        await executeUnstageReturnMovements(
          tx,
          returnLines,
          orderLinesMap,
          supplierReturnsBinId,
          returnId,
          actor,
          this.inventoryMovementService,
        );
      }

      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.DRAFT,
        actor,
        tx,
      );

      // @herobm-skip-audit
      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: po.purchaseOrderId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: po.orderNumber,
        payload: {
          entity: 'return',
          entityId: returnId,
          returnNumber: ret.returnNumber,
          from: ret.stateCode,
          to: PURCHASE_RETURN_STATE.DRAFT,
        },
        actor,
      });

      return updated;
    });

    return result;
  }

  async cancelReturn(returnId: string, actor: string) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (
      ret.stateCode !== PURCHASE_RETURN_STATE.DRAFT &&
      ret.stateCode !== PURCHASE_RETURN_STATE.STAGED
    ) {
      throw new BadRequestException(
        'Only DRAFT or STAGED returns can be cancelled',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.CANCELLED,
        actor,
        tx,
      );

      // @herobm-skip-audit - DB write is performed by changePurchaseReturnState, emitting cross-entity event here

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: po.purchaseOrderId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: po.orderNumber,
        payload: {
          entity: 'return',
          entityId: returnId,
          returnNumber: ret.returnNumber,
          from: ret.stateCode,
          to: PURCHASE_RETURN_STATE.CANCELLED,
        },
        actor,
      });

      return updated;
    });

    return result;
  }

  async shipReturn(
    returnId: string,
    actor: string,
    dto?: ShipPurchaseReturnDto,
  ) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (ret.stateCode !== PURCHASE_RETURN_STATE.STAGED) {
      throw new BadRequestException(
        'Return must be STAGED before it can be shipped',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      // 1. Mark Return as SHIPPED
      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.SHIPPED,
        actor,
        tx,
      );

      // 2. Create the shipment record
      const shipmentNumber = await generateShipmentNumber(tx);
      const [shipment] = await tx
        .insert(purchaseOrderReturnShipments)
        .values({
          shipmentNumber,
          returnId,
          stateCode: PURCHASE_RETURN_SHIPMENT_STATE.DISPATCHED,
          fulfillmentLocationId: po.deliveryLocationId,
          trackingNumber: dto?.trackingNumber || null,
          notes: dto?.notes || null,
          createdBy: actor,
        })
        .returning();

      const returnLines = await tx
        .select()
        .from(purchaseOrderReturnLines)
        .where(eq(purchaseOrderReturnLines.returnId, returnId));

      const shipmentLineValues = returnLines.map((rl) => ({
        shipmentId: shipment.shipmentId,
        returnLineId: rl.returnLineId,
        quantityShipped: rl.quantityReturned,
      }));

      if (shipmentLineValues.length > 0) {
        await tx
          .insert(purchaseOrderReturnShipmentLines)
          .values(shipmentLineValues);
      }

      // 3. Deduct inventory from SUPPLIER_RETURNS bin
      const poLineIds = returnLines.map((rl) => rl.purchaseOrderLineId);
      const orderLineRows =
        poLineIds.length > 0
          ? await tx
              .select()
              .from(purchaseOrderLineItems)
              .where(
                inArray(purchaseOrderLineItems.purchaseOrderLineId, poLineIds),
              )
          : [];

      const orderLinesMap = new Map(
        orderLineRows.map((ol) => [ol.purchaseOrderLineId, ol]),
      );

      const stockLines = [];
      for (const rl of returnLines) {
        const orderLine = orderLinesMap.get(rl.purchaseOrderLineId);

        if (orderLine) {
          stockLines.push({
            productId: orderLine.productId,
            quantity: rl.quantityReturned,
            uomCode: orderLine.unitOfMeasure,
            unitCost: orderLine.pricePerUnit
              ? String(orderLine.pricePerUnit)
              : undefined,
          });
        }
      }

      if (po.deliveryLocationId) {
        const supplierReturnsBinId = await getSupplierReturnsBinId(
          tx,
          po.deliveryLocationId,
        );

        const validStockLines = stockLines.filter(
          (l) => l.productId != null,
        ) as {
          productId: string;
          quantity: string;
          uomCode: string;
          unitCost?: string;
        }[];

        const moveLines = validStockLines.map((line) => ({
          productId: line.productId,
          binId: supplierReturnsBinId,
          quantity: toDecimal(line.quantity).negated().toNumber(), // negative quantity for removing from inventory
          uomCode: line.uomCode,
          unitCost: line.unitCost,
        }));

        if (moveLines.length > 0) {
          const valuationMethodCode =
            this.appConfig?.valuationMethod?.() || 'weighted_average';
          await recalculateShipReturnWac(tx, moveLines, valuationMethodCode);

          await this.inventoryMovementService.recordInventoryMovement(tx, {
            entryNumber:
              'RSH-' +
              shipment.shipmentNumber +
              '-' +
              Date.now().toString().slice(-4),
            sourceType: 'PO_RETURN',
            sourceId: returnId,
            memo: 'Return shipped to Supplier',
            userId: actor,
            lines: moveLines,
          });
        }
      }

      // Decrement PO quantity Received
      let totalValueReturned = new Decimal(0);
      const aggregatedReturns = new Map<string, number>();

      for (const rl of returnLines) {
        // Calculate financial value of return
        const orderLine = orderLinesMap.get(rl.purchaseOrderLineId);

        if (orderLine && orderLine.pricePerUnit) {
          totalValueReturned = totalValueReturned.plus(
            new Decimal(orderLine.pricePerUnit).mul(rl.quantityReturned || 0),
          );
        }

        const qty = new Decimal(rl.quantityReturned || 0).toNumber();
        aggregatedReturns.set(
          rl.purchaseOrderLineId,
          new Decimal(aggregatedReturns.get(rl.purchaseOrderLineId) || 0)
            .plus(qty)
            .toNumber(),
        );
      }

      const returnEntries = Array.from(aggregatedReturns.entries());
      if (returnEntries.length > 0) {
        await this.purchaseOrdersWriteService.revertReceiptQuantities(
          tx,
          returnEntries.map(([poLineId, qty]) => ({
            purchaseOrderLineId: poLineId,
            quantity: Number(qty),
          })),
          actor,
        );
      }

      // 4. Financial Integration (GL)
      if (totalValueReturned.greaterThan(0)) {
        const accountingStrategy = getAccountingStrategy(
          this.appConfig.inventoryAccountingMode(),
          {
            inventoryAccountId: this.appConfig.defaultInventoryAccountId(),
            grniAccountId: this.appConfig.defaultGrniAccountId(),
            cogsAccountId: this.appConfig.defaultCogsAccountId(),
            shrinkageAccountId: this.appConfig.defaultShrinkageAccountId(),
            ppvAccountId: this.appConfig.defaultPpvAccountId(),
          },
        );

        const glResult = accountingStrategy.onSupplierReturn({
          amount: totalValueReturned.toDecimalPlaces(2).toNumber(),
          memo: `Supplier Return ${ret.returnNumber}`,
          partyType: 'supplier',
          partyId: po.vendorId || undefined,
        });

        if (glResult) {
          await this.glService.postJournalEntry(
            glResult.lines,
            {
              actor,
              entryDate: new Date().toISOString().slice(0, 10),
              sourceType: glResult.sourceType,
              sourceId: returnId,
              memo: `Supplier Return ${ret.returnNumber}`,
            },

            tx as unknown as DrizzleDB,
          );
        }
      }

      // 5. Evaluate PO Lifecycle Engine for Reversal
      await evaluatePOLifecycleRules(
        tx as unknown as DrizzleDB,
        po.purchaseOrderId,
        {
          entity: 'purchase_return',
          action: 'shipped',
          id: returnId,
        },
        actor,
      );

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: po.purchaseOrderId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: po.orderNumber,
        payload: {
          entity: 'return',
          entityId: returnId,
          returnNumber: ret.returnNumber,
          from: ret.stateCode,
          to: PURCHASE_RETURN_STATE.SHIPPED,
        },
        actor,
      });

      return updated;
    });

    return result;
  }

  async unshipReturn(returnId: string, actor: string) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (ret.stateCode !== PURCHASE_RETURN_STATE.SHIPPED) {
      throw new BadRequestException(
        'Return must be in SHIPPED state to be unshipped',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    const returnLines = await this.db
      .select()
      .from(purchaseOrderReturnLines)
      .where(eq(purchaseOrderReturnLines.returnId, returnId));

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      // 1. Re-add stock back into SUPPLIER_RETURNS bin
      if (po.deliveryLocationId && returnLines.length > 0) {
        await executeUnshipReturnMovements({
          tx,
          deliveryLocationId: po.deliveryLocationId,
          returnId,
          returnLines,
          actor,
          valuationMethodCode:
            this.appConfig?.valuationMethod?.() || 'weighted_average',
          purchaseOrdersWriteService: this.purchaseOrdersWriteService,
          inventoryMovementService: this.inventoryMovementService,
        });
      }

      // 2. Mark shipment record as cancelled
      await this.changePurchaseReturnShipmentState(
        returnId,
        PURCHASE_RETURN_SHIPMENT_STATE.CANCELLED,
        actor,
        tx,
      );

      // 3. Change state to STAGED
      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.STAGED,
        actor,
        tx,
      );

      // @herobm-skip-audit - DB write is performed by changePurchaseReturnState, emitting cross-entity event here
      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: po.purchaseOrderId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: po.orderNumber,
        payload: {
          entity: 'return',
          entityId: returnId,
          returnNumber: ret.returnNumber,
          from: ret.stateCode,
          to: PURCHASE_RETURN_STATE.STAGED,
        },
        actor,
      });

      return updated;
    });

    return result;
  }

  async changePurchaseReturnState(
    returnId: string,
    newState: PurchaseReturnState,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;

    if (!VALID_RETURN_STATES.includes(newState)) {
      throw new BadRequestException(
        `Invalid purchase return state: '${newState}'`,
      );
    }

    const [ret] = await db
      .select({ stateCode: purchaseOrderReturns.stateCode })
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId));

    if (!ret) {
      throw new NotFoundException(`Purchase Return ${returnId} not found`);
    }

    const allowed = PURCHASE_RETURN_TRANSITIONS[ret.stateCode];
    if (!allowed || !allowed.includes(newState)) {
      throw new BadRequestException(
        `Cannot transition purchase return from '${ret.stateCode}' to '${newState}'. Allowed transitions: ${allowed?.join(', ') || 'none'}`,
      );
    }

    const [updated] = await db
      .update(purchaseOrderReturns)
      .set({ stateCode: newState, modifiedOn: new Date() })
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .returning();

    if (updated) {
      await emitEvent(db, {
        entityType: EntityType.PURCHASE_RETURN,
        entityId: returnId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: updated.returnNumber,
        payload: {
          from: ret.stateCode,
          to: newState,
        },
        actor,
      });
    }

    return updated;
  }

  // @herobm-skip-audit - Internal helper updating shipment record state within active return workflows
  async changePurchaseReturnShipmentState(
    returnId: string,
    newState: PurchaseReturnShipmentState,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;
    const [updated] = await db
      .update(purchaseOrderReturnShipments)
      .set({ stateCode: newState })
      .where(eq(purchaseOrderReturnShipments.returnId, returnId))
      .returning();
    return updated;
  }

  /**
   * Resolve a purchase return without issuing a debit note.
   * @herobm-skip-audit - State transition delegated to changePurchaseReturnState which emits EventType.STATUS_CHANGED
   */
  async resolveWithoutDebitNote(
    returnId: string,
    notes?: string,
    actor: string = 'finance',
  ) {
    const [existing] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, returnId))
      .limit(1);

    if (!existing) throw new NotFoundException('Purchase Return not found');

    const updatedNotes = notes
      ? `${existing.notes ? existing.notes + ' | ' : ''}${notes}`
      : existing.notes || 'Marked as resolved without debit note';

    return await this.db.transaction(async (tx: DrizzleDB) => {
      await tx
        .update(purchaseOrderReturns)
        .set({
          notes: updatedNotes,
          modifiedOn: new Date(),
        })
        .where(eq(purchaseOrderReturns.returnId, returnId));

      const updated = await this.changePurchaseReturnState(
        returnId,
        PURCHASE_RETURN_STATE.CANCELLED,
        actor,
        tx,
      );

      return updated;
    });
  }
}
