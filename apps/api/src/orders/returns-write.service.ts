import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { SalesCreditNoteService } from '../invoices/sales-credit-note.service';
import { AppConfigService } from '../settings/app-config.service';

import {
  binContents,
  bins,
  customers as coreAccounts,
  products as coreProducts,
  customerGroups,
  locations,
  organizations,
  salesCreditNotes,
  salesEvents,
  salesOrderLineItems,
  salesOrderReturnLines,
  salesOrderReturns,
  salesOrders,
  taxCategories,
  zones,
} from '@herobm/db-schema';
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
import { AuditMode, calculateAuditTrail } from '../common/audit';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import {
  assertValidIsoTimestamp,
  assertValidUuid,
  parseCursorPagination,
  validateCursor,
  withCursorPagination,
} from '../common/pagination';
import { SalesReturnsListQueryDto } from './dto';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { GlService } from '../gl/gl.service';

import {
  getCommittedPerLine,
  findOrder as sharedFindOrder,
  findOrderLine as sharedFindOrderLine,
} from './shipment-helpers';

import {
  PUTAWAY_STATUS,
  type PutawayStatus,
  RETURN_RESOLUTION,
  RETURN_STATE,
  RETURN_TRANSITIONS as RETURN_STATE_TRANSITIONS,
  type ReturnState,
  SALES_ORDER_STATE,
  getValidStates,
} from '@herobm/shared';
import { getAccountingStrategy } from '../inventory/inventory-accounting';
import { InventoryMovementService } from '../inventory/inventory-movement.service';
import { getValuationStrategy } from '../inventory/valuation';
import {
  AddReturnLineDto,
  CreateReturnDto,
  ReceiveReturnDto,
  UpdateReturnDto,
  UpdateReturnLineDto,
} from './dto';
import { validateReturnQuantity } from './returns-math.utils';
import {
  buildReturnRequiresCreditCondition,
  generateReturnNumber,
  getAlreadyReturnedQty,
  recalculateSalesReturnWac,
} from './returns-write.utils';

const VALID_RETURN_STATES = getValidStates(RETURN_STATE_TRANSITIONS);

// DTOs imported from ./dto

@Injectable()
export class ReturnsWriteService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly glService: GlService,
    private readonly appConfig: AppConfigService,
    @Inject(forwardRef(() => SalesCreditNoteService))
    public readonly creditNoteService: SalesCreditNoteService,
    @Inject(forwardRef(() => InventoryMovementService))
    private readonly inventoryMovementService: InventoryMovementService,
  ) {}

  private readonly logger = new Logger(ReturnsWriteService.name);

  // -------------------------------------------------------------------------
  // CRUD Operations
  // -------------------------------------------------------------------------

  /** Allowed order states for creating a return (goods must be shipping or shipped). */
  private static readonly RETURNABLE_ORDER_STATES: readonly string[] = [
    SALES_ORDER_STATE.PICKING,
    SALES_ORDER_STATE.SHIPPED,
    SALES_ORDER_STATE.INVOICED,
  ];

  /**
   * Create a new return against an order that has been at least partially shipped.
   */
  async createReturn(
    salesOrderId: string,
    dto: CreateReturnDto,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const order = await this.findOrder(salesOrderId, innerTx);
        if (
          !ReturnsWriteService.RETURNABLE_ORDER_STATES.includes(order.stateCode)
        ) {
          throw new BadRequestException(
            `Cannot create a return against order in state '${order.stateCode}'. ` +
              `Order must be in one of: ${ReturnsWriteService.RETURNABLE_ORDER_STATES.join(', ')}.`,
          );
        }

        // Build shipped quantity map once (for all lines)
        const shippedMap = await getCommittedPerLine(innerTx, salesOrderId);

        // Validate all lines belong to this order and quantities are valid
        for (const line of dto.lines) {
          const orderLine = await this.findOrderLine(
            line.salesOrderLineId,
            salesOrderId,
            innerTx,
          );
          const alreadyReturned = await getAlreadyReturnedQty(
            innerTx,
            line.salesOrderLineId,
          );

          // Validate against shipped qty (not ordered qty)
          const shippedQty = shippedMap.get(line.salesOrderLineId) ?? 0;
          validateReturnQuantity(
            line.quantityReturned,
            shippedQty,
            alreadyReturned,
            orderLine.lineNumber,
          );

          if (line.returnFee) {
            const fee = new Decimal(line.returnFee);
            if (fee.isNegative()) {
              throw new BadRequestException(`Return fee cannot be negative`);
            }
          }
        }

        const returnNumber = await generateReturnNumber(innerTx);

        const [ret] = await innerTx
          .insert(salesOrderReturns)
          .values({
            returnNumber,
            salesOrderId,
            stateCode: RETURN_STATE.DRAFT,
            locationId: dto.locationId || order.fulfillmentLocationId,
            notes: dto.notes,
            createdBy: actor,
          })
          .returning();

        // Insert return lines
        const soLineIds = dto.lines.map((l) => l.salesOrderLineId);
        const lineDetailRows =
          soLineIds.length > 0
            ? await innerTx
                .select({
                  salesOrderLineId: salesOrderLineItems.salesOrderLineId,
                  productNumber: coreProducts.productNumber,
                  productName: coreProducts.name,
                  productDescription: salesOrderLineItems.productDescription,
                  pricePerUnit: salesOrderLineItems.pricePerUnit,
                  discountPercentage: salesOrderLineItems.discountPercentage,
                  taxCategoryId: salesOrderLineItems.taxCategoryId,
                })
                .from(salesOrderLineItems)
                .leftJoin(
                  coreProducts,
                  eq(salesOrderLineItems.productId, coreProducts.productId),
                )
                .where(inArray(salesOrderLineItems.salesOrderLineId, soLineIds))
            : [];

        const lineDetailMap = new Map(
          lineDetailRows.map((ld) => [ld.salesOrderLineId, ld]),
        );

        const lineValues = dto.lines.map((line) => {
          const lineDetails = lineDetailMap.get(line.salesOrderLineId);

          return {
            returnId: ret.returnId,
            salesOrderLineId: line.salesOrderLineId,
            quantityReturned: line.quantityReturned,
            reason: line.reason,
            resolution: line.resolution || RETURN_RESOLUTION.REFUND,
            returnFee: line.returnFee ?? '0',
            putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
            productNumber: lineDetails?.productNumber || null,
            productName:
              lineDetails?.productName ||
              lineDetails?.productDescription ||
              null,
            pricePerUnit: lineDetails?.pricePerUnit || '0',
            discountPercentage: lineDetails?.discountPercentage || '0',
            taxCategoryId: lineDetails?.taxCategoryId || null,
          };
        });

        if (lineValues.length > 0) {
          await innerTx.insert(salesOrderReturnLines).values(lineValues);
        }

        await emitEvent(innerTx, {
          entityType: EntityType.SALES_ORDER,
          entityId: salesOrderId,
          eventType: EventType.RETURN_CREATED,
          entityDisplayName: order.orderNumber,
          payload: {
            returnId: ret.returnId,
            returnNumber,
            lineCount: lineValues.length,
          },
          actor,
        });

        await emitEvent(innerTx, {
          entityType: EntityType.SALES_RETURN,
          entityId: ret.returnId,
          eventType: EventType.CREATED,
          entityDisplayName: returnNumber,
          payload: {
            salesOrderId,
            lineCount: lineValues.length,
          },
          actor,
        });

        return ret;
      },
    );

    this.logger.log(
      `Return created: ${result.returnNumber} for order ${salesOrderId} with ${dto.lines.length} lines by ${actor}`,
    );
    return result;
  }

  /**
   * Update return header fields (notes).
   */
  async updateReturn(
    returnId: string,
    dto: UpdateReturnDto,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const existing = await this.findReturn(returnId, tx);

    if (
      existing.stateCode !== RETURN_STATE.DRAFT &&
      existing.stateCode !== RETURN_STATE.CONFIRMED
    ) {
      throw new BadRequestException(
        `Cannot update return in state '${existing.stateCode}'. Must be draft or confirmed.`,
      );
    }

    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const audit = calculateAuditTrail(dto, existing, AuditMode.DIFF);

        const [updated] = await innerTx
          .update(salesOrderReturns)
          .set({
            ...audit.changes,
            modifiedOn: new Date(),
          })
          .where(eq(salesOrderReturns.returnId, returnId))
          .returning();

        if (audit.hasChanges) {
          const [order] = await innerTx
            .select({ orderNumber: salesOrders.orderNumber })
            .from(salesOrders)
            .where(eq(salesOrders.salesOrderId, existing.salesOrderId));
          await emitEvent(innerTx, {
            entityType: EntityType.SALES_ORDER,
            entityId: existing.salesOrderId,
            eventType: EventType.RETURN_UPDATED,
            entityDisplayName: order.orderNumber,
            payload: {
              returnId,
              returnNumber: existing.returnNumber,
              changes: audit.changes,
            },
            actor,
          });

          await emitEvent(innerTx, {
            entityType: EntityType.SALES_RETURN,
            entityId: returnId,
            eventType: EventType.UPDATED,
            entityDisplayName: existing.returnNumber,
            payload: audit.changes,
            actor,
          });
        }

        return updated;
      },
    );

    return result;
  }

  /**
   * Transition return state.
   */
  async changeReturnState(
    returnId: string,
    newState: string,
    actor: string,
    locationId?: string,
    tx?: DrizzleDB,
  ) {
    if (!VALID_RETURN_STATES.includes(newState)) {
      throw new BadRequestException(`Invalid return state: '${newState}'`);
    }

    const existing = await this.findReturn(returnId, tx);
    const allowed = RETURN_STATE_TRANSITIONS[existing.stateCode];

    if (!allowed || !allowed.includes(newState)) {
      throw new BadRequestException(
        `Cannot transition return from '${existing.stateCode}' to '${newState}'. ` +
          `Allowed transitions: ${allowed?.join(', ') || 'none'}`,
      );
    }

    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const [updated] = await innerTx
          .update(salesOrderReturns)
          .set({
            stateCode: newState as ReturnState,
            modifiedOn: new Date(),
          })
          .where(eq(salesOrderReturns.returnId, returnId))
          .returning();

        if (newState === RETURN_STATE.PROCESSED) {
          // 1. Generate Credit Note for refunded items if not already created
          const [existingCn] = await innerTx
            .select({ creditNoteId: salesCreditNotes.creditNoteId })
            .from(salesCreditNotes)
            .where(eq(salesCreditNotes.returnId, returnId))
            .limit(1);

          if (!existingCn) {
            await this.creditNoteService.createCreditNote(
              { returnId, lines: [] },
              actor,
              innerTx,
            );
          }
        }

        const [order] = await innerTx
          .select({ orderNumber: salesOrders.orderNumber })
          .from(salesOrders)
          .where(eq(salesOrders.salesOrderId, existing.salesOrderId));
        await emitEvent(innerTx, {
          entityType: EntityType.SALES_ORDER,
          entityId: existing.salesOrderId,
          eventType: EventType.STATUS_CHANGED,
          entityDisplayName: order.orderNumber,
          payload: {
            entity: 'return',
            entityId: returnId,
            from: existing.stateCode,
            to: newState,
            returnNumber: existing.returnNumber,
          },
          actor,
        });

        await emitEvent(innerTx, {
          entityType: EntityType.SALES_RETURN,
          entityId: returnId,
          eventType: EventType.STATUS_CHANGED,
          entityDisplayName: existing.returnNumber,
          payload: {
            from: existing.stateCode,
            to: newState,
          },
          actor,
        });

        return updated;
      },
    );

    this.logger.log(
      `Return ${existing.returnNumber} state: ${existing.stateCode} → ${newState} by ${actor}`,
    );

    return result;
  }

  /**
   * Add a line to an existing return.
   */
  async addReturnLine(
    returnId: string,
    dto: AddReturnLineDto,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const ret = await this.findReturn(returnId, innerTx);

        if (ret.stateCode !== RETURN_STATE.DRAFT) {
          throw new BadRequestException(
            `Cannot add lines to return in state '${ret.stateCode}'`,
          );
        }

        const _orderLine = await this.findOrderLine(
          dto.salesOrderLineId,
          ret.salesOrderId,
          innerTx,
        );
        const alreadyReturned = await getAlreadyReturnedQty(
          innerTx,
          dto.salesOrderLineId,
        );

        // Validate against shipped qty (not ordered qty)
        const shippedMap = await getCommittedPerLine(innerTx, ret.salesOrderId);
        const shippedQty = shippedMap.get(dto.salesOrderLineId) ?? 0;
        const requestedQty = parseFloat(dto.quantityReturned);

        if (requestedQty <= 0) {
          throw new BadRequestException(
            `Return quantity must be greater than 0`,
          );
        }

        if (requestedQty > shippedQty - alreadyReturned) {
          throw new BadRequestException(
            `Cannot return ${requestedQty}. Shipped: ${shippedQty}, already returned: ${alreadyReturned}, remaining returnable: ${shippedQty - alreadyReturned}`,
          );
        }

        if (dto.returnFee) {
          const fee = new Decimal(dto.returnFee);
          if (fee.isNegative()) {
            throw new BadRequestException(`Return fee cannot be negative`);
          }
        }

        const [line] = await innerTx
          .insert(salesOrderReturnLines)
          .values({
            returnId,
            salesOrderLineId: dto.salesOrderLineId,
            quantityReturned: dto.quantityReturned,
            reason: dto.reason,
            resolution: dto.resolution || RETURN_RESOLUTION.REFUND,
            returnFee: dto.returnFee ?? '0',
            quantityReceived: '0',
            putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
          })
          .returning();

        await innerTx
          .update(salesOrderReturns)
          .set({ modifiedOn: new Date() })
          .where(eq(salesOrderReturns.returnId, returnId));

        const [order] = await innerTx
          .select({ orderNumber: salesOrders.orderNumber })
          .from(salesOrders)
          .where(eq(salesOrders.salesOrderId, ret.salesOrderId));
        await emitEvent(innerTx, {
          entityType: EntityType.SALES_ORDER,
          entityId: ret.salesOrderId,
          eventType: EventType.RETURN_LINE_ADDED,
          entityDisplayName: order.orderNumber,
          payload: {
            returnId,
            returnLineId: line.returnLineId,
            salesOrderLineId: dto.salesOrderLineId,
            quantityReturned: dto.quantityReturned,
          },
          actor,
        });

        return line;
      },
    );

    return result;
  }

  /**
   * Fetch a return by ID (throws NotFoundException if missing).
   */
  async receiveReturnLines(
    returnId: string,
    dto: ReceiveReturnDto,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const ret = await this.findReturn(returnId, innerTx);

        if (
          ret.stateCode !== RETURN_STATE.CONFIRMED &&
          ret.stateCode !== RETURN_STATE.PARTIALLY_RECEIVED
        ) {
          throw new BadRequestException(
            `Cannot receive lines for return in state '${ret.stateCode}'`,
          );
        }

        const returnLines = await innerTx
          .select()
          .from(salesOrderReturnLines)
          .where(eq(salesOrderReturnLines.returnId, returnId));

        const linesToReceive = new Map<string, number>();
        for (const line of dto.lines) {
          const qty = parseFloat(line.quantityReceived);
          if (qty > 0) {
            linesToReceive.set(line.returnLineId, qty);
          }
        }

        if (linesToReceive.size === 0) {
          throw new BadRequestException('No quantities provided for receipt.');
        }

        const stockLines = [];
        let totalReturnCost = new Decimal(0);
        const valuationStrategy = getValuationStrategy(
          this.appConfig.valuationMethod(),
        );

        const soLineIds = returnLines.map((rl) => rl.salesOrderLineId);
        const orderLineRows =
          soLineIds.length > 0
            ? await innerTx
                .select()
                .from(salesOrderLineItems)
                .where(inArray(salesOrderLineItems.salesOrderLineId, soLineIds))
            : [];

        const orderLineMap = new Map(
          orderLineRows.map((ol) => [ol.salesOrderLineId, ol]),
        );

        const productIds = [
          ...new Set(
            orderLineRows
              .map((ol) => ol.productId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];

        const productRows =
          productIds.length > 0
            ? await innerTx
                .select({
                  productId: coreProducts.productId,
                  standardCost: coreProducts.standardCost,
                  weightedAverageCost: coreProducts.weightedAverageCost,
                  qoh: sql<number>`COALESCE((SELECT SUM(${binContents.actualQuantity}::numeric) FROM ${binContents} WHERE ${binContents.productId} = ${coreProducts.productId}), 0)`.mapWith(
                    Number,
                  ),
                })
                .from(coreProducts)
                .where(inArray(coreProducts.productId, productIds))
            : [];

        const productMap = new Map(productRows.map((p) => [p.productId, p]));

        for (const rl of returnLines) {
          const newlyReceived = linesToReceive.get(rl.returnLineId) || 0;
          if (newlyReceived > 0) {
            const expected = parseFloat(rl.quantityReturned);
            const previouslyReceived = parseFloat(rl.quantityReceived || '0');

            if (previouslyReceived + newlyReceived > expected) {
              throw new BadRequestException(
                `Cannot receive more than expected. Expected: ${expected}, Previously Received: ${previouslyReceived}, Attempting to Receive: ${newlyReceived}`,
              );
            }

            const orderLine = orderLineMap.get(rl.salesOrderLineId);

            if (orderLine) {
              stockLines.push({
                productId: orderLine.productId!,
                quantity: newlyReceived,
                uomCode: orderLine.unitOfMeasure,
                unitCost:
                  orderLine.unitCost != null
                    ? String(orderLine.unitCost)
                    : undefined,
              });

              // Calculate COGS
              const product = orderLine.productId
                ? productMap.get(orderLine.productId)
                : undefined;

              if (product) {
                const cost =
                  orderLine.unitCost != null
                    ? new Decimal(orderLine.unitCost).mul(
                        new Decimal(newlyReceived),
                      )
                    : new Decimal(
                        valuationStrategy.getCogs(
                          {
                            productId: product.productId,
                            standardCost: product.standardCost || '0',
                            weightedAverageCost:
                              product.weightedAverageCost || '0',
                          },
                          newlyReceived,
                        ),
                      );
                totalReturnCost = totalReturnCost.plus(cost);
              }
            }

            const updatedQty = (previouslyReceived + newlyReceived).toString();
            // Update quantity_received on the return line
            await innerTx
              .update(salesOrderReturnLines)
              .set({
                quantityReceived: updatedQty,
                putawayStatus: PUTAWAY_STATUS.PENDING_PUTAWAY,
              })
              .where(eq(salesOrderReturnLines.returnLineId, rl.returnLineId));
          }
        }

        if (stockLines.length > 0) {
          // Recalculate WAC for received return lines
          await recalculateSalesReturnWac(
            innerTx,
            stockLines,
            productMap,
            valuationStrategy,
          );

          // Receive into the CUSTOMER_RETURNS bin (HANDLING zone)
          const [returnsBin] = await innerTx
            .select({ binId: bins.binId })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(
              and(
                eq(bins.binNumber, 'CUSTOMER_RETURNS'),
                eq(zones.locationId, dto.locationId),
              ),
            )
            .limit(1);

          if (!returnsBin) {
            throw new BadRequestException(
              `No CUSTOMER_RETURNS bin found for location '${dto.locationId}'.`,
            );
          }

          const receiveLines = stockLines.map((line) => ({
            productId: line.productId,
            binId: returnsBin.binId,
            quantity: line.quantity,
            uomCode: line.uomCode || 'EA',
            unitCost: line.unitCost,
          }));

          await this.inventoryMovementService.recordInventoryMovement(innerTx, {
            entryNumber:
              'RET-' + ret.returnNumber + '-' + Date.now().toString().slice(-4),
            sourceType: 'SO_RETURN',
            sourceId: returnId,
            memo: `RMA Received to Returns Bin (Partial)`,
            userId: actor,
            lines: receiveLines,
          });

          // Post Inventory/COGS GL reversal via Accounting Strategy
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

          const [retOrder] = await innerTx
            .select({
              costCenterId: customerGroups.defaultCostCenterId,
              activityId: customerGroups.defaultActivityId,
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
              customerGroups,
              eq(coreAccounts.customerGroupId, customerGroups.customerGroupId),
            )
            .where(eq(salesOrders.salesOrderId, ret.salesOrderId));

          const retCostCenterId = retOrder?.costCenterId || undefined;
          const retActivityId = retOrder?.activityId || undefined;

          const returnGlWithDims = accountingStrategy.onSalesReturn({
            amount: totalReturnCost
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
              .toNumber(),
            memo: `Sales Return ${ret.returnNumber} (Partial)`,
            costCenterId: retCostCenterId,
            activityId: retActivityId,
          });

          if (returnGlWithDims) {
            await this.glService.postJournalEntry(
              returnGlWithDims.lines,
              {
                actor,
                entryDate: new Date().toISOString().slice(0, 10),
                sourceType: returnGlWithDims.sourceType,
                sourceId: returnId,
                memo: `Sales Return ${ret.returnNumber} (Partial)`,
              },
              innerTx,
            );
          }
        }

        // Check if fully received
        const updatedReturnLines = await innerTx
          .select()
          .from(salesOrderReturnLines)
          .where(eq(salesOrderReturnLines.returnId, returnId));

        let fullyReceived = true;
        for (const rl of updatedReturnLines) {
          if (
            parseFloat(rl.quantityReceived || '0') <
            parseFloat(rl.quantityReturned)
          ) {
            fullyReceived = false;
            break;
          }
        }

        const newState = fullyReceived
          ? RETURN_STATE.RECEIVED
          : RETURN_STATE.PARTIALLY_RECEIVED;

        if (ret.stateCode !== newState) {
          await this.changeReturnState(
            returnId,
            newState,
            actor,
            undefined,
            innerTx,
          );
        }

        // Emit event for received lines
        await emitEvent(innerTx as unknown as DrizzleDB, {
          entityType: EntityType.SALES_RETURN,
          entityId: returnId,
          eventType: EventType.UPDATED,
          entityDisplayName: ret.returnNumber,
          payload: {},
          actor,
        });

        return await this.findReturn(returnId, innerTx);
      },
    );

    return result;
  }

  /**
   * Update a return line.
   */
  async updateReturnLine(
    returnId: string,
    lineId: string,
    dto: UpdateReturnLineDto,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const result = await (tx || this.db).transaction(
      async (innerTx: DrizzleDB) => {
        const ret = await this.findReturn(returnId, innerTx);

        if (
          ret.stateCode !== RETURN_STATE.DRAFT &&
          ret.stateCode !== RETURN_STATE.CONFIRMED
        ) {
          throw new BadRequestException(
            `Cannot update lines on return in state '${ret.stateCode}'`,
          );
        }

        const existingLine = await this.findReturnLine(
          lineId,
          returnId,
          innerTx,
        );

        // Validate new quantity if changed
        if (dto.quantityReturned !== undefined) {
          const requestedQty = parseFloat(dto.quantityReturned);
          if (requestedQty <= 0) {
            throw new BadRequestException(
              `Return quantity must be greater than 0`,
            );
          }

          const _orderLine = await this.findOrderLine(
            existingLine.salesOrderLineId,
            ret.salesOrderId,
            innerTx,
          );
          const alreadyReturned = await getAlreadyReturnedQty(
            innerTx,
            existingLine.salesOrderLineId,
            returnId,
          );

          // Validate against shipped qty (not ordered qty)
          const shippedMap = await getCommittedPerLine(
            innerTx,
            ret.salesOrderId,
          );
          const shippedQty = shippedMap.get(existingLine.salesOrderLineId) ?? 0;

          if (requestedQty > shippedQty - alreadyReturned) {
            throw new BadRequestException(
              `Cannot return ${requestedQty}. Shipped: ${shippedQty}, already returned: ${alreadyReturned}, remaining returnable: ${shippedQty - alreadyReturned}`,
            );
          }
        }

        if (dto.returnFee !== undefined) {
          const fee = new Decimal(dto.returnFee);
          if (fee.isNegative()) {
            throw new BadRequestException(`Return fee cannot be negative`);
          }
        }

        const audit = calculateAuditTrail(dto, existingLine, AuditMode.DIFF);

        const [updated] = await innerTx
          .update(salesOrderReturnLines)
          .set({
            ...audit.changes,
          })
          .where(eq(salesOrderReturnLines.returnLineId, lineId))
          .returning();

        await innerTx
          .update(salesOrderReturns)
          .set({ modifiedOn: new Date() })
          .where(eq(salesOrderReturns.returnId, returnId));

        if (audit.hasChanges) {
          const [order] = await innerTx
            .select({ orderNumber: salesOrders.orderNumber })
            .from(salesOrders)
            .where(eq(salesOrders.salesOrderId, ret.salesOrderId));
          await emitEvent(innerTx, {
            entityType: EntityType.SALES_ORDER,
            entityId: ret.salesOrderId,
            eventType: EventType.RETURN_LINE_UPDATED,
            entityDisplayName: order.orderNumber,
            payload: {
              returnId,
              returnLineId: lineId,
              changes: audit.changes,
              previousValues: audit.previousValues,
            },
            actor,
          });
        }

        return updated;
      },
    );

    return result;
  }

  /**
   * Remove a return line.
   */
  async removeReturnLine(
    returnId: string,
    lineId: string,
    actor: string,
    tx?: DrizzleDB,
  ) {
    await (tx || this.db).transaction(async (innerTx: DrizzleDB) => {
      const ret = await this.findReturn(returnId, innerTx);

      if (
        ret.stateCode !== RETURN_STATE.DRAFT &&
        ret.stateCode !== RETURN_STATE.CONFIRMED
      ) {
        throw new BadRequestException(
          `Cannot remove lines from return in state '${ret.stateCode}'`,
        );
      }

      const existingLine = await this.findReturnLine(lineId, returnId, innerTx);

      await innerTx
        .delete(salesOrderReturnLines)
        .where(eq(salesOrderReturnLines.returnLineId, lineId));

      await innerTx
        .update(salesOrderReturns)
        .set({ modifiedOn: new Date() })
        .where(eq(salesOrderReturns.returnId, returnId));

      const [order] = await innerTx
        .select({ orderNumber: salesOrders.orderNumber })
        .from(salesOrders)
        .where(eq(salesOrders.salesOrderId, ret.salesOrderId));
      await emitEvent(innerTx, {
        entityType: EntityType.SALES_ORDER,
        entityId: ret.salesOrderId,
        eventType: EventType.RETURN_LINE_REMOVED,
        entityDisplayName: order.orderNumber,
        payload: {
          returnId,
          returnLineId: lineId,
          salesOrderLineId: existingLine.salesOrderLineId,
          quantityReturned: existingLine.quantityReturned,
        },
        actor,
      });
    });
  }

  /**
   * Get a single return with its lines.
   */
  async findOne(returnId: string) {
    const rows = await this.db
      .select({
        returnId: salesOrderReturns.returnId,
        returnNumber: salesOrderReturns.returnNumber,
        salesOrderId: salesOrderReturns.salesOrderId,
        orderNumber: salesOrders.orderNumber,
        customerId: salesOrders.customerId,
        customerName: organizations.name,
        stateCode: salesOrderReturns.stateCode,
        locationId: salesOrderReturns.locationId,
        locationName: locations.name,
        createdOn: salesOrderReturns.createdOn,
        createdBy: salesOrderReturns.createdBy,
        notes: salesOrderReturns.notes,
        currencyCode: salesOrders.currencyCode,
      })
      .from(salesOrderReturns)
      .innerJoin(
        salesOrders,
        eq(salesOrderReturns.salesOrderId, salesOrders.salesOrderId),
      )
      .leftJoin(
        coreAccounts,
        eq(salesOrders.customerId, coreAccounts.customerId),
      )
      .leftJoin(
        organizations,
        eq(coreAccounts.organizationId, organizations.organizationId),
      )
      .leftJoin(
        locations,
        eq(salesOrderReturns.locationId, locations.locationId),
      )
      .where(eq(salesOrderReturns.returnId, returnId))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException(`Return '${returnId}' not found`);
    }
    const ret = rows[0];

    const lines = await this.db
      .select({
        returnLineId: salesOrderReturnLines.returnLineId,
        salesOrderLineId: salesOrderReturnLines.salesOrderLineId,
        quantityReturned: salesOrderReturnLines.quantityReturned,
        reason: salesOrderReturnLines.reason,
        resolution: salesOrderReturnLines.resolution,
        returnFee: salesOrderReturnLines.returnFee,
        productId: sql<string>`coalesce(${coreProducts.productId}, ${salesOrderLineItems.productId})`,
        productNumber: sql<string>`coalesce(${coreProducts.productNumber}, ${salesOrderReturnLines.productNumber}, '')`,
        description: sql<string>`coalesce(${salesOrderReturnLines.productName}, ${salesOrderLineItems.productDescription}, ${coreProducts.name}, '')`,
        pricePerUnit: sql<string>`coalesce(${salesOrderReturnLines.pricePerUnit}, ${salesOrderLineItems.pricePerUnit}, '0')`,
        discountPercentage: sql<string>`coalesce(${salesOrderReturnLines.discountPercentage}, ${salesOrderLineItems.discountPercentage}, '0')`,
        taxRate: sql<string>`coalesce(${taxCategories.rate}, '0')`,
        putawayStatus: salesOrderReturnLines.putawayStatus,
      })
      .from(salesOrderReturnLines)
      .leftJoin(
        salesOrderLineItems,
        eq(
          salesOrderReturnLines.salesOrderLineId,
          salesOrderLineItems.salesOrderLineId,
        ),
      )
      .leftJoin(
        coreProducts,
        eq(salesOrderLineItems.productId, coreProducts.productId),
      )
      .leftJoin(
        taxCategories,
        eq(
          sql`coalesce(${salesOrderReturnLines.taxCategoryId}, ${salesOrderLineItems.taxCategoryId})`,
          taxCategories.taxCategoryId,
        ),
      )
      .where(eq(salesOrderReturnLines.returnId, returnId));

    const events = await this.db
      .select()
      .from(salesEvents)
      .where(eq(salesEvents.entityId, returnId))
      .orderBy(desc(salesEvents.createdOn));

    const creditNotes = await this.db
      .select({
        creditNoteId: salesCreditNotes.creditNoteId,
        creditNoteNumber: salesCreditNotes.creditNoteNumber,
        stateCode: salesCreditNotes.stateCode,
        createdOn: salesCreditNotes.createdOn,
        totalAmount: salesCreditNotes.totalAmount,
        taxAmount: salesCreditNotes.taxAmount,
        feeAmount: salesCreditNotes.feeAmount,
        outstandingAmount: salesCreditNotes.outstandingAmount,
      })
      .from(salesCreditNotes)
      .where(eq(salesCreditNotes.returnId, returnId));

    return {
      ...ret,
      lines,
      events,
      creditNotes,
      creditNoteNumber: creditNotes[0]?.creditNoteNumber ?? null,
    };
  }

  /**
   * List all returns for an order.
   */
  async findByOrder(salesOrderId: string) {
    const returns = await this.db
      .select()
      .from(salesOrderReturns)
      .where(eq(salesOrderReturns.salesOrderId, salesOrderId))
      .orderBy(salesOrderReturns.createdOn);

    const returnIds = returns.map((r) => r.returnId);
    const [allLines, allCreditNotes] =
      returnIds.length > 0
        ? await Promise.all([
            this.db
              .select()
              .from(salesOrderReturnLines)
              .where(inArray(salesOrderReturnLines.returnId, returnIds)),
            this.db
              .select({
                returnId: salesCreditNotes.returnId,
                creditNoteNumber: salesCreditNotes.creditNoteNumber,
              })
              .from(salesCreditNotes)
              .where(inArray(salesCreditNotes.returnId, returnIds)),
          ])
        : [[], []];

    const linesByReturnId = new Map<string, typeof allLines>();
    for (const l of allLines) {
      const list = linesByReturnId.get(l.returnId) || [];
      list.push(l);
      linesByReturnId.set(l.returnId, list);
    }

    const creditNoteByReturnId = new Map<string, string>();
    for (const cn of allCreditNotes) {
      if (cn.returnId) {
        creditNoteByReturnId.set(cn.returnId, cn.creditNoteNumber);
      }
    }

    return returns.map((ret) => ({
      ...ret,
      lines: linesByReturnId.get(ret.returnId) || [],
      creditNoteNumber: creditNoteByReturnId.get(ret.returnId) ?? null,
    }));
  }

  /**
   * List all returns globally, optionally filtered by state, location, search, and customer.
   */
  async findGlobal(
    query?: SalesReturnsListQueryDto | string,
    stateCode?: string,
    locationId?: string,
    requireCredit?: boolean,
  ) {
    const queryObj: SalesReturnsListQueryDto | undefined =
      typeof query === 'object' && query !== null ? query : undefined;
    const { limit, cursor, direction, searchTerm, customerId } =
      parseCursorPagination(queryObj);
    const validatedCursor = validateCursor(cursor, {
      createdOn: assertValidIsoTimestamp,
      returnId: assertValidUuid,
    });

    const targetState =
      (typeof query === 'string'
        ? query
        : (queryObj?.state ?? queryObj?.stateCode)) || stateCode;
    const targetLoc = queryObj?.locationId || locationId;
    const targetCustomer = queryObj?.customerId || customerId;
    const effectiveRequireCredit =
      requireCredit ?? queryObj?.requireCredit ?? false;

    const conditions = [];

    if (targetState) {
      const states = targetState.split(',');
      if (states.length === 1) {
        conditions.push(
          eq(salesOrderReturns.stateCode, targetState as ReturnState),
        );
      } else {
        conditions.push(
          inArray(salesOrderReturns.stateCode, states as ReturnState[]),
        );
      }
    }

    if (targetLoc) {
      conditions.push(
        or(
          eq(salesOrderReturns.locationId, targetLoc),
          eq(salesOrders.fulfillmentLocationId, targetLoc),
        ),
      );
    }

    if (targetCustomer) {
      conditions.push(eq(coreAccounts.customerId, targetCustomer));
    }

    if (searchTerm) {
      conditions.push(
        or(
          ilike(salesOrderReturns.returnNumber, searchTerm),
          ilike(salesOrderReturns.notes, searchTerm),
          ilike(salesOrders.orderNumber, searchTerm),
          ilike(coreAccounts.customerNumber, searchTerm),
          ilike(organizations.name, searchTerm),
        ),
      );
    }

    if (effectiveRequireCredit) {
      conditions.push(buildReturnRequiresCreditCondition());
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let qb = this.db
      .select({
        ...getTableColumns(salesOrderReturns),
        createdOnCursor: sql<string>`to_char(${salesOrderReturns.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        orderNumber: salesOrders.orderNumber,
        salesOrderNumber: salesOrders.orderNumber,
        customerId: coreAccounts.customerId,
        customerNumber: coreAccounts.customerNumber,
        customerName: organizations.name,
      })
      .from(salesOrderReturns)
      .leftJoin(
        salesOrders,
        eq(salesOrderReturns.salesOrderId, salesOrders.salesOrderId),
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
      .from(salesOrderReturns)
      .leftJoin(
        salesOrders,
        eq(salesOrderReturns.salesOrderId, salesOrders.salesOrderId),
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

    const {
      data: returns,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
      qb,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (q, c, dir) => {
        const cursorTs = sql`${c.createdOn}::timestamptz`;
        const dateOp = dir === 'next' ? sql`<` : sql`>`;
        const idOp = dir === 'next' ? sql`<` : sql`>`;
        const cursorCond = or(
          sql`${salesOrderReturns.createdOn} ${dateOp} ${cursorTs}`,
          and(
            sql`${salesOrderReturns.createdOn} = ${cursorTs}`,
            sql`${salesOrderReturns.returnId} ${idOp} ${c.returnId}`,
          ),
        );
        return q.where(whereClause ? and(whereClause, cursorCond) : cursorCond);
      },
      applyOrderBy: (q, dir) => {
        const order = dir === 'next' ? desc : asc;
        return q.orderBy(
          order(salesOrderReturns.createdOn),
          order(salesOrderReturns.returnId),
        );
      },
      encodeRow: (row) => ({
        createdOn: row.createdOnCursor,
        returnId: row.returnId,
      }),
    });

    if (returns.length === 0) {
      return { data: [], limit, total, nextCursor, prevCursor };
    }

    const returnIds = returns.map((r) => r.returnId);
    const linesQuery = await this.db
      .select({
        line: salesOrderReturnLines,
        productId: sql<string>`coalesce(${coreProducts.productId}, ${salesOrderLineItems.productId})`,
        productNumber: sql<string>`coalesce(${coreProducts.productNumber}, ${salesOrderReturnLines.productNumber}, '')`,
        productDescription: sql<string>`coalesce(${salesOrderReturnLines.productName}, ${salesOrderLineItems.productDescription}, ${coreProducts.name}, '')`,
        pricePerUnit: sql<string>`coalesce(${salesOrderReturnLines.pricePerUnit}, ${salesOrderLineItems.pricePerUnit}, '0')`,
        discountPercentage: sql<string>`coalesce(${salesOrderReturnLines.discountPercentage}, ${salesOrderLineItems.discountPercentage}, '0')`,
        taxRate: sql<string>`coalesce(${taxCategories.rate}, '0')`,
      })
      .from(salesOrderReturnLines)
      .leftJoin(
        salesOrderLineItems,
        eq(
          salesOrderReturnLines.salesOrderLineId,
          salesOrderLineItems.salesOrderLineId,
        ),
      )
      .leftJoin(
        coreProducts,
        eq(salesOrderLineItems.productId, coreProducts.productId),
      )
      .leftJoin(
        taxCategories,
        eq(
          sql`coalesce(${salesOrderReturnLines.taxCategoryId}, ${salesOrderLineItems.taxCategoryId})`,
          taxCategories.taxCategoryId,
        ),
      )
      .where(inArray(salesOrderReturnLines.returnId, returnIds));

    const linesByReturn = new Map<
      string,
      (typeof salesOrderReturnLines.$inferSelect & {
        productId: string | null;
        productNumber: string;
        productDescription: string;
        pricePerUnit: string;
        discountPercentage: string;
        taxRate: string;
      })[]
    >();
    for (const l of linesQuery) {
      const rId = l.line.returnId;
      if (!linesByReturn.has(rId)) linesByReturn.set(rId, []);
      linesByReturn.get(rId)!.push({
        ...l.line,
        productId: l.productId,
        productNumber: l.productNumber,
        productDescription: l.productDescription,
        pricePerUnit: l.pricePerUnit,
        discountPercentage: l.discountPercentage,
        taxRate: l.taxRate,
      });
    }

    const result = returns.map(({ createdOnCursor: _c, ...r }) => ({
      ...r,
      lines: linesByReturn.get(r.returnId) || [],
    }));

    return {
      data: result,
      limit,
      total,
      nextCursor,
      prevCursor,
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async findOrder(salesOrderId: string, tx?: DrizzleDB) {
    return sharedFindOrder(tx || this.db, salesOrderId);
  }

  private async findOrderLine(
    lineId: string,
    salesOrderId: string,
    tx?: DrizzleDB,
  ) {
    return sharedFindOrderLine(tx || this.db, lineId, salesOrderId);
  }

  private async findReturn(returnId: string, tx?: DrizzleDB) {
    const db = tx || this.db;
    const rows = await db
      .select()
      .from(salesOrderReturns)
      .where(eq(salesOrderReturns.returnId, returnId))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException(`Return '${returnId}' not found`);
    }
    return rows[0];
  }

  private async findReturnLine(
    lineId: string,
    returnId: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;
    const rows = await db
      .select()
      .from(salesOrderReturnLines)
      .where(eq(salesOrderReturnLines.returnLineId, lineId))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException(`Return line '${lineId}' not found`);
    }

    if (rows[0].returnId !== returnId) {
      throw new BadRequestException(
        `Return line '${lineId}' does not belong to return '${returnId}'`,
      );
    }

    return rows[0];
  }

  /**
   * Updates putaway status and optional resolution reason on a sales return line.
   */
  async updateReturnLinePutawayStatus(
    tx: DrizzleDB,
    returnLineId: string,
    putawayStatus: string,
    reason?: string,
    actor: string = 'system',
  ) {
    const [line] = await tx
      .select({
        returnLineId: salesOrderReturnLines.returnLineId,
        returnId: salesOrderReturnLines.returnId,
        returnNumber: salesOrderReturns.returnNumber,
      })
      .from(salesOrderReturnLines)
      .innerJoin(
        salesOrderReturns,
        eq(salesOrderReturnLines.returnId, salesOrderReturns.returnId),
      )
      .where(eq(salesOrderReturnLines.returnLineId, returnLineId));

    if (!line) {
      throw new NotFoundException(`Return line ${returnLineId} not found`);
    }

    await tx
      .update(salesOrderReturnLines)
      .set({
        putawayStatus: putawayStatus as PutawayStatus,
        ...(reason ? { reason } : {}),
      })
      .where(eq(salesOrderReturnLines.returnLineId, returnLineId));

    await emitEvent(tx, {
      entityType: EntityType.SALES_RETURN,
      entityId: line.returnId,
      eventType: EventType.UPDATED,
      entityDisplayName: line.returnNumber,
      actor,
      payload: {
        returnLineId,
        putawayStatus,
        reason,
      },
    });
  }
}
