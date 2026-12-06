import {
  pdfTemplateContexts,
  pdfTemplates,
  supplierGroupPdfHooks,
  supplierGroups,
  suppliers,
} from '@herobm/db-schema';
import { SUPPLIER_GROUP_REPORT_HOOKS } from '@herobm/shared';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { buildUpdatePayload } from '../common/utils/drizzle-utils';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { CreateSupplierGroupDto, UpdateSupplierGroupDto } from './dto';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUPPLIER_GROUP_HOOK_MAP = new Map(
  SUPPLIER_GROUP_REPORT_HOOKS.filter((h) => h.hook).map((h) => [h.hook!, h]),
);

function sanitizeSupplierGroupPayload<T extends object>(dto: T): T {
  const sanitized = { ...dto } as Record<string, unknown>;
  const nullableEmptyFields = [
    'defaultApAccountId',
    'defaultExpenseAccountId',
    'defaultCostCenterId',
    'defaultActivityId',
    'tradingTermsId',
    'taxPositionId',
    'creditLimit',
    'earlyPaymentDiscount',
    'earlyPaymentDiscountDays',
  ];
  for (const field of nullableEmptyFields) {
    if (sanitized[field] === '') {
      sanitized[field] = null;
    }
  }
  return sanitized as T;
}

@Injectable()
export class SupplierGroupsService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  private async getOverridesForGroup(
    supplierGroupId: string,
    tx?: DrizzleDB,
  ): Promise<Record<string, string>> {
    const db = tx || this.db;
    const rows = await db
      .select({
        hookSlug: supplierGroupPdfHooks.hookSlug,
        reportId: supplierGroupPdfHooks.reportId,
      })
      .from(supplierGroupPdfHooks)
      .where(eq(supplierGroupPdfHooks.supplierGroupId, supplierGroupId));

    const overrides: Record<string, string> = {};
    for (const row of rows) {
      overrides[row.hookSlug] = row.reportId;
    }
    return overrides;
  }

  // @herobm-skip-audit — private helper invoked within create()/update() transactions which emit the parent SUPPLIER_GROUP audit event
  private async syncPdfTemplateOverrides(
    tx: DrizzleDB,
    supplierGroupId: string,
    overrides: Record<string, string | null>,
  ): Promise<void> {
    const entries = Object.entries(overrides);
    const templateIdsToValidate = new Set<string>();

    for (const [hookSlug, reportId] of entries) {
      const hookDef = SUPPLIER_GROUP_HOOK_MAP.get(hookSlug);
      if (!hookDef) {
        throw new BadRequestException(
          `Hook '${hookSlug}' is not a valid supplier group PDF template hook`,
        );
      }

      if (reportId === null || reportId === '') {
        continue;
      }

      if (typeof reportId !== 'string' || !UUID_REGEX.test(reportId)) {
        throw new BadRequestException(
          `Invalid template ID '${String(reportId)}' for hook '${hookSlug}'`,
        );
      }

      templateIdsToValidate.add(reportId);
    }

    const validTemplateIds = new Set<string>();
    const contextsByTemplate = new Map<string, Set<string>>();

    if (templateIdsToValidate.size > 0) {
      const ids = Array.from(templateIdsToValidate);
      const [templates, contexts] = await Promise.all([
        tx
          .select({ id: pdfTemplates.id })
          .from(pdfTemplates)
          .where(inArray(pdfTemplates.id, ids)),
        tx
          .select({
            templateId: pdfTemplateContexts.templateId,
            context: pdfTemplateContexts.context,
          })
          .from(pdfTemplateContexts)
          .where(inArray(pdfTemplateContexts.templateId, ids)),
      ]);

      for (const tmpl of templates) {
        validTemplateIds.add(tmpl.id);
      }
      for (const row of contexts) {
        let set = contextsByTemplate.get(row.templateId);
        if (!set) {
          set = new Set<string>();
          contextsByTemplate.set(row.templateId, set);
        }
        set.add(row.context);
      }
    }

    for (const [hookSlug, reportId] of entries) {
      const hookDef = SUPPLIER_GROUP_HOOK_MAP.get(hookSlug)!;

      if (reportId === null || reportId === '') {
        await tx
          .delete(supplierGroupPdfHooks)
          .where(
            and(
              eq(supplierGroupPdfHooks.supplierGroupId, supplierGroupId),
              eq(supplierGroupPdfHooks.hookSlug, hookSlug),
            ),
          );
        continue;
      }

      if (!validTemplateIds.has(reportId)) {
        throw new BadRequestException(
          `PDF template '${reportId}' does not exist`,
        );
      }

      if (!contextsByTemplate.get(reportId)?.has(hookDef.context)) {
        throw new BadRequestException(
          `PDF template '${reportId}' does not support context '${hookDef.context}' required by hook '${hookSlug}'`,
        );
      }

      await tx
        .insert(supplierGroupPdfHooks)
        .values({
          supplierGroupId,
          hookSlug,
          reportId,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            supplierGroupPdfHooks.supplierGroupId,
            supplierGroupPdfHooks.hookSlug,
          ],
          set: {
            reportId,
            updatedAt: new Date(),
          },
        });
    }
  }

  async findAll() {
    const [groups, allOverrides] = await Promise.all([
      this.db.select().from(supplierGroups),
      this.db
        .select({
          supplierGroupId: supplierGroupPdfHooks.supplierGroupId,
          hookSlug: supplierGroupPdfHooks.hookSlug,
          reportId: supplierGroupPdfHooks.reportId,
        })
        .from(supplierGroupPdfHooks),
    ]);

    const overrideMap = new Map<string, Record<string, string>>();
    for (const row of allOverrides) {
      let groupMap = overrideMap.get(row.supplierGroupId);
      if (!groupMap) {
        groupMap = {};
        overrideMap.set(row.supplierGroupId, groupMap);
      }
      groupMap[row.hookSlug] = row.reportId;
    }

    return groups.map((g) => ({
      ...g,
      pdfTemplateOverrides: overrideMap.get(g.supplierGroupId) ?? {},
    }));
  }

  async findOne(id: string, tx?: DrizzleDB) {
    const db = tx || this.db;
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Invalid supplier group ID: ${id}`);
    }

    const rows = await db
      .select()
      .from(supplierGroups)
      .where(eq(supplierGroups.supplierGroupId, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException(`Supplier group '${id}' not found`);
    }

    const pdfTemplateOverrides = await this.getOverridesForGroup(id, db);
    return { ...rows[0], pdfTemplateOverrides };
  }

  async create(dto: CreateSupplierGroupDto, userId?: string) {
    const sanitizedDto = sanitizeSupplierGroupPayload(dto);
    const { pdfTemplateOverrides, ...groupFields } = sanitizedDto;
    return await this.db.transaction(async (tx) => {
      const rows = await tx
        .insert(supplierGroups)
        .values({
          ...groupFields,
          groupCode: dto.groupCode,
          name: dto.name,
          isPurchasingBlocked: groupFields.isPurchasingBlocked ?? false,
          isPaymentBlocked: groupFields.isPaymentBlocked ?? false,
        })
        .returning();

      if (pdfTemplateOverrides !== undefined) {
        await this.syncPdfTemplateOverrides(
          tx,
          rows[0].supplierGroupId,
          pdfTemplateOverrides,
        );
      }

      const hydratedOverrides = await this.getOverridesForGroup(
        rows[0].supplierGroupId,
        tx,
      );

      await emitEvent(tx, {
        entityType: EntityType.SUPPLIER_GROUP,
        entityId: rows[0].supplierGroupId,
        eventType: EventType.CREATED,
        entityDisplayName: rows[0].groupCode,
        payload: { ...dto, pdfTemplateOverrides: hydratedOverrides },
        actor: userId,
      });

      return { ...rows[0], pdfTemplateOverrides: hydratedOverrides };
    });
  }

  async update(id: string, dto: UpdateSupplierGroupDto, userId?: string) {
    const sanitizedDto = sanitizeSupplierGroupPayload(dto);
    const { pdfTemplateOverrides, ...groupFields } = sanitizedDto;
    return await this.db.transaction(async (tx) => {
      const existing = await this.findOne(id, tx);

      const updatePayload = buildUpdatePayload(groupFields) as Partial<
        typeof supplierGroups.$inferInsert
      >;

      let updatedRow = existing;
      if (Object.keys(updatePayload).length > 0) {
        const rows = await tx
          .update(supplierGroups)
          .set(updatePayload)
          .where(eq(supplierGroups.supplierGroupId, id))
          .returning();
        updatedRow = {
          ...rows[0],
          pdfTemplateOverrides: existing.pdfTemplateOverrides,
        };
      }

      if (pdfTemplateOverrides !== undefined) {
        await this.syncPdfTemplateOverrides(tx, id, pdfTemplateOverrides);
      }

      const hydratedOverrides = await this.getOverridesForGroup(id, tx);

      await emitEvent(tx, {
        entityType: EntityType.SUPPLIER_GROUP,
        entityId: updatedRow.supplierGroupId,
        eventType: EventType.UPDATED,
        entityDisplayName: updatedRow.groupCode,
        payload: { ...dto, pdfTemplateOverrides: hydratedOverrides },
        actor: userId,
      });

      return { ...updatedRow, pdfTemplateOverrides: hydratedOverrides };
    });
  }

  async delete(id: string, userId?: string) {
    return await this.db.transaction(async (tx) => {
      const existing = await this.findOne(id, tx);

      // Check for referencing suppliers
      const deps = await tx
        .select({ count: sql<number>`count(*)` })
        .from(suppliers)
        .where(eq(suppliers.supplierGroupId, id));

      if (Number(deps[0].count) > 0) {
        throw new ConflictException(
          `Cannot delete supplier group '${id}' because it is currently assigned to one or more suppliers.`,
        );
      }

      await tx
        .delete(supplierGroups)
        .where(eq(supplierGroups.supplierGroupId, id));

      await emitEvent(tx, {
        entityType: EntityType.SUPPLIER_GROUP,
        entityId: id,
        eventType: EventType.DELETED,
        entityDisplayName: existing.groupCode,
        payload: {},
        actor: userId,
      });

      return { deleted: true };
    });
  }
}
