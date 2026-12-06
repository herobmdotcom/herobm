import {
  binContents,
  bins,
  goodsReceived,
  goodsReceivedLines,
  inventoryEntries,
  inventoryLedger,
  products,
  projects,
  purchaseOrderLineItems,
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
  BIN_TYPE,
  MATCH_STATUS,
  PUTAWAY_STATUS,
  RETURN_STATE,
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
import { randomUUID } from 'crypto';
import Decimal from 'decimal.js';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { GlService } from '../gl/gl.service';
import { WorkOrdersWriteService } from '../manufacturing/work-orders-write.service';
import { BackordersService } from '../orders/backorders.service';
import { ReturnsWriteService } from '../orders/returns-write.service';
import { ProjectsInventoryService } from '../projects/projects-inventory.service';
import { AppConfigService } from '../settings/app-config.service';
import { isQuarantineBinCondition } from './inventory-math.utils';
import {
  handleAdjustmentFinancials,
  prepareMovementLines,
  resolveBinsContext,
  validateNegativeInventory,
} from './inventory-movement-helpers';
import { UomService } from './uom.service';

@Injectable()
export class InventoryMovementService {
  private readonly logger = new Logger(InventoryMovementService.name);

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private appConfig: AppConfigService,
    private uomService: UomService,
    private glService: GlService,
    @Inject(forwardRef(() => WorkOrdersWriteService))
    private readonly workOrdersWriteService: WorkOrdersWriteService,
    @Inject(forwardRef(() => BackordersService))
    private readonly backordersService: BackordersService,
    @Inject(forwardRef(() => ReturnsWriteService))
    private readonly returnsWriteService: ReturnsWriteService,
    @Inject(forwardRef(() => ProjectsInventoryService))
    private readonly projectsInventoryService: ProjectsInventoryService,
  ) {}

  // =========================================================================
  // Read-only queries (from inventory_levels view / bin_contents cache)
  // =========================================================================
  // ── Ledger Mutations (Modern Approach) ───────────────────────────────

  /**
   * Record a strictly balanced inventory movement in the immutable ledger.
   * This creates a header (inventory_entries), the ledger lines (inventory_ledger),
   * updates the cache (bin_contents), and emits an outbox event.
   */
  async recordInventoryMovement(
    tx: Parameters<Parameters<DrizzleDB['transaction']>[0]>[0] | DrizzleDB,
    params: {
      entryNumber: string;
      sourceType: string;
      sourceId?: string;
      memo?: string;
      userId?: string;
      allowNegativeInventory?: boolean;
      lines: {
        productId: string;
        binId: string;
        quantity: number;
        uomCode?: string | null;
        unitCost?: number | string | null;
        totalValue?: number | string | null;
        originalQuantity?: number | null;
      }[];
    },
  ) {
    if (params.lines.length === 0) return;

    // 1. Prepare absolute base quantities, valuation, and UOM metadata (ADV-INV-002)
    const processedLines = await prepareMovementLines(
      tx,
      params.lines,
      this.uomService,
    );

    // 2. Create Header
    const [entry] = await tx
      .insert(inventoryEntries)
      .values({
        entryNumber: params.entryNumber,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        memo: params.memo,
        createdBy: params.userId,
        isReversed: false,
      })
      .returning({ entryId: inventoryEntries.entryId });

    // 3. Resolve Zone and Location for all bins
    const binMap = await resolveBinsContext(
      tx,
      params.lines.map((l) => l.binId),
    );

    // 4. Enforce negative inventory restriction if not permitted in settings
    if (
      params.allowNegativeInventory !== true &&
      this.appConfig?.allowNegativeInventory?.() !== true
    ) {
      await validateNegativeInventory(tx, processedLines, binMap);
    }

    // 5. Create Ledger Lines with immutable valuation & UOM context
    const ledgerPayload = processedLines.map((l) => {
      const b = binMap.get(l.binId);
      if (!b) throw new Error(`Bin ${l.binId} not found in database`);
      return {
        entryId: entry.entryId,
        productId: l.productId,
        binId: l.binId,
        locationId: b.locationId as string,
        zoneId: b.zoneId as string,
        quantity: l.absoluteQuantity.toString(),
        unitCost: l.unitCost.toString(),
        totalValue: l.totalValue.toString(),
        uomId: l.uomCode,
        originalQuantity: l.originalQuantity.toString(),
      };
    });
    await tx.insert(inventoryLedger).values(ledgerPayload);

    // 6. Update Cache (bin_contents)
    for (const line of processedLines) {
      await tx
        .insert(binContents)
        .values({
          binId: line.binId,
          productId: line.productId,
          actualQuantity: line.absoluteQuantity.toString(),
          modifiedOn: new Date(),
        })
        .onConflictDoUpdate({
          target: [binContents.binId, binContents.productId],
          set: {
            actualQuantity: sql`${binContents.actualQuantity} + ${line.absoluteQuantity.toString()}`,
            modifiedOn: new Date(),
          },
        });
    }

    // 7. Cleanup Zero Quantity Cache Entries
    for (const line of processedLines) {
      await tx
        .delete(binContents)
        .where(
          and(
            eq(binContents.binId, line.binId),
            eq(binContents.productId, line.productId),
            eq(sql`${binContents.actualQuantity}::numeric`, 0),
          ),
        );
    }

    // 8. Financial Integration: Post Shrinkage Journal Entry via Accounting Strategy
    if (params.sourceType === 'MANUAL_ADJUST') {
      await handleAdjustmentFinancials(
        tx,
        processedLines,
        params,
        entry.entryId,
        this.appConfig,
        this.glService,
      );
    }

    // 9. Emit event for ERP sync (and system events audit)
    await emitEvent(tx, {
      entityType: EntityType.INVENTORY_LEDGER,
      entityId: entry.entryId,
      eventType: EventType.ENTRY_POSTED,
      entityDisplayName: params.entryNumber,
      payload: { header: params, lines: ledgerPayload },
    });

    return {
      entryId: entry.entryId,
      entryNumber: params.entryNumber,
    };
  }

  // ── Putaway Queue (Polymorphic) ──────────────────────────────────────

  async putaway(dto: import('./dto').PutawayBulkDto, userId: string) {
    return await this.db.transaction(async (tx) => {
      for (const lineDto of dto.putaways) {
        let locationId: string;
        let productId: string;
        let putawayStatus: string;
        let sourceBinCode: string;
        let referenceNumber: string;
        let recordSourceType: string;
        let recordSourceId: string;
        let linePrefix: string;
        let uomCode: string;

        let transferProjectId: string | null = null;
        let transferProjectTaskId: string | null = null;
        let isProjectReturnTransfer = false;
        let transferOrderNumber: string | null = null;
        let transferProjectStagingBinId: string | null = null;

        if (lineDto.sourceType === 'goods_receipt') {
          // n-plus-one-ignore: polymorphic putaway executes stateful per-line ledger & status mutations
          const [grLine] = await tx
            .select({
              line: goodsReceivedLines,
              locationId: goodsReceived.locationId,
              receiptNumber: goodsReceived.receiptNumber,
              uomCode: purchaseOrderLineItems.unitOfMeasure,
              baseUom: products.baseUom,
            })
            .from(goodsReceivedLines)
            .innerJoin(
              goodsReceived,
              eq(
                goodsReceivedLines.goodsReceivedId,
                goodsReceived.goodsReceivedId,
              ),
            )
            .leftJoin(
              purchaseOrderLineItems,
              eq(
                goodsReceivedLines.purchaseOrderLineId,
                purchaseOrderLineItems.purchaseOrderLineId,
              ),
            )
            .leftJoin(
              products,
              eq(goodsReceivedLines.productId, products.productId),
            )
            .where(eq(goodsReceivedLines.goodsReceivedLineId, lineDto.lineId))
            .limit(1);

          if (!grLine)
            throw new NotFoundException(`Line ${lineDto.lineId} not found`);
          if (grLine.line.matchStatus !== MATCH_STATUS.MATCHED) {
            throw new BadRequestException(
              `Cannot putaway unmatched line: ${lineDto.lineId}`,
            );
          }

          locationId = grLine.locationId;
          productId = grLine.line.productId;
          putawayStatus = grLine.line.putawayStatus;
          referenceNumber = grLine.receiptNumber;
          recordSourceType = 'PO_RECEIPT';
          recordSourceId = grLine.line.goodsReceivedId;
          linePrefix = grLine.line.goodsReceivedLineId.substring(0, 4);
          sourceBinCode =
            putawayStatus === PUTAWAY_STATUS.QUARANTINED
              ? 'QUARANTINE'
              : 'RECEIVING';
          uomCode = grLine.uomCode || grLine.baseUom || 'EA';
        } else if (lineDto.sourceType === 'transfer_receipt') {
          // n-plus-one-ignore: polymorphic putaway executes stateful per-line ledger & status mutations
          const [toLine] = await tx
            .select({
              line: transferOrderReceiptLines,
              locationId: transferOrders.destinationLocationId,
              receiptNumber: transferOrderReceipts.receiptNumber,
              baseUom: products.baseUom,
              projectId: transferOrders.projectId,
              projectTaskId: transferOrders.projectTaskId,
              isProjectReturn: transferOrders.isProjectReturn,
              orderNumber: transferOrders.orderNumber,
              projectStagingBinId: projects.stagingBinId,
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
            .leftJoin(
              products,
              eq(transferOrderReceiptLines.productId, products.productId),
            )
            .leftJoin(
              projects,
              eq(transferOrders.projectId, projects.projectId),
            )
            .where(eq(transferOrderReceiptLines.receiptLineId, lineDto.lineId))
            .limit(1);

          if (!toLine)
            throw new NotFoundException(`Line ${lineDto.lineId} not found`);

          locationId = toLine.locationId;
          productId = toLine.line.productId;
          putawayStatus = toLine.line.putawayStatus;
          referenceNumber = toLine.receiptNumber;
          recordSourceType = 'TRANSFER_IN';
          recordSourceId = toLine.line.receiptId;
          linePrefix = toLine.line.receiptLineId.substring(0, 4);
          sourceBinCode =
            putawayStatus === PUTAWAY_STATUS.QUARANTINED
              ? 'QUARANTINE'
              : 'RECEIVING';
          uomCode = toLine.baseUom || 'EA';
          transferProjectId = toLine.projectId;
          transferProjectTaskId = toLine.projectTaskId;
          isProjectReturnTransfer = Boolean(toLine.isProjectReturn);
          transferOrderNumber = toLine.orderNumber;
          transferProjectStagingBinId = toLine.projectStagingBinId;
        } else if (lineDto.sourceType === 'work_order') {
          // n-plus-one-ignore: polymorphic putaway executes stateful per-line ledger & status mutations
          const [woLine] = await tx
            .select({
              wo: workOrders,
              productName: products.name,
              productNumber: products.productNumber,
              baseUom: products.baseUom,
              outputBinNumber: bins.binNumber,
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
            .where(eq(workOrders.workOrderId, lineDto.lineId))
            .limit(1);

          if (!woLine)
            throw new NotFoundException(
              `Work Order ${lineDto.lineId} not found`,
            );

          locationId = woLine.wo.locationId;
          productId = woLine.wo.productId;
          putawayStatus =
            woLine.wo.putawayStatus || PUTAWAY_STATUS.PENDING_PUTAWAY;
          referenceNumber = woLine.wo.orderNumber;
          recordSourceType = 'WORK_ORDER';
          recordSourceId = woLine.wo.workOrderId;
          linePrefix = woLine.wo.workOrderId.substring(0, 4);
          sourceBinCode =
            putawayStatus === PUTAWAY_STATUS.QUARANTINED
              ? 'QUARANTINE'
              : woLine.outputBinNumber || 'WIP';
          uomCode = woLine.baseUom || 'EA';
        } else {
          // sales_return
          // n-plus-one-ignore: polymorphic putaway executes stateful per-line ledger & status mutations
          const [retLine] = await tx
            .select({
              line: salesOrderReturnLines,
              locationId: salesOrders.fulfillmentLocationId,
              returnNumber: salesOrderReturns.returnNumber,
              productId: salesOrderLineItems.productId,
              uomCode: salesOrderLineItems.unitOfMeasure,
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
            .where(eq(salesOrderReturnLines.returnLineId, lineDto.lineId))
            .limit(1);

          if (!retLine)
            throw new NotFoundException(
              `Return line ${lineDto.lineId} not found`,
            );

          locationId = retLine.locationId;
          productId = retLine.productId!;
          putawayStatus = retLine.line.putawayStatus;
          referenceNumber = retLine.returnNumber;
          recordSourceType = 'SO_RETURN';
          recordSourceId = retLine.line.returnId;
          linePrefix = retLine.line.returnLineId.substring(0, 4);
          sourceBinCode =
            putawayStatus === PUTAWAY_STATUS.QUARANTINED
              ? 'QUARANTINE'
              : 'CUSTOMER_RETURNS';
          uomCode = retLine.uomCode || 'EA';
        }

        if (putawayStatus === PUTAWAY_STATUS.COMPLETED) {
          throw new BadRequestException(
            `Line ${lineDto.lineId} is already putaway`,
          );
        }

        const [[sourceBin], [destBin], [product]] = await Promise.all([
          // n-plus-one-ignore: polymorphic putaway resolves per-line source/dest bins and product in parallel
          tx
            .select({ binId: bins.binId })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(
              and(
                eq(zones.locationId, locationId),
                eq(bins.binNumber, sourceBinCode),
              ),
            )
            .limit(1),
          // n-plus-one-ignore: polymorphic putaway resolves per-line source/dest bins and product in parallel
          tx
            .select({
              binId: bins.binId,
              binNumber: bins.binNumber,
              binType: bins.binType,
              locationId: zones.locationId,
            })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(eq(bins.binId, lineDto.destinationBinId))
            .limit(1),
          // n-plus-one-ignore: polymorphic putaway resolves per-line source/dest bins and product in parallel
          tx
            .select({ name: products.name })
            .from(products)
            .where(eq(products.productId, productId)),
        ]);

        if (!sourceBin) {
          throw new BadRequestException(
            `Source bin ${sourceBinCode} not found for line ${lineDto.lineId}`,
          );
        }

        if (!destBin) {
          throw new NotFoundException(
            `Destination bin ${lineDto.destinationBinId} not found`,
          );
        }

        if (destBin.locationId !== locationId) {
          throw new BadRequestException(
            `Destination bin ${destBin.binNumber} does not belong to the target location`,
          );
        }

        if (lineDto.sourceType === 'transfer_receipt') {
          if (transferProjectId && !isProjectReturnTransfer) {
            // Project stock transfer: must go into project staging bin (unless quarantined)
            if (
              destBin.binType !== (BIN_TYPE.QUARANTINE as string) &&
              transferProjectStagingBinId
            ) {
              if (lineDto.destinationBinId !== transferProjectStagingBinId) {
                throw new BadRequestException(
                  'Project stock transfer must be putaway into the project staging bin.',
                );
              }
            }
          } else if (transferProjectId && isProjectReturnTransfer) {
            // Project return transfer: must go into warehouse storage bin (cannot go back into project staging bin)
            if (
              transferProjectStagingBinId &&
              lineDto.destinationBinId === transferProjectStagingBinId
            ) {
              throw new BadRequestException(
                'Project return stock cannot be putaway back into the project staging bin.',
              );
            }
          }
        }

        const qty = toDecimal(lineDto.quantity).toNumber();

        const movements: {
          productId: string;
          binId: string;
          quantity: number;
          uomCode: string;
        }[] = [
          { productId, binId: sourceBin.binId, quantity: -qty, uomCode },
          {
            productId,
            binId: lineDto.destinationBinId,
            quantity: qty,
            uomCode,
          },
        ];

        // Handle discrepancies
        if (lineDto.newTotalQuantity !== undefined) {
          const newTotal = new Decimal(lineDto.newTotalQuantity || '0');
          // n-plus-one-ignore: must read live post-mutation bin_contents inside tx for sequential discrepancy accuracy
          const [destBinContent] = await tx
            .select({ actualQuantity: binContents.actualQuantity })
            .from(binContents)
            .where(
              and(
                eq(binContents.productId, productId),
                eq(binContents.binId, lineDto.destinationBinId),
              ),
            )
            .limit(1);

          const currentDbQty = destBinContent
            ? new Decimal(destBinContent.actualQuantity || '0')
            : new Decimal(0);
          const expectedTotal = currentDbQty.plus(new Decimal(qty));
          const discrepancy = newTotal.minus(expectedTotal);

          if (discrepancy.abs().gt(0.001)) {
            movements.push({
              productId,
              binId: lineDto.destinationBinId,
              quantity: discrepancy.toNumber(),
              uomCode,
            });
            this.logger.warn(
              `Putaway discrepancy adjustment created. Expected: ${expectedTotal.toString()}, Counted: ${newTotal.toString()}, Adj: ${discrepancy.toString()}`,
            );
          }
        }

        await this.recordInventoryMovement(tx, {
          entryNumber: `PUT-${referenceNumber}-${linePrefix}`,
          sourceType: recordSourceType,
          sourceId: recordSourceId,
          memo: `Putaway to ${lineDto.destinationBinId}`,
          userId,
          lines: movements,
        });

        const newStatus =
          destBin.binType === (BIN_TYPE.QUARANTINE as string)
            ? PUTAWAY_STATUS.QUARANTINED
            : PUTAWAY_STATUS.COMPLETED;

        // Mark line as completed or quarantined
        if (lineDto.sourceType === 'goods_receipt') {
          await tx
            .update(goodsReceivedLines)
            .set({ putawayStatus: newStatus })
            .where(eq(goodsReceivedLines.goodsReceivedLineId, lineDto.lineId));
        } else if (lineDto.sourceType === 'transfer_receipt') {
          await tx
            .update(transferOrderReceiptLines)
            .set({ putawayStatus: newStatus })
            .where(eq(transferOrderReceiptLines.receiptLineId, lineDto.lineId));

          if (newStatus === PUTAWAY_STATUS.COMPLETED && transferProjectId) {
            if (isProjectReturnTransfer) {
              await this.projectsInventoryService.recordProjectReturnCredit(
                tx,
                {
                  projectId: transferProjectId,
                  projectTaskId: transferProjectTaskId || undefined,
                  productId,
                  quantity: toDecimal(lineDto.quantity).toNumber(),
                  referenceNumber:
                    referenceNumber ||
                    transferOrderNumber ||
                    'Transfer Return Putaway',
                  actor: userId,
                },
              );
            } else {
              await this.projectsInventoryService.recordProjectStagingCharge(
                tx,
                {
                  projectId: transferProjectId,
                  projectTaskId: transferProjectTaskId || undefined,
                  productId,
                  quantity: toDecimal(lineDto.quantity).toNumber(),
                  referenceNumber:
                    referenceNumber ||
                    transferOrderNumber ||
                    'Transfer Staging Putaway',
                  actor: userId,
                },
              );
            }
          }
        } else if (lineDto.sourceType === 'work_order') {
          await this.workOrdersWriteService.updatePutawayStatus(
            tx,
            lineDto.lineId,
            newStatus,
            userId,
          );
          await this.backordersService.fulfillWorkOrderDemand(
            tx,
            lineDto.lineId,
            userId,
          );
        } else {
          await this.returnsWriteService.updateReturnLinePutawayStatus(
            tx,
            lineDto.lineId,
            newStatus,
            lineDto.reason,
            userId,
          );
        }

        await emitEvent(tx as unknown as DrizzleDB, {
          entityType: EntityType.WAREHOUSE,
          entityId: lineDto.lineId,
          eventType: EventType.PUTAWAY_COMPLETED,
          entityDisplayName: referenceNumber,
          payload: {
            lineId: lineDto.lineId,
            sourceType: lineDto.sourceType,
            recordSourceId,
            ...(lineDto.sourceType === 'goods_receipt'
              ? {
                  goodsReceivedId: recordSourceId,
                  receiptNumber: referenceNumber,
                }
              : {}),
            productId,
            productName: product?.name,
            quantityPutaway: lineDto.quantity,
            destinationBinId: lineDto.destinationBinId,
            destinationBinNumber: destBin?.binNumber,
          },
          actor: userId,
        });
      }

      // Check if any returns should be transitioned to RECEIVED automatically
      const affectedReturnIds = Array.from(
        new Set(
          dto.putaways
            .filter((p) => p.sourceType === 'sales_return')
            .map((p) => p.lineId),
        ),
      );

      if (affectedReturnIds.length > 0) {
        for (const lineId of affectedReturnIds) {
          // n-plus-one-ignore: post-putaway return completion check reads freshly updated line statuses
          const [rl] = await tx
            .select({ returnId: salesOrderReturnLines.returnId })
            .from(salesOrderReturnLines)
            .where(eq(salesOrderReturnLines.returnLineId, lineId));

          if (rl) {
            // n-plus-one-ignore: post-putaway return completion check reads freshly updated line statuses
            const lines = await tx
              .select({ putawayStatus: salesOrderReturnLines.putawayStatus })
              .from(salesOrderReturnLines)
              .where(eq(salesOrderReturnLines.returnId, rl.returnId));

            const allCompleted =
              lines.length > 0 &&
              lines.every((l) => l.putawayStatus === PUTAWAY_STATUS.COMPLETED);

            if (allCompleted) {
              // n-plus-one-ignore: post-putaway return state transition check inside tx
              const [ret] = await tx
                .select({
                  stateCode: salesOrderReturns.stateCode,
                  salesOrderId: salesOrderReturns.salesOrderId,
                  returnNumber: salesOrderReturns.returnNumber,
                })
                .from(salesOrderReturns)
                .where(eq(salesOrderReturns.returnId, rl.returnId));

              if (
                ret &&
                ret.stateCode !== RETURN_STATE.RECEIVED &&
                ret.stateCode !== RETURN_STATE.PROCESSED
              ) {
                await this.returnsWriteService.changeReturnState(
                  rl.returnId,
                  RETURN_STATE.RECEIVED,
                  userId,
                  undefined,
                  tx,
                );
              }
            }
          }
        }
      }

      return { success: true };
    });
  }

  async quarantineStock(
    dto: import('./dto').QuarantineMoveDto,
    userId: string,
  ) {
    return await this.db.transaction(async (tx) => {
      let locationId: string;
      let productId = dto.productId;
      let quantityToMove = parseFloat(dto.quantity || '0');
      let currentPutawayStatus: string | undefined;

      // Auto-resolve for line-based actions
      if (dto.lineId && dto.sourceType) {
        let defaultBinCode: string;

        if (dto.sourceType === 'goods_receipt') {
          const [grLine] = await tx
            .select({
              line: goodsReceivedLines,
              locationId: goodsReceived.locationId,
            })
            .from(goodsReceivedLines)
            .innerJoin(
              goodsReceived,
              eq(
                goodsReceivedLines.goodsReceivedId,
                goodsReceived.goodsReceivedId,
              ),
            )
            .where(eq(goodsReceivedLines.goodsReceivedLineId, dto.lineId))
            .limit(1);

          if (!grLine) throw new NotFoundException('Line not found');

          locationId = grLine.locationId;
          productId = productId || grLine.line.productId;
          currentPutawayStatus = grLine.line.putawayStatus;
          if (!dto.quantity)
            quantityToMove = parseFloat(grLine.line.quantityReceived);
          defaultBinCode = 'RECEIVING';
        } else {
          const [retLine] = await tx
            .select({
              line: salesOrderReturnLines,
              locationId: salesOrders.fulfillmentLocationId,
              productId: salesOrderLineItems.productId,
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
            .where(eq(salesOrderReturnLines.returnLineId, dto.lineId))
            .limit(1);

          if (!retLine) throw new NotFoundException('Line not found');

          locationId = retLine.locationId;
          productId = productId || retLine.productId!;
          currentPutawayStatus = retLine.line.putawayStatus;
          if (!dto.quantity)
            quantityToMove = parseFloat(retLine.line.quantityReturned);
          defaultBinCode = 'CUSTOMER_RETURNS';
        }

        if (currentPutawayStatus === PUTAWAY_STATUS.COMPLETED) {
          throw new BadRequestException(
            'Cannot quarantine an already putaway line',
          );
        }

        const isCurrentlyQuarantined =
          currentPutawayStatus === PUTAWAY_STATUS.QUARANTINED;

        if (!dto.sourceBinId) {
          const sourceBinCode = isCurrentlyQuarantined
            ? 'QUARANTINE'
            : defaultBinCode;
          const [sBin] = await tx
            .select({ binId: bins.binId })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(
              and(
                eq(zones.locationId, locationId),
                eq(bins.binNumber, sourceBinCode),
              ),
            )
            .limit(1);
          if (!sBin)
            throw new BadRequestException(
              `Source bin ${sourceBinCode} not found`,
            );
          dto.sourceBinId = sBin.binId;
        }

        if (!dto.targetBinId) {
          const targetBinCode = isCurrentlyQuarantined
            ? defaultBinCode
            : 'QUARANTINE';
          const [tBin] = await tx
            .select({ binId: bins.binId })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(
              and(
                eq(zones.locationId, locationId),
                eq(bins.binNumber, targetBinCode),
              ),
            )
            .limit(1);
          if (!tBin)
            throw new BadRequestException(
              `Target bin ${targetBinCode} not found`,
            );
          dto.targetBinId = tBin.binId;
        }
      }

      if (!dto.sourceBinId)
        throw new BadRequestException('sourceBinId is required');
      if (!productId) throw new BadRequestException('productId is required');
      if (!quantityToMove || quantityToMove <= 0)
        throw new BadRequestException('quantity is required');

      // Fetch source bin
      const [sourceBin] = await tx
        .select({
          binId: bins.binId,
          binType: bins.binType,
          zoneId: bins.zoneId,
          locationId: zones.locationId,
        })
        .from(bins)
        .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
        .where(eq(bins.binId, dto.sourceBinId))
        .limit(1);

      if (!sourceBin) throw new BadRequestException('Source bin not found');

      const isUnquarantining =
        sourceBin.binType === (BIN_TYPE.QUARANTINE as string);

      let targetBinId = dto.targetBinId;

      if (isUnquarantining) {
        if (!targetBinId) {
          throw new BadRequestException(
            'targetBinId is required when moving stock out of quarantine',
          );
        }
        const [targetBin] = await tx
          .select({
            binId: bins.binId,
            binType: bins.binType,
            locationId: zones.locationId,
          })
          .from(bins)
          .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
          .where(eq(bins.binId, targetBinId))
          .limit(1);

        if (!targetBin) throw new BadRequestException('Target bin not found');
        if (targetBin.locationId !== sourceBin.locationId)
          throw new BadRequestException(
            'Target bin must be in the same location',
          );
        if (targetBin.binType === (BIN_TYPE.QUARANTINE as string))
          throw new BadRequestException(
            'Target bin cannot be a quarantine bin when unquarantining',
          );
      } else {
        if (targetBinId) {
          const [targetBin] = await tx
            .select({
              binId: bins.binId,
              binType: bins.binType,
              locationId: zones.locationId,
            })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(eq(bins.binId, targetBinId))
            .limit(1);

          if (!targetBin) throw new BadRequestException('Target bin not found');
          if (targetBin.locationId !== sourceBin.locationId)
            throw new BadRequestException(
              'Target bin must be in the same location',
            );
          if (targetBin.binType !== (BIN_TYPE.QUARANTINE as string))
            throw new BadRequestException(
              'Target bin must be a quarantine type bin',
            );
        } else {
          // Auto-resolve first quarantine bin in location
          const [targetBin] = await tx
            .select({ binId: bins.binId })
            .from(bins)
            .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
            .where(
              and(
                eq(zones.locationId, sourceBin.locationId),
                isQuarantineBinCondition(bins),
              ),
            )
            .limit(1);
          if (!targetBin)
            throw new BadRequestException(
              'No quarantine bin found in this location',
            );
          targetBinId = targetBin.binId;
        }
      }

      // Check available quantity in source bin
      const [binContent] = await tx
        .select({ quantity: binContents.actualQuantity })
        .from(binContents)
        .where(
          and(
            eq(binContents.binId, sourceBin.binId),
            eq(binContents.productId, productId),
          ),
        )
        .limit(1);

      const availableQty = parseFloat(binContent?.quantity || '0');

      if (availableQty < quantityToMove) {
        throw new BadRequestException(
          `Insufficient stock in source bin. Available: ${availableQty}`,
        );
      }

      const reference = dto.lineId
        ? `LINE-${dto.lineId.substring(0, 4)}`
        : `BIN-${sourceBin.binId.substring(0, 4)}`;
      const prefix = isUnquarantining ? 'UNQUAR' : 'QUAR';
      const recordSourceType =
        dto.sourceType === 'goods_receipt'
          ? 'PO_RECEIPT'
          : dto.sourceType === 'sales_return'
            ? 'SO_RETURN'
            : 'MANUAL';
      const recordSourceId = dto.lineId || dto.sourceBinId;

      const [product] = await tx
        .select({ baseUom: products.baseUom })
        .from(products)
        .where(eq(products.productId, productId))
        .limit(1);

      await this.recordInventoryMovement(tx, {
        entryNumber: `${prefix}-${reference}-${randomUUID().substring(0, 8).toUpperCase()}`,
        sourceType: recordSourceType,
        sourceId: recordSourceId,
        memo: `${isUnquarantining ? 'Un-quarantine' : 'Quarantine'} item. Reason: ${dto.reason || 'None'}`,
        userId,
        lines: [
          {
            productId: productId,
            binId: sourceBin.binId,
            quantity: -quantityToMove,
            uomCode: product.baseUom,
          },
          {
            productId: productId,
            binId: targetBinId,
            quantity: quantityToMove,
            uomCode: product.baseUom,
          },
        ],
      });

      const [[productObj], [sourceBinObj], [targetBinObj]] = await Promise.all([
        tx
          .select({ name: products.name })
          .from(products)
          .where(eq(products.productId, productId)),
        tx
          .select({ binNumber: bins.binNumber })
          .from(bins)
          .where(eq(bins.binId, sourceBin.binId)),
        tx
          .select({ binNumber: bins.binNumber })
          .from(bins)
          .where(eq(bins.binId, targetBinId)),
      ]);

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.WAREHOUSE,
        entityId: dto.sourceBinId,
        eventType: EventType.STOCK_MOVED,
        entityDisplayName: reference,
        payload: {
          productId,
          productName: productObj?.name,
          sourceBinId: sourceBin.binId,
          sourceBinNumber: sourceBinObj?.binNumber,
          targetBinId,
          targetBinNumber: targetBinObj?.binNumber,
          quantity: quantityToMove,
          reason: dto.reason || 'None',
          isUnquarantining,
        },
        actor: userId,
      });

      let newStatus = undefined;
      // Optional line update
      if (dto.lineId && dto.sourceType) {
        newStatus = isUnquarantining
          ? PUTAWAY_STATUS.PENDING_PUTAWAY
          : PUTAWAY_STATUS.QUARANTINED;
        if (dto.sourceType === 'goods_receipt') {
          await tx
            .update(goodsReceivedLines)
            .set({ putawayStatus: newStatus })
            .where(eq(goodsReceivedLines.goodsReceivedLineId, dto.lineId));
        } else if (dto.sourceType === 'sales_return') {
          await this.returnsWriteService.updateReturnLinePutawayStatus(
            tx,
            dto.lineId,
            newStatus,
            'quarantine_transfer',
            userId,
          );
        }
      }

      return { success: true, putawayStatus: newStatus };
    });
  }

  async moveStock(dto: import('./dto').MoveStockDto, userId: string) {
    if (!dto.lines || dto.lines.length === 0) return { success: true };

    return await this.db.transaction(async (tx) => {
      const movementLines: {
        productId: string;
        binId: string;
        quantity: number;
        uomCode: string;
      }[] = [];
      const reasonStr = dto.reason || 'Manual stock move';

      // 1. Batch pre-fetch products
      const productIds = Array.from(new Set(dto.lines.map((l) => l.productId)));
      const productRows =
        productIds.length > 0
          ? await tx
              .select({
                productId: products.productId,
                baseUom: products.baseUom,
              })
              .from(products)
              .where(inArray(products.productId, productIds))
          : [];
      const productMap = new Map(productRows.map((p) => [p.productId, p]));

      // 2. Batch pre-fetch bins with zone details
      const binIds = Array.from(
        new Set(dto.lines.flatMap((l) => [l.sourceBinId, l.targetBinId])),
      );
      const binRows =
        binIds.length > 0
          ? await tx
              .select({
                binId: bins.binId,
                binNumber: bins.binNumber,
                locationId: zones.locationId,
                zoneCode: zones.code,
              })
              .from(bins)
              .innerJoin(zones, eq(bins.zoneId, zones.zoneId))
              .where(inArray(bins.binId, binIds))
          : [];
      const binMap = new Map(binRows.map((b) => [b.binId, b]));

      // 3. Batch pre-fetch source bin contents
      const sourceBinIds = Array.from(
        new Set(dto.lines.map((l) => l.sourceBinId)),
      );
      const binContentRows =
        sourceBinIds.length > 0 && productIds.length > 0
          ? await tx
              .select({
                binId: binContents.binId,
                productId: binContents.productId,
                actualQuantity: binContents.actualQuantity,
              })
              .from(binContents)
              .where(
                and(
                  inArray(binContents.binId, sourceBinIds),
                  inArray(binContents.productId, productIds),
                ),
              )
          : [];

      // In-memory balance tracker to validate availability and prevent intra-batch double-spending
      const availableBalanceMap = new Map<string, number>();
      for (const row of binContentRows) {
        availableBalanceMap.set(
          `${row.binId}:${row.productId}`,
          toDecimal(row.actualQuantity || '0').toNumber(),
        );
      }

      for (const line of dto.lines) {
        const product = productMap.get(line.productId);
        const sourceBinInfo = binMap.get(line.sourceBinId);
        const targetBinInfo = binMap.get(line.targetBinId);

        if (!sourceBinInfo) {
          throw new BadRequestException(
            `Source bin ${line.sourceBinId} not found`,
          );
        }
        if (!targetBinInfo) {
          throw new BadRequestException(
            `Target bin ${line.targetBinId} not found`,
          );
        }
        if (sourceBinInfo.locationId !== targetBinInfo.locationId) {
          throw new BadRequestException(
            'Cannot move stock between different locations. Please use Transfer Orders instead.',
          );
        }
        if (targetBinInfo.zoneCode === 'HANDLING') {
          throw new BadRequestException(
            'Cannot manually move stock into system HANDLING bins.',
          );
        }
        if (
          sourceBinInfo.binNumber === 'RECEIVING' &&
          targetBinInfo.zoneCode !== 'HANDLING'
        ) {
          throw new BadRequestException(
            'Cannot manually move stock out of RECEIVING bins. Please use the Putaway process.',
          );
        }

        const requestedUom = line.uomCode || product?.baseUom || 'EA';
        const qtyToMove = toDecimal(line.quantity).toNumber();
        if (qtyToMove <= 0) {
          throw new BadRequestException(
            'Quantity to move must be greater than zero',
          );
        }

        const absoluteQty = await this.uomService.calculateAbsoluteBaseQuantity(
          line.productId,
          [{ quantity: qtyToMove, uomCode: requestedUom }],
          tx,
        );

        // Verify available quantity in source bin (in base units) with intra-batch tracking
        const binKey = `${line.sourceBinId}:${line.productId}`;
        const currentAvailable = availableBalanceMap.get(binKey) ?? 0;
        if (currentAvailable < absoluteQty) {
          throw new BadRequestException(
            `Insufficient stock in source bin. Available: ${currentAvailable}`,
          );
        }

        // Decrement in-memory tracked balance for this bin/product
        availableBalanceMap.set(binKey, currentAvailable - absoluteQty);

        movementLines.push(
          {
            productId: line.productId,
            binId: line.sourceBinId,
            quantity: -qtyToMove,
            uomCode: requestedUom,
          },
          {
            productId: line.productId,
            binId: line.targetBinId,
            quantity: qtyToMove,
            uomCode: requestedUom,
          },
        );
      }

      if (movementLines.length > 0) {
        const entryNumber = `MOVE-${randomUUID().substring(0, 8).toUpperCase()}`;
        await this.recordInventoryMovement(tx, {
          entryNumber,
          sourceType: 'MANUAL',
          memo: dto.reason || 'N/A',
          userId,
          lines: movementLines,
        });

        // Emit general inventory moved event
        // Note: For advanced integration, we could emit individual events per line, but for this workflow one bulk event is often simpler.
        // @herobm-skip-audit - DB write is performed by recordInventoryMovement
        await emitEvent(tx as unknown as DrizzleDB, {
          entityType: EntityType.WAREHOUSE,
          entityId: dto.lines[0].sourceBinId, // Using first source bin as reference
          eventType: EventType.STOCK_MOVED,
          entityDisplayName: entryNumber,
          payload: {
            reason: reasonStr,
            lines: dto.lines,
          },
          actor: userId,
        });
      }

      return { success: true };
    });
  }

  async adjustStock(dto: import('./dto').AdjustStockDto, userId: string) {
    if (!dto.lines || dto.lines.length === 0) return { success: true };

    return await this.db.transaction(async (tx) => {
      const movementLines: {
        productId: string;
        binId: string;
        quantity: number;
        uomCode: string;
      }[] = [];
      const reasonStr = dto.reason || 'N/A';

      // 1. Batch pre-fetch products
      const productIds = Array.from(new Set(dto.lines.map((l) => l.productId)));
      const productRows =
        productIds.length > 0
          ? await tx
              .select({
                productId: products.productId,
                baseUom: products.baseUom,
              })
              .from(products)
              .where(inArray(products.productId, productIds))
          : [];
      const productMap = new Map(productRows.map((p) => [p.productId, p]));

      // 2. Batch pre-fetch bin contents
      const binIds = Array.from(new Set(dto.lines.map((l) => l.binId)));
      const binContentRows =
        binIds.length > 0 && productIds.length > 0
          ? await tx
              .select({
                binId: binContents.binId,
                productId: binContents.productId,
                actualQuantity: binContents.actualQuantity,
              })
              .from(binContents)
              .where(
                and(
                  inArray(binContents.binId, binIds),
                  inArray(binContents.productId, productIds),
                ),
              )
          : [];

      const currentContentMap = new Map<string, number>();
      for (const row of binContentRows) {
        currentContentMap.set(
          `${row.binId}:${row.productId}`,
          toDecimal(row.actualQuantity || '0').toNumber(),
        );
      }

      for (const line of dto.lines) {
        const product = productMap.get(line.productId);
        const currentQty =
          currentContentMap.get(`${line.binId}:${line.productId}`) ?? 0;

        const requestedUom = line.uomCode || product?.baseUom || 'EA';
        const absoluteNewQty =
          await this.uomService.calculateAbsoluteBaseQuantity(
            line.productId,
            [{ quantity: Number(line.newQuantity), uomCode: requestedUom }],
            tx,
          );
        const diff = absoluteNewQty - currentQty;

        if (Math.abs(diff) > 0.001) {
          movementLines.push({
            productId: line.productId,
            binId: line.binId,
            quantity: diff,
            uomCode: product?.baseUom || 'EA',
          });
        }
      }

      if (movementLines.length > 0) {
        const entryNumber = `ADJ-${randomUUID().substring(0, 8).toUpperCase()}`;
        await this.recordInventoryMovement(tx, {
          entryNumber,
          sourceType: 'MANUAL_ADJUST',
          memo: reasonStr,
          userId,
          lines: movementLines,
        });
        // @herobm-skip-audit - DB write is performed by recordInventoryMovement
        await emitEvent(tx as unknown as DrizzleDB, {
          entityType: EntityType.WAREHOUSE,
          entityId: dto.lines[0].binId,
          eventType: EventType.STOCK_MOVED,
          entityDisplayName: entryNumber,
          payload: {
            reason: reasonStr,
            lines: movementLines,
          },
          actor: userId,
        });
      }

      return { success: true };
    });
  }
}
