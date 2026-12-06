import {
  customers,
  masterDataEvents,
  organizationOrganizationLinks,
  organizations,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  CUSTOMER_TRANSITIONS,
  CustomerState,
  ORGANIZATION_STATE,
  SystemResource,
} from '@herobm/shared';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Enforcer } from 'casbin';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

import { AuditMode, calculateAuditTrail } from '../common/audit';
import {
  BulkUpdateCustomersDto,
  CreateCustomerDto,
  UpdateCustomerDto,
} from './dto';

const isUuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

import { buildUpdatePayload } from '../common/utils/drizzle-utils';
import { AppConfigService } from '../settings/app-config.service';

@Injectable()
export class CustomersWriteService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly appConfig: AppConfigService,
    @Inject(CASBIN_ENFORCER) private readonly enforcer: Enforcer,
  ) {}

  // Phase 8: [x] Implement strict server-side diffing in `CustomersWriteService`
  private readonly logger = new Logger(CustomersWriteService.name);

  async create(dto: CreateCustomerDto, actor: string) {
    // 1. Check if customer number exists in core
    const coreExisting = await this.db
      .select({ id: customers.customerId })
      .from(customers)
      .where(eq(customers.customerNumber, dto.customerNumber))
      .limit(1);

    if (coreExisting.length > 0) {
      throw new BadRequestException(
        `Customer number '${dto.customerNumber}' already exists in application data`,
      );
    }

    // Legacy ABM customers are now in core — the check above covers both.

    const sanitizedDto = buildUpdatePayload(dto);

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const {
        name,
        businessNumber,
        isTaxRegistered,
        billingAddressLine1,
        billingAddressLine2,
        billingAddressCity,
        billingAddressStateOrProvince,
        billingAddressPostalCode,
        billingAddressCountry,
        telephone1,
        fax,
        emailAddress1,
        organizationId,
        parentCustomerId,
        ...customerFields
      } = sanitizedDto;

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
            name: name ?? dto.name,
            businessNumber: businessNumber || null,
            isTaxRegistered: isTaxRegistered ?? false,
            headquartersAddressLine1: billingAddressLine1,
            headquartersAddressLine2: billingAddressLine2,
            headquartersCity: billingAddressCity,
            headquartersStateOrProvince: billingAddressStateOrProvince,
            headquartersPostalCode: billingAddressPostalCode,
            headquartersCountry: billingAddressCountry,
            telephone: telephone1,
            fax,
            email: emailAddress1,
          })
          .returning();
      }

      const [customer] = await tx
        .insert(customers)
        .values({
          ...customerFields,
          customerNumber: dto.customerNumber,
          organizationId: orgRecord.organizationId,
          stateCode:
            (customerFields.stateCode as CustomerState | undefined) ||
            CUSTOMER_STATE.ACTIVE,
          source: 'system',
          currencyCode:
            customerFields.currencyCode || this.appConfig.homeCurrency(),
          createdBy: actor,
        })
        .returning();

      if (parentCustomerId) {
        const parentRows = await tx
          .select({ organizationId: customers.organizationId })
          .from(customers)
          .where(eq(customers.customerId, parentCustomerId))
          .limit(1);

        if (parentRows.length > 0 && parentRows[0].organizationId) {
          await tx.insert(organizationOrganizationLinks).values({
            sourceOrganizationId: orgRecord.organizationId,
            targetOrganizationId: parentRows[0].organizationId,
            linkType: 'parent_company',
          });
        }
      }

      await emitEvent(tx, {
        entityType: EntityType.CUSTOMER,
        entityId: customer.customerId,
        eventType: EventType.CREATED,
        entityDisplayName: name as string,
        payload: dto,
        actor,
      });

      return {
        ...customer,
        name: orgRecord.name,
        businessNumber: orgRecord.businessNumber,
        isTaxRegistered: orgRecord.isTaxRegistered,
        billingAddressLine1: orgRecord.headquartersAddressLine1,
        billingAddressLine2: orgRecord.headquartersAddressLine2,
        billingAddressCity: orgRecord.headquartersCity,
        billingAddressStateOrProvince: orgRecord.headquartersStateOrProvince,
        billingAddressPostalCode: orgRecord.headquartersPostalCode,
        billingAddressCountry: orgRecord.headquartersCountry,
        telephone1: orgRecord.telephone,
        fax: orgRecord.fax,
        emailAddress1: orgRecord.email,
      };
    });

    this.logger.log(
      `Customer created: ${dto.customerNumber} (ID: ${result.customerId}) by ${actor}`,
    );
    return result;
  }

  async update(
    id: string,
    dto: UpdateCustomerDto,
    actor: string,
    actorRole: string,
  ) {
    const existingRows = await this.db
      .select({
        customer: customers,
        organization: organizations,
      })
      .from(customers)
      .leftJoin(
        organizations,
        eq(customers.organizationId, organizations.organizationId),
      )
      .where(
        isUuid(id) ? eq(customers.customerId, id) : eq(customers.sourceId, id),
      )
      .limit(1);

    if (existingRows.length === 0) {
      throw new NotFoundException(`Customer '${id}' not found`);
    }
    const existing = existingRows[0].customer;
    const orgRow = existingRows[0].organization;
    const existingOrgName = orgRow?.name;
    const sanitizedDto = buildUpdatePayload(dto);

    const existingComposite = {
      ...existing,
      name: orgRow?.name,
      businessNumber: orgRow?.businessNumber,
      isTaxRegistered: orgRow?.isTaxRegistered,
      billingAddressLine1: orgRow?.headquartersAddressLine1,
      billingAddressLine2: orgRow?.headquartersAddressLine2,
      billingAddressCity: orgRow?.headquartersCity,
      billingAddressStateOrProvince: orgRow?.headquartersStateOrProvince,
      billingAddressPostalCode: orgRow?.headquartersPostalCode,
      billingAddressCountry: orgRow?.headquartersCountry,
      telephone1: orgRow?.telephone,
      fax: orgRow?.fax,
      emailAddress1: orgRow?.email,
    };

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const audit = calculateAuditTrail(
        sanitizedDto,
        existingComposite,
        AuditMode.DIFF,
      );

      // Enforce CREDIT_CONTROL permission if any credit fields changed
      if (
        audit.hasChanges &&
        (audit.changes.creditLimit !== undefined ||
          audit.changes.tradingTermsId !== undefined ||
          audit.changes.isOnCreditHold !== undefined ||
          audit.changes.overrideCreditHoldUntil !== undefined)
      ) {
        const canManageCredit = await this.enforcer.enforce(
          actorRole,
          SystemResource.CREDIT_CONTROL,
          'write',
        );
        if (!canManageCredit) {
          throw new ForbiddenException(
            'You do not have permission to modify credit control settings (credit limit, trading terms, or credit holds).',
          );
        }
      }

      const {
        name,
        businessNumber,
        isTaxRegistered,
        billingAddressLine1,
        billingAddressLine2,
        billingAddressCity,
        billingAddressStateOrProvince,
        billingAddressPostalCode,
        billingAddressCountry,
        telephone1,
        fax,
        emailAddress1,
        parentCustomerId: newParentCustomerId,
        ...rawCustomerFields
      } = dto;

      const trimNullable = (val: string | null | undefined) =>
        typeof val === 'string' ? val.trim() || null : val;

      const orgUpdate: Partial<typeof organizations.$inferInsert> = {};
      if (name !== undefined) orgUpdate.name = name;
      if (businessNumber !== undefined)
        orgUpdate.businessNumber = businessNumber;
      if (isTaxRegistered !== undefined)
        orgUpdate.isTaxRegistered = isTaxRegistered;
      if (billingAddressLine1 !== undefined)
        orgUpdate.headquartersAddressLine1 = billingAddressLine1;
      if (billingAddressLine2 !== undefined)
        orgUpdate.headquartersAddressLine2 = billingAddressLine2;
      if (billingAddressCity !== undefined)
        orgUpdate.headquartersCity = billingAddressCity;
      if (billingAddressStateOrProvince !== undefined)
        orgUpdate.headquartersStateOrProvince = billingAddressStateOrProvince;
      if (billingAddressPostalCode !== undefined)
        orgUpdate.headquartersPostalCode = billingAddressPostalCode;
      if (billingAddressCountry !== undefined)
        orgUpdate.headquartersCountry = billingAddressCountry;
      if (telephone1 !== undefined)
        orgUpdate.telephone = trimNullable(telephone1);
      if (fax !== undefined) orgUpdate.fax = trimNullable(fax);
      if (emailAddress1 !== undefined)
        orgUpdate.email = trimNullable(emailAddress1);

      if (Object.keys(orgUpdate).length > 0) {
        await tx
          .update(organizations)
          .set({ ...orgUpdate, modifiedOn: new Date() })
          .where(eq(organizations.organizationId, existing.organizationId!));
      }

      const emptyToNull = <T>(val: T): T | null => (val === '' ? null : val);

      const { stateCode: rawStateCode, ...restCustomerFields } =
        rawCustomerFields;
      const customerUpdate: Partial<typeof customers.$inferInsert> =
        buildUpdatePayload({
          ...restCustomerFields,
          ...(rawStateCode !== undefined && {
            stateCode: rawStateCode as CustomerState,
          }),
          ...(rawCustomerFields.customerGroupId !== undefined && {
            customerGroupId: emptyToNull(rawCustomerFields.customerGroupId),
          }),
          ...(rawCustomerFields.taxPositionId !== undefined && {
            taxPositionId: emptyToNull(rawCustomerFields.taxPositionId),
          }),
          ...(rawCustomerFields.tradingTermsId !== undefined && {
            tradingTermsId: emptyToNull(rawCustomerFields.tradingTermsId),
          }),
          ...(rawCustomerFields.creditLimit !== undefined && {
            creditLimit: emptyToNull(rawCustomerFields.creditLimit),
          }),
          ...(rawCustomerFields.earlyPaymentDiscount !== undefined && {
            earlyPaymentDiscount: emptyToNull(
              rawCustomerFields.earlyPaymentDiscount,
            ),
          }),
          ...(rawCustomerFields.earlyPaymentDiscountDays !== undefined && {
            earlyPaymentDiscountDays: emptyToNull(
              rawCustomerFields.earlyPaymentDiscountDays,
            ),
          }),
        });

      // Perform the update
      let updated = existing;
      if (Object.keys(customerUpdate).length > 0) {
        const [u] = await tx
          .update(customers)
          .set({
            ...customerUpdate,
            modifiedOn: new Date(),
          })
          .where(eq(customers.customerId, id))
          .returning();
        updated = u;
      }

      if (newParentCustomerId !== undefined) {
        // Find existing parent link
        const existingLink = await tx
          .select({ linkId: organizationOrganizationLinks.linkId })
          .from(organizationOrganizationLinks)
          .where(
            and(
              eq(
                organizationOrganizationLinks.sourceOrganizationId,
                existing.organizationId!,
              ),
              eq(organizationOrganizationLinks.linkType, 'parent_company'),
            ),
          )
          .limit(1);

        if (newParentCustomerId) {
          const parentRows = await tx
            .select({ organizationId: customers.organizationId })
            .from(customers)
            .where(eq(customers.customerId, newParentCustomerId))
            .limit(1);

          if (parentRows.length > 0 && parentRows[0].organizationId) {
            if (existingLink.length > 0) {
              await tx
                .update(organizationOrganizationLinks)
                .set({ targetOrganizationId: parentRows[0].organizationId })
                .where(
                  eq(
                    organizationOrganizationLinks.linkId,
                    existingLink[0].linkId,
                  ),
                );
            } else {
              await tx.insert(organizationOrganizationLinks).values({
                sourceOrganizationId: existing.organizationId!,
                targetOrganizationId: parentRows[0].organizationId,
                linkType: 'parent_company',
              });
            }
          }
        } else {
          // Cleared parent customer
          if (existingLink.length > 0) {
            await tx
              .delete(organizationOrganizationLinks)
              .where(
                eq(
                  organizationOrganizationLinks.linkId,
                  existingLink[0].linkId,
                ),
              );
          }
        }
      }

      // Record audit event if something actually changed
      if (audit.hasChanges) {
        const changedKeys = Object.keys(audit.changes);
        const isStatusOnly =
          changedKeys.length === 1 && changedKeys[0] === 'stateCode';

        if (isStatusOnly) {
          await emitEvent(tx, {
            entityType: EntityType.CUSTOMER,
            entityId: id,
            eventType: EventType.STATUS_CHANGED,
            entityDisplayName: existingOrgName || updated.customerNumber,
            payload: {
              from: audit.previousValues.stateCode,
              to: audit.changes.stateCode,
            },
            actor,
          });
        } else {
          await emitEvent(tx, {
            entityType: EntityType.CUSTOMER,
            entityId: id,
            eventType: EventType.UPDATED,
            entityDisplayName: existingOrgName || updated.customerNumber,
            payload: {
              changes: audit.changes,
              previousValues: audit.previousValues,
            },
            actor,
          });
        }
      }

      // Merge updated organization fields (either what was updated, or what existed)
      const pickOrg = <K extends keyof typeof organizations.$inferInsert, T>(
        key: K,
        fallback: T,
      ) => (key in orgUpdate ? orgUpdate[key] : fallback) as T;

      return {
        ...updated,
        name: pickOrg('name', orgRow?.name),
        businessNumber: pickOrg('businessNumber', orgRow?.businessNumber),
        isTaxRegistered: pickOrg('isTaxRegistered', orgRow?.isTaxRegistered),
        billingAddressLine1: pickOrg(
          'headquartersAddressLine1',
          orgRow?.headquartersAddressLine1,
        ),
        billingAddressLine2: pickOrg(
          'headquartersAddressLine2',
          orgRow?.headquartersAddressLine2,
        ),
        billingAddressCity: pickOrg(
          'headquartersCity',
          orgRow?.headquartersCity,
        ),
        billingAddressStateOrProvince: pickOrg(
          'headquartersStateOrProvince',
          orgRow?.headquartersStateOrProvince,
        ),
        billingAddressPostalCode: pickOrg(
          'headquartersPostalCode',
          orgRow?.headquartersPostalCode,
        ),
        billingAddressCountry: pickOrg(
          'headquartersCountry',
          orgRow?.headquartersCountry,
        ),
        telephone1: pickOrg('telephone', orgRow?.telephone),
        fax: pickOrg('fax', orgRow?.fax),
        emailAddress1: pickOrg('email', orgRow?.email),
      };
    });

    this.logger.log(`Customer updated: ${id} by ${actor}`);
    return result;
  }

  /**
   * Archive an customer.
   */
  async archive(id: string, actor: string) {
    return await this.changeCustomerState(id, CUSTOMER_STATE.ARCHIVED, actor);
  }

  /**
   * Unarchive an customer.
   */
  async unarchive(id: string, actor: string) {
    if (!isUuid(id)) {
      throw new BadRequestException(
        `Customer '${id}' is a legacy ABM customer.`,
      );
    }

    const existing = await this.db
      .select()
      .from(customers)
      .where(eq(customers.customerId, id))
      .limit(1);

    if (existing.length === 0) {
      throw new NotFoundException(`Customer '${id}' not found`);
    }

    if (existing[0].stateCode !== CUSTOMER_STATE.ARCHIVED) {
      throw new BadRequestException(`Customer '${id}' is not archived`);
    }

    const lastEvent = await this.db
      .select()
      .from(masterDataEvents)
      .where(
        sql`${masterDataEvents.entityId} = ${id} AND ${masterDataEvents.eventType} = ${EventType.ARCHIVED}`,
      )
      .orderBy(sql`${masterDataEvents.createdOn} DESC`)
      .limit(1);

    const previousState =
      ((lastEvent[0]?.payload as Record<string, unknown>)?.from as string) ||
      CUSTOMER_STATE.ACTIVE;

    return await this.changeCustomerState(
      id,
      previousState as CustomerState,
      actor,
    );
  }

  /**
   * Centralised state transition logic for customers.
   * Validates against the shared transition map and records audit events.
   */
  async changeCustomerState(
    customerId: string,
    newState: CustomerState,
    actor: string,
    tx?: DrizzleDB,
  ) {
    const db = tx || this.db;

    const existing = await db
      .select({
        customer: customers,
        organizationName: organizations.name,
      })
      .from(customers)
      .leftJoin(
        organizations,
        eq(customers.organizationId, organizations.organizationId),
      )
      .where(eq(customers.customerId, customerId))
      .limit(1);

    if (existing.length === 0) {
      throw new NotFoundException(`Customer '${customerId}' not found`);
    }
    const currentState = existing[0].customer.stateCode;

    if (currentState === newState) {
      return existing[0].customer;
    }

    // Validation
    const allowed = CUSTOMER_TRANSITIONS[currentState] || [];
    if (!allowed.includes(newState)) {
      throw new BadRequestException(
        `Invalid customer state transition: '${currentState}' -> '${newState}'. Valid next states: ${allowed.join(', ') || 'None'}`,
      );
    }

    const [updated] = await db
      .update(customers)
      .set({
        stateCode: newState,
        modifiedOn: new Date(),
      })
      .where(eq(customers.customerId, customerId))
      .returning();

    const targetTx = tx || this.db;
    const eventPayload = { from: currentState, to: newState };

    if (newState === CUSTOMER_STATE.ARCHIVED) {
      await emitEvent(targetTx, {
        entityType: EntityType.CUSTOMER,
        entityId: customerId,
        eventType: EventType.ARCHIVED,
        entityDisplayName: existing[0].organizationName ?? '',
        payload: eventPayload,
        actor,
      });
    } else if (currentState === CUSTOMER_STATE.ARCHIVED) {
      await emitEvent(targetTx, {
        entityType: EntityType.CUSTOMER,
        entityId: customerId,
        eventType: EventType.UNARCHIVED,
        entityDisplayName: existing[0].organizationName ?? '',
        payload: eventPayload,
        actor,
      });
    } else {
      await emitEvent(targetTx, {
        entityType: EntityType.CUSTOMER,
        entityId: customerId,
        eventType: EventType.STATUS_CHANGED,
        entityDisplayName: existing[0].organizationName ?? '',
        payload: eventPayload,
        actor,
      });
    }

    return updated;
  }

  /**
   * Bulk update curated fields across multiple customers.
   * Runs in a single transaction with chunked execution and comprehensive audit events.
   */
  async bulkUpdate(
    dto: BulkUpdateCustomersDto,
    actor: string,
    actorRole: string,
  ): Promise<{ updatedCount: number; skippedCount: number }> {
    const uniqueIds = Array.from(new Set(dto.ids));
    if (uniqueIds.length === 0) {
      return { updatedCount: 0, skippedCount: 0 };
    }

    const hasCreditFields =
      dto.isOnCreditHold !== undefined ||
      dto.tradingTermsId !== undefined ||
      dto.creditLimit !== undefined;

    if (hasCreditFields) {
      const canManageCredit = await this.enforcer.enforce(
        actorRole,
        SystemResource.CREDIT_CONTROL,
        'write',
      );
      if (!canManageCredit) {
        throw new ForbiddenException(
          'You do not have permission to modify credit control settings (credit limit, trading terms, or credit holds).',
        );
      }
    }

    const targetChanges: Partial<typeof customers.$inferInsert> = {};
    if (dto.customerGroupId !== undefined)
      targetChanges.customerGroupId = dto.customerGroupId;
    if (dto.taxPositionId !== undefined)
      targetChanges.taxPositionId = dto.taxPositionId;
    if (dto.tradingTermsId !== undefined)
      targetChanges.tradingTermsId = dto.tradingTermsId;
    if (dto.priceTier !== undefined) targetChanges.priceTier = dto.priceTier;
    if (dto.currencyCode !== undefined)
      targetChanges.currencyCode = dto.currencyCode;
    if (dto.isOnCreditHold !== undefined)
      targetChanges.isOnCreditHold = dto.isOnCreditHold;
    if (dto.creditLimit !== undefined)
      targetChanges.creditLimit = dto.creditLimit;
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
            customer: customers,
            organizationName: organizations.name,
          })
          .from(customers)
          .leftJoin(
            organizations,
            eq(customers.organizationId, organizations.organizationId),
          )
          .where(inArray(customers.customerId, chunk));

        const foundMap = new Map(
          existingRows.map((r) => [r.customer.customerId, r]),
        );

        for (const id of chunk) {
          if (!foundMap.has(id)) {
            throw new NotFoundException(`Customer with id '${id}' not found`);
          }
        }

        for (const item of existingRows) {
          const customer = item.customer;
          const orgName = item.organizationName;

          if (
            dto.stateCode !== undefined &&
            dto.stateCode !== customer.stateCode
          ) {
            const allowed = CUSTOMER_TRANSITIONS[customer.stateCode] || [];
            if (!allowed.includes(dto.stateCode)) {
              throw new BadRequestException(
                `Cannot transition customer '${customer.customerNumber}' from '${customer.stateCode}' to '${dto.stateCode}'. Allowed transitions: ${allowed.join(', ')}`,
              );
            }
          }

          const audit = calculateAuditTrail(
            targetChanges,
            customer,
            AuditMode.DIFF,
          );

          if (!audit.hasChanges) {
            skippedCount++;
            continue;
          }

          updatedCount++;
          await tx
            .update(customers)
            .set({
              ...audit.changes,
              modifiedOn: new Date(),
            })
            .where(eq(customers.customerId, customer.customerId));

          const changedKeys = Object.keys(audit.changes);
          const isStatusOnly =
            changedKeys.length === 1 && changedKeys[0] === 'stateCode';

          if (isStatusOnly) {
            await emitEvent(tx, {
              entityType: EntityType.CUSTOMER,
              entityId: customer.customerId,
              eventType: EventType.STATUS_CHANGED,
              entityDisplayName: orgName || customer.customerNumber,
              payload: {
                from: audit.previousValues.stateCode,
                to: audit.changes.stateCode,
              },
              actor,
            });
          } else {
            await emitEvent(tx, {
              entityType: EntityType.CUSTOMER,
              entityId: customer.customerId,
              eventType: EventType.UPDATED,
              entityDisplayName: orgName || customer.customerNumber,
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
        `Bulk updated ${updatedCount} customers (${skippedCount} skipped) by ${actor}`,
      );
      return { updatedCount, skippedCount };
    });
  }
}
