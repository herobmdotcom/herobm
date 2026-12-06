import {
  glAccounts,
  glJournalEntries,
  glJournalLines,
  organizations,
  purchaseDebitNoteLines,
  purchaseDebitNotes,
  purchaseDebitNoteShipments,
  purchaseOrderReturns,
  purchaseOrders,
  supplierGroups,
  suppliers,
} from '@herobm/db-schema';
import {
  getValidStates,
  JOURNAL_ENTRY_SOURCE_TYPE,
  PURCHASE_DEBIT_NOTE_STATE,
  PURCHASE_DEBIT_NOTE_TRANSITIONS,
  PURCHASE_RETURN_STATE,
  PurchaseDebitNoteState,
} from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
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
import { JournalLineDto } from '../gl/dto';
import { GlService } from '../gl/gl.service';
import type { InventoryGlAccounts } from '../inventory/inventory-accounting';
import { getAccountingStrategy } from '../inventory/inventory-accounting';
import { AppConfigService } from '../settings/app-config.service';
import { CreateDebitNoteDto, PurchaseDebitNoteListQueryDto } from './dto';
import { findOnePurchaseDebitNote } from './purchase-debit-notes.utils';

const VALID_DN_STATES = getValidStates(PURCHASE_DEBIT_NOTE_TRANSITIONS);

@Injectable()
export class PurchaseDebitNotesService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly appConfig: AppConfigService,
    private readonly glService: GlService,
  ) {}

  private readonly logger = new Logger(PurchaseDebitNotesService.name);

  private async generateDebitNoteNumber(): Promise<string> {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const prefix = `PDN-${today}-`;

    const result = await this.db
      .select({ debitNoteNumber: purchaseDebitNotes.debitNoteNumber })
      .from(purchaseDebitNotes)
      .where(sql`${purchaseDebitNotes.debitNoteNumber} LIKE ${prefix + '%'}`)
      .orderBy(sql`${purchaseDebitNotes.debitNoteNumber} DESC`)
      .limit(1);

    const lastNumStr =
      result.length > 0 ? result[0].debitNoteNumber.replace(prefix, '') : '0';
    const seq = new Decimal(lastNumStr).plus(1).toNumber();

    return `${prefix}${String(seq).padStart(4, '0')}`;
  }

  async findAll(
    queryOrVendorId?: PurchaseDebitNoteListQueryDto | string,
    balanceStatusArg?: string,
  ) {
    const queryObj: PurchaseDebitNoteListQueryDto =
      typeof queryOrVendorId === 'string'
        ? { vendorId: queryOrVendorId, balanceStatus: balanceStatusArg }
        : queryOrVendorId || {};
    const { limit, cursor, direction, searchTerm, supplierId } =
      parseCursorPagination(queryObj);
    const validatedCursor = validateCursor(cursor, {
      createdOn: assertValidIsoTimestamp,
      debitNoteId: assertValidUuid,
    });
    const effectiveBalanceStatus = balanceStatusArg ?? queryObj.balanceStatus;

    const conditions = [];
    if (supplierId) {
      conditions.push(eq(purchaseDebitNotes.vendorId, supplierId));
    }

    if (effectiveBalanceStatus === 'unpaid') {
      conditions.push(
        sql`CAST(${purchaseDebitNotes.outstandingAmount} AS numeric) > 0`,
      );
    }

    if (searchTerm) {
      const rawSearch = searchTerm.replace(/^%+|%+$/g, '');
      const pattern = `%${rawSearch}%`;
      conditions.push(
        or(
          ilike(purchaseDebitNotes.debitNoteNumber, pattern),
          ilike(purchaseDebitNotes.supplierReferenceNumber, pattern),
          ilike(purchaseOrders.orderNumber, pattern),
          ilike(suppliers.vendorNumber, pattern),
          ilike(organizations.name, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let q = this.db
      .select({
        debitNoteId: purchaseDebitNotes.debitNoteId,
        debitNoteNumber: purchaseDebitNotes.debitNoteNumber,
        supplierReferenceNumber: purchaseDebitNotes.supplierReferenceNumber,
        returnId: purchaseDebitNotes.returnId,
        purchaseOrderId: purchaseDebitNotes.purchaseOrderId,
        vendorId: purchaseDebitNotes.vendorId,
        totalAmount: purchaseDebitNotes.totalAmount,
        taxAmount: purchaseDebitNotes.taxAmount,
        feeAmount: purchaseDebitNotes.feeAmount,
        outstandingAmount: purchaseDebitNotes.outstandingAmount,
        currencyCode: purchaseDebitNotes.currencyCode,
        stateCode: purchaseDebitNotes.stateCode,
        notes: purchaseDebitNotes.notes,
        createdBy: purchaseDebitNotes.createdBy,
        createdOn: purchaseDebitNotes.createdOn,
        modifiedOn: purchaseDebitNotes.modifiedOn,
        orderNumber: purchaseOrders.orderNumber,
        vendorCode: suppliers.vendorNumber,
        vendorName: organizations.name,
        createdOnCursor: sql<string>`to_char(${purchaseDebitNotes.createdOn} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(purchaseDebitNotes)
      .leftJoin(
        purchaseOrders,
        eq(purchaseDebitNotes.purchaseOrderId, purchaseOrders.purchaseOrderId),
      )
      .leftJoin(suppliers, eq(purchaseDebitNotes.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .$dynamic();

    if (whereClause) {
      q = q.where(whereClause);
    }

    let countQb = this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(purchaseDebitNotes)
      .leftJoin(
        purchaseOrders,
        eq(purchaseDebitNotes.purchaseOrderId, purchaseOrders.purchaseOrderId),
      )
      .leftJoin(suppliers, eq(purchaseDebitNotes.vendorId, suppliers.vendorId))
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
      data: notes,
      nextCursor,
      prevCursor,
    } = await withCursorPagination({
      qb: q,
      limit,
      cursorObj: validatedCursor,
      direction,
      applyWhere: (qb, c, dir) => {
        const cursorTs = sql`${c.createdOn}::timestamptz`;
        const cursorCond =
          dir === 'next'
            ? or(
                sql`${purchaseDebitNotes.createdOn} < ${cursorTs}`,
                and(
                  sql`${purchaseDebitNotes.createdOn} = ${cursorTs}`,
                  sql`${purchaseDebitNotes.debitNoteId} < ${c.debitNoteId}`,
                ),
              )
            : or(
                sql`${purchaseDebitNotes.createdOn} > ${cursorTs}`,
                and(
                  sql`${purchaseDebitNotes.createdOn} = ${cursorTs}`,
                  sql`${purchaseDebitNotes.debitNoteId} > ${c.debitNoteId}`,
                ),
              );
        return qb.where(
          whereClause ? and(whereClause, cursorCond) : cursorCond,
        );
      },
      applyOrderBy: (qb, dir) => {
        const orderFn = dir === 'next' ? desc : asc;
        return qb.orderBy(
          orderFn(purchaseDebitNotes.createdOn),
          orderFn(purchaseDebitNotes.debitNoteId),
        );
      },
      encodeRow: (row) => ({
        createdOn: row.createdOnCursor,
        debitNoteId: row.debitNoteId,
      }),
    });

    if (notes.length === 0) {
      return {
        data: [],
        limit,
        total: Number(count || 0),
        nextCursor,
        prevCursor,
      };
    }

    const noteIds = notes.map((n) => n.debitNoteId);
    const allLines: (typeof purchaseDebitNoteLines.$inferSelect)[] = [];
    const CHUNK_SIZE = 500;
    for (let i = 0; i < noteIds.length; i += CHUNK_SIZE) {
      const chunk = noteIds.slice(i, i + CHUNK_SIZE);
      // n-plus-one-ignore: chunked batching in chunks of 500
      const lines = await this.db
        .select()
        .from(purchaseDebitNoteLines)
        .where(inArray(purchaseDebitNoteLines.debitNoteId, chunk));
      allLines.push(...lines);
    }

    const lineIds = allLines.map((l) => l.debitNoteLineId);
    const allAllocations: (typeof purchaseDebitNoteShipments.$inferSelect)[] =
      [];
    for (let i = 0; i < lineIds.length; i += CHUNK_SIZE) {
      const chunk = lineIds.slice(i, i + CHUNK_SIZE);
      // n-plus-one-ignore: chunked batching in chunks of 500
      const allocs = await this.db
        .select()
        .from(purchaseDebitNoteShipments)
        .where(inArray(purchaseDebitNoteShipments.debitNoteLineId, chunk));
      allAllocations.push(...allocs);
    }

    const allocationsByLineId = new Map<string, typeof allAllocations>();
    for (const alloc of allAllocations) {
      const existing = allocationsByLineId.get(alloc.debitNoteLineId) || [];
      existing.push(alloc);
      allocationsByLineId.set(alloc.debitNoteLineId, existing);
    }

    const linesByNoteId = new Map<
      string,
      ((typeof allLines)[0] & { shipmentAllocations: typeof allAllocations })[]
    >();
    for (const line of allLines) {
      const lineWithAllocations = {
        ...line,
        shipmentAllocations:
          allocationsByLineId.get(line.debitNoteLineId) || [],
      };
      const existing = linesByNoteId.get(line.debitNoteId) || [];
      existing.push(lineWithAllocations);
      linesByNoteId.set(line.debitNoteId, existing);
    }

    const result = notes.map(({ createdOnCursor: _c, ...dn }) => ({
      ...dn,
      lines: linesByNoteId.get(dn.debitNoteId) || [],
    }));

    return {
      data: result,
      limit,
      total: Number(count || 0),
      nextCursor,
      prevCursor,
    };
  }

  async findOne(id: string) {
    return findOnePurchaseDebitNote(this.db, id);
  }

  async createDebitNote(dto: CreateDebitNoteDto, actor: string) {
    if (!dto.returnId) {
      return this.createAdhocDebitNote(dto, actor);
    }

    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, dto.returnId))
      .limit(1);

    if (!ret) throw new NotFoundException('Return not found');
    if (ret.stateCode !== PURCHASE_RETURN_STATE.SHIPPED) {
      throw new BadRequestException(
        'Can only create debit notes for SHIPPED returns.',
      );
    }

    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.purchaseOrderId, ret.purchaseOrderId))
      .limit(1);

    if (!po.vendorId) {
      throw new BadRequestException('Purchase Order has no vendor attached.');
    }

    const vendorId = po.vendorId;

    let totalAmountDec = new Decimal(0);
    for (const line of dto.lines) {
      totalAmountDec = totalAmountDec.plus(new Decimal(line.amount || '0'));
    }

    const debitNoteNumber = await this.generateDebitNoteNumber();

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const [dn] = await tx
        .insert(purchaseDebitNotes)
        .values({
          debitNoteNumber,
          supplierReferenceNumber: dto.supplierReferenceNumber,
          returnId: dto.returnId,
          purchaseOrderId: ret.purchaseOrderId,
          vendorId: vendorId,
          totalAmount: totalAmountDec.toFixed(2),
          taxAmount: dto.taxAmount ?? '0',
          feeAmount: dto.feeAmount ?? '0',
          outstandingAmount: totalAmountDec.toFixed(2),
          currencyCode: po.currencyCode,
          stateCode: PURCHASE_DEBIT_NOTE_STATE.DRAFT,
          notes: dto.notes,
          createdBy: actor,
          baseTotalAmount: '0',
          baseOutstandingAmount: '0',
          exchangeRate: '1',
        })
        .returning();

      const lineValues = dto.lines.map((line) => ({
        debitNoteId: dn.debitNoteId,
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantityInvoiced: line.quantityInvoiced || '1',
        pricePerUnit: line.pricePerUnit || line.amount,
        amount: line.amount,
        taxAmount: line.taxAmount ?? '0',
      }));

      if (lineValues.length > 0) {
        const insertedLines = await tx
          .insert(purchaseDebitNoteLines)
          .values(lineValues)
          .returning();

        const allocationValues = [];
        for (let i = 0; i < dto.lines.length; i++) {
          const inputLine = dto.lines[i];
          const insertedLine = insertedLines[i];
          if (
            inputLine.shipmentAllocations &&
            inputLine.shipmentAllocations.length > 0
          ) {
            for (const alloc of inputLine.shipmentAllocations) {
              allocationValues.push({
                debitNoteLineId: insertedLine.debitNoteLineId,
                shipmentLineId: alloc.shipmentLineId,
                quantityCredited: alloc.quantityCredited,
              });
            }
          }
        }

        if (allocationValues.length > 0) {
          await tx.insert(purchaseDebitNoteShipments).values(allocationValues);
        }
      }

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: ret.purchaseOrderId,
        eventType: EventType.DEBIT_NOTE_CREATED,
        entityDisplayName: po.orderNumber,
        payload: {
          debitNoteId: dn.debitNoteId,
          debitNoteNumber,
          returnId: dto.returnId,
        },
        actor,
      });

      return dn;
    });

    return result;
  }

  private async createAdhocDebitNote(dto: CreateDebitNoteDto, actor: string) {
    if (!dto.vendorId) {
      throw new BadRequestException(
        'vendorId is required for ad-hoc debit notes',
      );
    }
    if (!dto.lines || dto.lines.length === 0) {
      throw new BadRequestException(
        'lines are required for ad-hoc debit notes',
      );
    }

    const vendorId = dto.vendorId;

    const [suppInfo] = await this.db
      .select({
        vendorId: suppliers.vendorId,
        currencyCode: suppliers.currencyCode,
        costCenterId: supplierGroups.defaultCostCenterId,
        activityId: supplierGroups.defaultActivityId,
        name: organizations.name,
      })
      .from(suppliers)
      .leftJoin(
        supplierGroups,
        eq(suppliers.supplierGroupId, supplierGroups.supplierGroupId),
      )
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .where(eq(suppliers.vendorId, vendorId));

    if (!suppInfo) throw new NotFoundException('Supplier not found');

    const currencyCode = suppInfo.currencyCode || this.appConfig.homeCurrency();

    const settings = await this.glService.getSettings(this.db);
    if (!settings?.defaultApAccountId) {
      throw new BadRequestException('GL setting defaultApAccountId is missing');
    }

    const [apAcct] = await this.db
      .select()
      .from(glAccounts)
      .where(eq(glAccounts.glAccountId, settings.defaultApAccountId));

    if (!apAcct) throw new BadRequestException('AP account not found');

    let totalDebitAmountDec = new Decimal(0);
    const glLines: JournalLineDto[] = [];
    const dnLineValues: Omit<
      typeof purchaseDebitNoteLines.$inferInsert,
      'debitNoteId'
    >[] = [];

    const accountIds = [
      ...new Set(
        dto.lines
          .map((l) => l.accountId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const accountRows =
      accountIds.length > 0
        ? await this.db
            .select()
            .from(glAccounts)
            .where(inArray(glAccounts.glAccountId, accountIds))
        : [];

    const accountMap = new Map(accountRows.map((a) => [a.glAccountId, a]));

    for (const line of dto.lines) {
      const amountDec = new Decimal(line.amount);
      totalDebitAmountDec = totalDebitAmountDec.plus(amountDec);

      dnLineValues.push({
        description: line.description,
        amount: amountDec.toFixed(2),
        accountId: line.accountId,
        taxCategoryId: line.taxCategoryId ?? null,
        quantityInvoiced: line.quantityInvoiced || '1',
        pricePerUnit: line.pricePerUnit || amountDec.toFixed(2),
        taxAmount: line.taxAmount ?? '0',
      });

      if (line.accountId) {
        const acct = accountMap.get(line.accountId);
        if (!acct)
          throw new BadRequestException(`Account ${line.accountId} not found`);

        glLines.push({
          accountCode: acct.accountCode,
          debit: 0,
          credit: amountDec.toNumber(),
          memo: line.description || 'Debit note line',
          costCenterId: suppInfo.costCenterId || undefined,
          activityId: suppInfo.activityId || undefined,
        });
      }
    }

    glLines.push({
      accountCode: apAcct.accountCode,
      debit: totalDebitAmountDec.toNumber(),
      credit: 0,
      memo: dto.notes ?? 'Ad-hoc debit note',
      partyType: 'supplier',
      partyId: vendorId,
      costCenterId: suppInfo.costCenterId || undefined,
      activityId: suppInfo.activityId || undefined,
    });

    const debitNoteNumber = await this.generateDebitNoteNumber();

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const [dn] = await tx
        .insert(purchaseDebitNotes)
        .values({
          debitNoteNumber,
          supplierReferenceNumber: dto.supplierReferenceNumber,
          vendorId,
          totalAmount: totalDebitAmountDec.toFixed(2),
          taxAmount: dto.taxAmount ?? '0',
          feeAmount: dto.feeAmount ?? '0',
          outstandingAmount: totalDebitAmountDec.toFixed(2),
          currencyCode,
          stateCode: PURCHASE_DEBIT_NOTE_STATE.POSTED,
          notes: dto.notes ?? 'Ad-hoc debit note',
          createdBy: actor,
          baseTotalAmount: '0',
          baseOutstandingAmount: '0',
          exchangeRate: '1',
        })
        .returning();

      if (dnLineValues.length > 0) {
        await tx.insert(purchaseDebitNoteLines).values(
          dnLineValues.map((l) => ({
            debitNoteId: dn.debitNoteId,
            ...l,
          })),
        );
      }

      await this.glService.postJournalEntry(
        glLines,
        {
          sourceType: JOURNAL_ENTRY_SOURCE_TYPE.PURCHASE_DEBIT_NOTE,
          sourceId: dn.debitNoteId,
          memo: `Ad-hoc debit note ${debitNoteNumber}`,
          actor,
        },
        tx,
      );

      await emitEvent(tx as unknown as DrizzleDB, {
        entityType: EntityType.SUPPLIER,
        entityId: vendorId,
        eventType: EventType.DEBIT_NOTE_POSTED,
        entityDisplayName: suppInfo.name || debitNoteNumber,
        payload: {
          debitNoteId: dn.debitNoteId,
          debitNoteNumber,
          supplierId: vendorId,
          supplierName: suppInfo.name,
          totalDebit: totalDebitAmountDec.toFixed(2),
        },
        actor,
      });

      return dn;
    });

    return result;
  }

  async postDebitNote(debitNoteId: string, actor: string) {
    const [dn] = await this.db
      .select()
      .from(purchaseDebitNotes)
      .where(eq(purchaseDebitNotes.debitNoteId, debitNoteId))
      .limit(1);

    if (!dn) throw new NotFoundException('Debit Note not found');
    if (dn.stateCode === PURCHASE_DEBIT_NOTE_STATE.POSTED) {
      throw new BadRequestException('Debit Note is already posted');
    }

    const [po] = dn.purchaseOrderId
      ? await this.db
          .select()
          .from(purchaseOrders)
          .where(eq(purchaseOrders.purchaseOrderId, dn.purchaseOrderId))
          .limit(1)
      : [null];

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const updated = await this.changeDebitNoteInternalState(
        debitNoteId,
        PURCHASE_DEBIT_NOTE_STATE.POSTED,
        actor,
        tx,
      );

      const settings = await this.glService.getSettings(tx);
      const apCodeRow = await tx
        .select({ accountCode: glAccounts.accountCode })
        .from(glAccounts)
        .where(eq(glAccounts.glAccountId, settings?.defaultApAccountId!))
        .limit(1);
      const apCode = apCodeRow[0]?.accountCode;

      const expenseCodeRow = await tx
        .select({ accountCode: glAccounts.accountCode })
        .from(glAccounts)
        .where(eq(glAccounts.glAccountId, settings?.defaultExpenseAccountId!))
        .limit(1);
      const fallbackExpCode = expenseCodeRow[0]?.accountCode;

      let suppCostCenterId: string | undefined;
      let suppActivityId: string | undefined;
      let supplierName: string | undefined;
      if (po?.vendorId || dn.vendorId) {
        const vendorId = po?.vendorId || dn.vendorId;
        const [supp] = await tx
          .select({
            name: organizations.name,
            costCenterId: supplierGroups.defaultCostCenterId,
            activityId: supplierGroups.defaultActivityId,
          })
          .from(suppliers)
          .leftJoin(
            organizations,
            eq(suppliers.organizationId, organizations.organizationId),
          )
          .leftJoin(
            supplierGroups,
            eq(suppliers.supplierGroupId, supplierGroups.supplierGroupId),
          )
          .where(eq(suppliers.vendorId, vendorId));
        if (supp) {
          supplierName = supp.name || undefined;
          suppCostCenterId = supp.costCenterId || undefined;
          suppActivityId = supp.activityId || undefined;
        }
      }

      const grniCodeRow = await tx
        .select({ accountCode: glAccounts.accountCode })
        .from(glAccounts)
        .where(eq(glAccounts.glAccountId, settings?.defaultGrniAccountId!))
        .limit(1);
      const grniCodeCandidate = grniCodeRow[0]?.accountCode;

      const strategy = getAccountingStrategy(
        this.appConfig.inventoryAccountingMode(),
        {} as InventoryGlAccounts,
      );

      const clearingAccountCode = strategy.resolvePurchaseClearingAccount(
        grniCodeCandidate || null,
        fallbackExpCode || null,
      );

      if (apCode && clearingAccountCode) {
        const dnTotalDec = new Decimal(dn.totalAmount);
        const glLines = [
          {
            accountCode: apCode,
            debit: dnTotalDec.toNumber(),
            credit: 0,
            memo: `Debit Note ${dn.debitNoteNumber}`,
            partyType: 'supplier',
            partyId: po?.vendorId || dn.vendorId || undefined,
            costCenterId: suppCostCenterId,
            activityId: suppActivityId,
          },
          {
            accountCode: clearingAccountCode,
            debit: 0,
            credit: dnTotalDec.toNumber(),
            memo: `Debit Note ${dn.debitNoteNumber}`,
            partyType: 'supplier',
            partyId: po?.vendorId || dn.vendorId || undefined,
            costCenterId: suppCostCenterId,
            activityId: suppActivityId,
          },
        ];

        await this.glService.postJournalEntry(
          glLines as Parameters<GlService['postJournalEntry']>[0],
          {
            actor,
            entryDate: new Date().toISOString().slice(0, 10),
            sourceType: JOURNAL_ENTRY_SOURCE_TYPE.PURCHASE_DEBIT_NOTE,
            sourceId: debitNoteId,
            memo: `Supplier Debit Note ${dn.debitNoteNumber}`,
          },
          tx,
        );
      }

      if (po) {
        // @herobm-skip-audit
        await emitEvent(tx as unknown as DrizzleDB, {
          entityType: EntityType.PURCHASE_ORDER,
          entityId: po.purchaseOrderId,
          eventType: EventType.DEBIT_NOTE_POSTED,
          entityDisplayName:
            po.orderNumber || supplierName || dn.debitNoteNumber,
          payload: {
            debitNoteId,
            debitNoteNumber: dn.debitNoteNumber,
            returnId: dn.returnId,
            purchaseOrderId: dn.purchaseOrderId,
            orderNumber: po.orderNumber,
            supplierId: po.vendorId || dn.vendorId,
            supplierName: supplierName || '—',
            totalDebit: dn.totalAmount,
          },
          actor,
        });
      } else {
        // @herobm-skip-audit
        await emitEvent(tx as unknown as DrizzleDB, {
          entityType: EntityType.SUPPLIER,
          entityId: dn.vendorId,
          eventType: EventType.DEBIT_NOTE_POSTED,
          entityDisplayName: supplierName || dn.debitNoteNumber,
          payload: {
            debitNoteId,
            debitNoteNumber: dn.debitNoteNumber,
            returnId: dn.returnId,
            purchaseOrderId: dn.purchaseOrderId,
            orderNumber: undefined,
            supplierId: dn.vendorId,
            supplierName: supplierName || '—',
            totalDebit: dn.totalAmount,
          },
          actor,
        });
      }

      return updated;
    });

    return result;
  }

  async changeDebitNoteState(
    debitNoteId: string,
    newState: string,
    actor: string,
    tx?: DrizzleDB,
  ) {
    if (newState === PURCHASE_DEBIT_NOTE_STATE.POSTED) {
      return this.postDebitNote(debitNoteId, actor);
    }
    return this.changeDebitNoteInternalState(debitNoteId, newState, actor, tx);
  }

  private async changeDebitNoteInternalState(
    debitNoteId: string,
    newState: string,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const doChange = async (db: DrizzleDB) => {
      if (!VALID_DN_STATES.includes(newState)) {
        throw new BadRequestException(
          `Invalid debit note state: '${newState}'`,
        );
      }

      const [existing] = await db
        .select({
          stateCode: purchaseDebitNotes.stateCode,
          debitNoteNumber: purchaseDebitNotes.debitNoteNumber,
          purchaseOrderId: purchaseDebitNotes.purchaseOrderId,
          vendorId: purchaseDebitNotes.vendorId,
        })
        .from(purchaseDebitNotes)
        .where(eq(purchaseDebitNotes.debitNoteId, debitNoteId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException(`Debit Note ${debitNoteId} not found`);
      }

      const allowed = PURCHASE_DEBIT_NOTE_TRANSITIONS[existing.stateCode];
      if (!allowed || !allowed.includes(newState)) {
        throw new BadRequestException(
          `Cannot transition debit note from '${existing.stateCode}' to '${newState}'. Allowed transitions: ${allowed?.join(', ') || 'none'}`,
        );
      }

      if (newState === PURCHASE_DEBIT_NOTE_STATE.CANCELLED) {
        const [originalEntry] = await db
          .select()
          .from(glJournalEntries)
          .where(
            and(
              eq(glJournalEntries.sourceType, 'purchase_debit_note'),
              eq(glJournalEntries.sourceId, debitNoteId),
            ),
          )
          .limit(1);

        if (originalEntry) {
          const originalLines = await db
            .select()
            .from(glJournalLines)
            .where(
              eq(glJournalLines.journalEntryId, originalEntry.journalEntryId),
            );

          const reversedLines: JournalLineDto[] = originalLines.map((line) => ({
            accountId: line.glAccountId,
            debit: new Decimal(line.credit).toNumber(),
            credit: new Decimal(line.debit).toNumber(),
            memo: `Cancellation Reversal: ${line.memo}`,
            costCenterId: line.costCenterId ?? undefined,
            activityId: line.activityId ?? undefined,
            partyType: (line.partyType as 'customer' | 'supplier') || undefined,
            partyId: line.partyId,
          }));

          await this.glService.postJournalEntry(
            reversedLines,
            {
              sourceId: debitNoteId,
              sourceType: JOURNAL_ENTRY_SOURCE_TYPE.PURCHASE_DEBIT_NOTE,
              memo: `Reversal of Supplier Debit Note ${existing.debitNoteNumber}`,
              entryDate: new Date().toISOString().slice(0, 10),
              actor,
            },
            db,
          );
        }
      }

      const [updated] = await db
        .update(purchaseDebitNotes)
        .set({
          stateCode: newState as PurchaseDebitNoteState,
          modifiedOn: new Date(),
        })
        .where(eq(purchaseDebitNotes.debitNoteId, debitNoteId))
        .returning();

      if (existing.purchaseOrderId) {
        const [order] = await db
          .select({ orderNumber: purchaseOrders.orderNumber })
          .from(purchaseOrders)
          .where(eq(purchaseOrders.purchaseOrderId, existing.purchaseOrderId));
        await emitEvent(db as unknown as DrizzleDB, {
          entityType: EntityType.PURCHASE_ORDER,
          entityId: existing.purchaseOrderId,
          eventType: EventType.STATUS_CHANGED,
          entityDisplayName: order?.orderNumber || existing.debitNoteNumber,
          payload: {
            entity: 'debit_note',
            entityId: debitNoteId,
            debitNoteNumber: existing.debitNoteNumber,
            from: existing.stateCode,
            to: newState,
          },
          actor,
        });
      } else {
        await emitEvent(db as unknown as DrizzleDB, {
          entityType: EntityType.SUPPLIER,
          entityId: existing.vendorId,
          eventType: EventType.STATUS_CHANGED,
          entityDisplayName: existing.debitNoteNumber,
          payload: {
            entity: 'debit_note',
            entityId: debitNoteId,
            debitNoteNumber: existing.debitNoteNumber,
            from: existing.stateCode,
            to: newState,
          },
          actor,
        });
      }

      return updated;
    };

    return tx ? await doChange(tx) : await this.db.transaction(doChange);
  }
}
