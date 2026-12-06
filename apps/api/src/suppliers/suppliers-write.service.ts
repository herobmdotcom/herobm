import {
  suppliers as coreSuppliers,
  masterDataEvents,
  organizations,
  supplierExpiries,
} from '@herobm/db-schema';
import {
  ORGANIZATION_STATE,
  SUPPLIER_STATE,
  SUPPLIER_TRANSITIONS,
  SupplierState,
} from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { AuditMode, calculateAuditTrail } from '../common/audit';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { buildUpdatePayload } from '../common/utils/drizzle-utils';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import {
  BulkUpdateSuppliersDto,
  CreateSupplierDto,
  CreateSupplierExpiryDto,
  UpdateSupplierDto,
  UpdateSupplierExpiryDto,
} from './dto';

@Injectable()
export class SuppliersWriteService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private appConfig: AppConfigService,
  ) {}

  private readonly logger = new Logger(SuppliersWriteService.name);

  /**
   * Create a new supplier in herobm_core.
   * Vendor number uniqueness is enforced by the DB UNIQUE constraint.
   */
  async create(dto: CreateSupplierDto, actor: string) {
    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const {
        name,
        businessNumber,
        isTaxRegistered,
        address1Line1,
        address1Line2,
        address1City,
        address1StateOrProvince,
        address1PostalCode,
        address1Country,
        telephone1,
        fax,
        emailAddress1,
        vendorNumber,
        organizationId,
        ...supplierFields
      } = dto;

      let orgRecord;
      if (organizationId) {
        const existingOrgs = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.organizationId, organizationId))
          .limit(1);

        if (existingOrgs.length === 0) {
          throw new BadRequestException(
            `Organization with id '${organizationId}' does not exist`,
          );
        }
        orgRecord = existingOrgs[0];
      } else {
        [orgRecord] = await tx
          .insert(organizations)
          .values({
            stateCode: ORGANIZATION_STATE.ACTIVE,
            name,
            businessNumber: businessNumber || null,
            isTaxRegistered: isTaxRegistered ?? false,
            headquartersAddressLine1: address1Line1,
            headquartersAddressLine2: address1Line2,
            headquartersCity: address1City,
            headquartersStateOrProvince: address1StateOrProvince,
            headquartersPostalCode: address1PostalCode,
            headquartersCountry: address1Country,
            telephone: telephone1,
            fax,
            email: emailAddress1,
          })
          .returning();
      }

      const [supplier] = await tx
        .insert(coreSuppliers)
        .values({
          ...supplierFields,
          vendorNumber,
          organizationId: orgRecord.organizationId,
          currencyCode: dto.currencyCode || this.appConfig.homeCurrency(),
          createdBy: actor,
          stateCode: SUPPLIER_STATE.ACTIVE,
          source: 'app',
          isPurchasingBlocked: false,
        })
        .returning();

      await emitEvent(tx, {
        entityType: EntityType.SUPPLIER,
        entityId: supplier.vendorId,
        eventType: EventType.CREATED,
        entityDisplayName: dto.name,
        payload: dto,
        actor,
      });

      return {
        ...supplier,
        name: orgRecord.name,
        businessNumber: orgRecord.businessNumber,
        isTaxRegistered: orgRecord.isTaxRegistered,
        address1Line1: dto.address1Line1,
        address1Line2: dto.address1Line2,
        address1City: dto.address1City,
        address1StateOrProvince: dto.address1StateOrProvince,
        address1PostalCode: dto.address1PostalCode,
        address1Country: dto.address1Country,
        telephone1: orgRecord.telephone,
        fax: orgRecord.fax,
        emailAddress1: orgRecord.email,
      };
    });

    this.logger.log(
      `Supplier created: ${dto.vendorNumber} (ID: ${result.vendorId}) by ${actor}`,
    );
    return result;
  }

  /**
   * Update a supplier.
   */
  async update(id: string, dto: UpdateSupplierDto, actor: string) {
    const existingRows = await this.db
      .select({
        supplier: coreSuppliers,
        organization: organizations,
      })
      .from(coreSuppliers)
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(eq(coreSuppliers.vendorId, id))
      .limit(1);

    if (existingRows.length === 0) {
      throw new NotFoundException(`Supplier '${id}' not found`);
    }
    const existing = existingRows[0].supplier;
    const orgRow = existingRows[0].organization;
    const existingOrgName = orgRow?.name;

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const {
        name,
        businessNumber,
        isTaxRegistered,
        address1Line1,
        address1Line2,
        address1City,
        address1StateOrProvince,
        address1PostalCode,
        address1Country,
        telephone1,
        fax,
        emailAddress1,
        ...rawSupplierFields
      } = dto;

      const trimNullable = (val: string | null | undefined) =>
        typeof val === 'string' ? val.trim() || null : val;

      const orgUpdate: Partial<typeof organizations.$inferInsert> = {};
      if (name !== undefined) orgUpdate.name = name;
      if (businessNumber !== undefined)
        orgUpdate.businessNumber = businessNumber;
      if (isTaxRegistered !== undefined)
        orgUpdate.isTaxRegistered = isTaxRegistered;
      if (address1Line1 !== undefined)
        orgUpdate.headquartersAddressLine1 = address1Line1;
      if (address1Line2 !== undefined)
        orgUpdate.headquartersAddressLine2 = address1Line2;
      if (address1City !== undefined) orgUpdate.headquartersCity = address1City;
      if (address1StateOrProvince !== undefined)
        orgUpdate.headquartersStateOrProvince = address1StateOrProvince;
      if (address1PostalCode !== undefined)
        orgUpdate.headquartersPostalCode = address1PostalCode;
      if (address1Country !== undefined)
        orgUpdate.headquartersCountry = address1Country;
      if (telephone1 !== undefined)
        orgUpdate.telephone = trimNullable(telephone1);
      if (fax !== undefined) orgUpdate.fax = trimNullable(fax);
      if (emailAddress1 !== undefined)
        orgUpdate.email = trimNullable(emailAddress1);

      const { stateCode: rawStateCode, ...restSupplierFields } =
        rawSupplierFields;
      const supplierUpdate: Partial<typeof coreSuppliers.$inferInsert> =
        buildUpdatePayload({
          ...restSupplierFields,
          ...(rawStateCode !== undefined && {
            stateCode: rawStateCode as SupplierState,
          }),
        });

      const audit = calculateAuditTrail(
        supplierUpdate,
        existing,
        AuditMode.DIFF,
      );

      if (Object.keys(orgUpdate).length > 0 && existing.organizationId) {
        await tx
          .update(organizations)
          .set({ ...orgUpdate, modifiedOn: new Date() })
          .where(eq(organizations.organizationId, existing.organizationId));
      }

      let updated = existing;
      if (audit.hasChanges) {
        const [res] = await tx
          .update(coreSuppliers)
          .set({
            ...audit.changes,
            modifiedOn: new Date(),
          })
          .where(eq(coreSuppliers.vendorId, id))
          .returning();
        updated = res;
      }

      if (audit.hasChanges || Object.keys(orgUpdate).length > 0) {
        const changedKeys = Object.keys(audit.changes);
        const isStatusOnly =
          changedKeys.length === 1 &&
          changedKeys[0] === 'stateCode' &&
          Object.keys(orgUpdate).length === 0;

        const displayName = orgUpdate.name || existingOrgName || 'Unknown';

        if (isStatusOnly) {
          await emitEvent(tx, {
            entityType: EntityType.SUPPLIER,
            entityId: id,
            eventType: EventType.STATUS_CHANGED,
            entityDisplayName: displayName,
            payload: {
              from: existing.stateCode,
              to: audit.changes.stateCode,
            },
            actor,
          });
        } else {
          await emitEvent(tx, {
            entityType: EntityType.SUPPLIER,
            entityId: id,
            eventType: EventType.UPDATED,
            entityDisplayName: displayName,
            payload: {
              changes: { ...audit.changes, ...orgUpdate },
              previousValues: audit.previousValues,
            },
            actor,
          });
        }
      }

      const pickOrg = <K extends keyof typeof organizations.$inferInsert, T>(
        key: K,
        fallback: T,
      ) => (key in orgUpdate ? orgUpdate[key] : fallback) as T;

      return {
        ...updated,
        name: pickOrg('name', orgRow?.name),
        businessNumber: pickOrg('businessNumber', orgRow?.businessNumber),
        isTaxRegistered: pickOrg('isTaxRegistered', orgRow?.isTaxRegistered),
        address1Line1: pickOrg(
          'headquartersAddressLine1',
          orgRow?.headquartersAddressLine1,
        ),
        address1Line2: pickOrg(
          'headquartersAddressLine2',
          orgRow?.headquartersAddressLine2,
        ),
        address1City: pickOrg('headquartersCity', orgRow?.headquartersCity),
        address1StateOrProvince: pickOrg(
          'headquartersStateOrProvince',
          orgRow?.headquartersStateOrProvince,
        ),
        address1PostalCode: pickOrg(
          'headquartersPostalCode',
          orgRow?.headquartersPostalCode,
        ),
        address1Country: pickOrg(
          'headquartersCountry',
          orgRow?.headquartersCountry,
        ),
        telephone1: pickOrg('telephone', orgRow?.telephone),
        fax: pickOrg('fax', orgRow?.fax),
        emailAddress1: pickOrg('email', orgRow?.email),
      };
    });

    this.logger.log(`Supplier updated: ${id} by ${actor}`);
    return result;
  }

  /**
   * Archive a supplier.
   */
  async archive(id: string, actor: string) {
    return await this.changeSupplierState(id, SUPPLIER_STATE.ARCHIVED, actor);
  }

  /**
   * Unarchive a supplier.
   */
  async unarchive(id: string, actor: string) {
    const existing = await this.db
      .select()
      .from(coreSuppliers)
      .where(eq(coreSuppliers.vendorId, id))
      .limit(1);

    if (existing.length === 0) {
      throw new NotFoundException(`Supplier '${id}' not found`);
    }

    if (existing[0].stateCode !== SUPPLIER_STATE.ARCHIVED) {
      throw new BadRequestException(`Supplier '${id}' is not archived`);
    }

    const lastEvent = await this.db
      .select()
      .from(masterDataEvents)
      .where(
        sql`${masterDataEvents.entityId} = ${id} AND ${masterDataEvents.entityType} = ${EntityType.SUPPLIER} AND ${masterDataEvents.eventType} = ${EventType.ARCHIVED}`,
      )
      .orderBy(sql`${masterDataEvents.createdOn} DESC`)
      .limit(1);

    const previousState =
      ((lastEvent[0]?.payload as Record<string, unknown>)?.from as string) ||
      SUPPLIER_STATE.ACTIVE;

    return await this.changeSupplierState(
      id,
      previousState as SupplierState,
      actor,
    );
  }

  /**
   * Centralised state transition logic for suppliers.
   */
  async changeSupplierState(
    vendorId: string,
    newState: SupplierState,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;

    const existingRows = await db
      .select({
        supplier: coreSuppliers,
        organizationName: organizations.name,
      })
      .from(coreSuppliers)
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(eq(coreSuppliers.vendorId, vendorId))
      .limit(1);

    if (existingRows.length === 0) {
      throw new NotFoundException(`Supplier '${vendorId}' not found`);
    }

    const existing = existingRows[0].supplier;
    const organizationName = existingRows[0].organizationName;

    const currentState = existing.stateCode;

    if (currentState === newState) {
      return existing;
    }

    // Validation
    const allowed = SUPPLIER_TRANSITIONS[currentState] || [];
    if (!allowed.includes(newState)) {
      throw new BadRequestException(
        `Invalid supplier state transition: '${currentState}' -> '${newState}'. Valid next states: ${allowed.join(', ') || 'None'}`,
      );
    }

    const [updated] = await db
      .update(coreSuppliers)
      .set({ stateCode: newState, modifiedOn: new Date() })
      .where(eq(coreSuppliers.vendorId, vendorId))
      .returning();

    const targetTx = tx || this.db;
    const eventPayload = {
      from: currentState,
      to: newState,
    };

    if (newState === SUPPLIER_STATE.ARCHIVED) {
      await emitEvent(targetTx as unknown as Parameters<typeof emitEvent>[0], {
        entityType: EntityType.SUPPLIER,
        entityId: vendorId,
        eventType: EventType.ARCHIVED,
        entityDisplayName: organizationName || 'Unknown',
        payload: eventPayload,
        actor,
      });
    } else if (currentState === SUPPLIER_STATE.ARCHIVED) {
      await emitEvent(targetTx as unknown as Parameters<typeof emitEvent>[0], {
        entityType: EntityType.SUPPLIER,
        entityId: vendorId,
        eventType: EventType.UNARCHIVED,
        entityDisplayName: organizationName || 'Unknown',
        payload: eventPayload,
        actor,
      });
    } else {
      await emitEvent(targetTx as unknown as Parameters<typeof emitEvent>[0], {
        entityType: EntityType.SUPPLIER,
        entityId: vendorId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: organizationName || 'Unknown',
        payload: eventPayload,
        actor,
      });
    }

    return updated;
  }

  // --- Expiries Methods ---

  async createExpiry(
    vendorId: string,
    dto: CreateSupplierExpiryDto,
    actor: string,
  ) {
    const existing = await this.db
      .select({ id: coreSuppliers.vendorId, name: organizations.name })
      .from(coreSuppliers)
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(eq(coreSuppliers.vendorId, vendorId));
    if (existing.length === 0)
      throw new NotFoundException('Supplier not found');

    const result = await this.db
      .insert(supplierExpiries)
      .values({
        vendorId,
        expiryType: dto.expiryType,
        expiryDate: dto.expiryDate,
        notes: dto.notes,
        createdBy: actor,
      })
      .returning();

    await emitEvent(this.db as unknown as Parameters<typeof emitEvent>[0], {
      entityType: EntityType.SUPPLIER,
      entityId: vendorId,
      eventType: EventType.ADDED_EXPIRY,
      entityDisplayName: existing[0].name || 'Unknown',
      payload: { expiryType: dto.expiryType },
      actor,
    });
    return result[0];
  }

  async updateExpiry(
    vendorId: string,
    expiryId: string,
    dto: UpdateSupplierExpiryDto,
    actor: string,
  ) {
    const existing = await this.db
      .select({
        expiryId: supplierExpiries.expiryId,
        vendorId: supplierExpiries.vendorId,
        supplierName: organizations.name,
      })
      .from(supplierExpiries)
      .innerJoin(
        coreSuppliers,
        eq(coreSuppliers.vendorId, supplierExpiries.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(
        sql`${supplierExpiries.expiryId} = ${expiryId} AND ${supplierExpiries.vendorId} = ${vendorId}`,
      );

    if (existing.length === 0)
      throw new NotFoundException('Expiry not found on this vendor');

    const updateData: {
      modifiedOn: ReturnType<typeof sql>;
      expiryType?: 'insurance' | 'tax_certificate' | 'trial_period' | 'other';
      expiryDate?: string;
      notes?: string;
    } = { modifiedOn: sql`NOW()` };
    if (dto.expiryType !== undefined) updateData.expiryType = dto.expiryType;
    if (dto.expiryDate !== undefined) updateData.expiryDate = dto.expiryDate;
    if (dto.notes !== undefined) updateData.notes = dto.notes;

    const result = await this.db
      .update(supplierExpiries)
      .set(updateData)
      .where(eq(supplierExpiries.expiryId, expiryId))
      .returning();

    await emitEvent(this.db as unknown as Parameters<typeof emitEvent>[0], {
      entityType: EntityType.SUPPLIER,
      entityId: vendorId,
      eventType: EventType.UPDATED_EXPIRY,
      entityDisplayName: existing[0].supplierName || 'Unknown',
      payload: { expiryId },
      actor,
    });
    return result[0];
  }

  async deleteExpiry(vendorId: string, expiryId: string, actor: string) {
    const existing = await this.db
      .select({
        expiryType: supplierExpiries.expiryType,
        supplierName: organizations.name,
      })
      .from(supplierExpiries)
      .innerJoin(
        coreSuppliers,
        eq(coreSuppliers.vendorId, supplierExpiries.vendorId),
      )
      .leftJoin(
        organizations,
        eq(coreSuppliers.organizationId, organizations.organizationId),
      )
      .where(
        sql`${supplierExpiries.expiryId} = ${expiryId} AND ${supplierExpiries.vendorId} = ${vendorId}`,
      );

    if (existing.length === 0) throw new NotFoundException('Expiry not found');

    const type = existing[0].expiryType;

    await this.db
      .delete(supplierExpiries)
      .where(eq(supplierExpiries.expiryId, expiryId));

    await emitEvent(this.db as unknown as Parameters<typeof emitEvent>[0], {
      entityType: EntityType.SUPPLIER,
      entityId: vendorId,
      eventType: EventType.DELETED_EXPIRY,
      entityDisplayName: existing[0].supplierName || 'Unknown',
      payload: { type },
      actor,
    });
    return { status: 'deleted' };
  }

  /**
   * Bulk update curated fields across multiple suppliers.
   * Runs in a single transaction with chunked execution and comprehensive audit events.
   */
  async bulkUpdate(
    dto: BulkUpdateSuppliersDto,
    actor: string,
  ): Promise<{ updatedCount: number; skippedCount: number }> {
    const uniqueIds = Array.from(new Set(dto.ids));
    if (uniqueIds.length === 0) {
      return { updatedCount: 0, skippedCount: 0 };
    }

    const targetChanges: Partial<typeof coreSuppliers.$inferInsert> = {};
    if (dto.supplierGroupId !== undefined)
      targetChanges.supplierGroupId = dto.supplierGroupId;
    if (dto.tradingTermsId !== undefined)
      targetChanges.tradingTermsId = dto.tradingTermsId;
    if (dto.taxPositionId !== undefined)
      targetChanges.taxPositionId = dto.taxPositionId;
    if (dto.currencyCode !== undefined)
      targetChanges.currencyCode = dto.currencyCode;
    if (dto.isPurchasingBlocked !== undefined)
      targetChanges.isPurchasingBlocked = dto.isPurchasingBlocked;
    if (dto.isPaymentBlocked !== undefined)
      targetChanges.isPaymentBlocked = dto.isPaymentBlocked;
    if (dto.stateCode !== undefined) targetChanges.stateCode = dto.stateCode;

    if (Object.keys(targetChanges).length === 0) {
      return { updatedCount: 0, skippedCount: uniqueIds.length };
    }

    return await this.db.transaction(async (tx: DrizzleDB) => {
      let updatedCount = 0;
      let skippedCount = 0;
      const CHUNK_SIZE = 500;

      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        // n-plus-one-ignore: Batch chunked by CHUNK_SIZE
        const existingRows = await tx // n-plus-one-ignore
          .select({
            supplier: coreSuppliers,
            organizationName: organizations.name,
          })
          .from(coreSuppliers)
          .leftJoin(
            organizations,
            eq(coreSuppliers.organizationId, organizations.organizationId),
          )
          .where(inArray(coreSuppliers.vendorId, chunk));

        const foundMap = new Map(
          existingRows.map((r) => [r.supplier.vendorId, r]),
        );

        for (const id of chunk) {
          if (!foundMap.has(id)) {
            throw new NotFoundException(`Supplier with id '${id}' not found`);
          }
        }

        for (const item of existingRows) {
          const supplier = item.supplier;
          const orgName = item.organizationName;

          if (
            dto.stateCode !== undefined &&
            dto.stateCode !== supplier.stateCode
          ) {
            const allowed = SUPPLIER_TRANSITIONS[supplier.stateCode] || [];
            if (!allowed.includes(dto.stateCode)) {
              throw new BadRequestException(
                `Cannot transition supplier '${supplier.vendorNumber}' from '${supplier.stateCode}' to '${dto.stateCode}'. Allowed transitions: ${allowed.join(', ')}`,
              );
            }
          }

          const audit = calculateAuditTrail(
            targetChanges,
            supplier,
            AuditMode.DIFF,
          );

          if (!audit.hasChanges) {
            skippedCount++;
            continue;
          }

          updatedCount++;
          await tx
            .update(coreSuppliers)
            .set({
              ...audit.changes,
              modifiedOn: new Date(),
            })
            .where(eq(coreSuppliers.vendorId, supplier.vendorId));

          const changedKeys = Object.keys(audit.changes);
          const isStatusOnly =
            changedKeys.length === 1 && changedKeys[0] === 'stateCode';

          if (isStatusOnly) {
            await emitEvent(tx, {
              entityType: EntityType.SUPPLIER,
              entityId: supplier.vendorId,
              eventType: EventType.STATUS_CHANGED,
              entityDisplayName: orgName || supplier.vendorNumber,
              payload: {
                from: audit.previousValues.stateCode,
                to: audit.changes.stateCode,
              },
              actor,
            });
          } else {
            await emitEvent(tx, {
              entityType: EntityType.SUPPLIER,
              entityId: supplier.vendorId,
              eventType: EventType.UPDATED,
              entityDisplayName: orgName || supplier.vendorNumber,
              payload: {
                changes: audit.changes,
                previousValues: audit.previousValues,
              },
              actor,
            });
          }
        }
      }

      this.logger.log(
        `Bulk updated ${updatedCount} suppliers (${skippedCount} skipped) by ${actor}`,
      );
      return { updatedCount, skippedCount };
    });
  }
}
