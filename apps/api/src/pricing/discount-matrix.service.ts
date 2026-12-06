import { discountMatrix } from '@herobm/db-schema';
import type { DiscountRule } from '@herobm/shared';
import { toDecimal } from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { AuditMode, calculateAuditTrail } from '../common/audit';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { CreateDiscountMatrixDto, UpdateDiscountMatrixDto } from './dto';

@Injectable()
export class DiscountMatrixService {
  private readonly logger = new Logger(DiscountMatrixService.name);

  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  /**
   * List all discount rules for a given customer group.
   */
  async findByAccountGroup(customerGroupId: string) {
    return this.db
      .select()
      .from(discountMatrix)
      .where(eq(discountMatrix.customerGroupId, customerGroupId));
  }

  /**
   * List all discount rules for a given customer.
   */
  async findByAccount(customerId: string) {
    return this.db
      .select()
      .from(discountMatrix)
      .where(eq(discountMatrix.customerId, customerId));
  }

  /**
   * List global (all-customer) rules for a specific product group.
   */
  async findByProductGroup(productGroupId: string) {
    return this.db
      .select()
      .from(discountMatrix)
      .where(
        and(
          isNull(discountMatrix.customerId),
          isNull(discountMatrix.customerGroupId),
          eq(discountMatrix.productGroupId, productGroupId),
        ),
      );
  }

  async findAllAccountGroupRules() {
    return this.db
      .select()
      .from(discountMatrix)
      .where(
        and(
          isNull(discountMatrix.customerId),
          isNotNull(discountMatrix.customerGroupId),
        ),
      );
  }

  async findAllAccountRules() {
    return this.db
      .select()
      .from(discountMatrix)
      .where(
        and(
          isNotNull(discountMatrix.customerId),
          isNull(discountMatrix.customerGroupId),
        ),
      );
  }

  async findAllGlobalRules() {
    return this.db
      .select()
      .from(discountMatrix)
      .where(
        and(
          isNull(discountMatrix.customerId),
          isNull(discountMatrix.customerGroupId),
        ),
      );
  }

  async findAll() {
    return this.db.select().from(discountMatrix);
  }

  /**
   * Get all discount rules relevant to a specific customer, including:
   * - the customer's own rules
   * - the customer group's rules (if any)
   * - all global / product-group-wide rules (customerId IS NULL AND customerGroupId IS NULL)
   * Returns DiscountRule[] tagged with ownerType for the shared pricing functions.
   */
  async resolveRulesForAccount(
    customerId: string | null,
    customerGroupId: string | null,
    tx?: DrizzleDB,
  ): Promise<DiscountRule[]> {
    const db = tx || this.db;
    const conditions = [
      and(
        isNull(discountMatrix.customerId),
        isNull(discountMatrix.customerGroupId),
      ),
    ];
    if (customerId) {
      conditions.push(eq(discountMatrix.customerId, customerId));
    }
    if (customerGroupId) {
      conditions.push(eq(discountMatrix.customerGroupId, customerGroupId));
    }

    const rows = await db
      .select()
      .from(discountMatrix)
      .where(or(...conditions));

    return rows.map((r) => ({
      ownerType: r.customerId
        ? 'customer'
        : r.customerGroupId
          ? 'customer_group'
          : 'global',
      productGroupId: r.productGroupId,
      discountPercentage: r.discountPercentage,
      maxDiscountPercentage: r.maxDiscountPercentage,
    }));
  }

  private validateDiscountPair(
    discountPercentage: string | null | undefined,
    maxDiscountPercentage: string | null | undefined,
  ) {
    const hasDefault =
      discountPercentage !== undefined &&
      discountPercentage !== null &&
      discountPercentage !== '';
    const hasMax =
      maxDiscountPercentage !== undefined &&
      maxDiscountPercentage !== null &&
      maxDiscountPercentage !== '';

    if (!hasDefault && !hasMax) {
      throw new BadRequestException(
        'At least one of discountPercentage or maxDiscountPercentage must be provided.',
      );
    }

    if (hasDefault) {
      const d = toDecimal(discountPercentage);
      if (d.lessThan(0) || d.greaterThan(100)) {
        throw new BadRequestException(
          'Discount percentage must be between 0 and 100.',
        );
      }
    }

    if (hasMax) {
      const m = toDecimal(maxDiscountPercentage);
      if (m.lessThan(0) || m.greaterThan(100)) {
        throw new BadRequestException(
          'Maximum discount percentage must be between 0 and 100.',
        );
      }
    }

    if (hasDefault && hasMax) {
      const d = toDecimal(discountPercentage);
      const m = toDecimal(maxDiscountPercentage);
      if (d.greaterThan(m)) {
        throw new BadRequestException(
          `Default discount (${d.toString()}%) cannot exceed maximum discount (${m.toString()}%).`,
        );
      }
    }
  }

  private resolveAuditTarget(row: {
    discountMatrixId: string;
    customerId: string | null;
    customerGroupId: string | null;
    productGroupId: string | null;
  }) {
    if (row.customerId) {
      return {
        entityType: EntityType.CUSTOMER,
        entityId: row.customerId,
        entityDisplayName: 'Customer',
      };
    }
    if (row.customerGroupId) {
      return {
        entityType: EntityType.CUSTOMER_GROUP,
        entityId: row.customerGroupId,
        entityDisplayName: 'Customer Group',
      };
    }
    if (row.productGroupId) {
      return {
        entityType: EntityType.PRODUCT_GROUP,
        entityId: row.productGroupId,
        entityDisplayName: 'Product Group',
      };
    }
    return {
      entityType: EntityType.SALES_SETTINGS,
      entityId: row.discountMatrixId,
      entityDisplayName: 'Global Discount Policy',
    };
  }

  /**
   * Create a new discount rule (default, max, or both).
   */
  async create(dto: CreateDiscountMatrixDto, actor = 'system') {
    if (dto.customerGroupId && dto.customerId) {
      throw new BadRequestException(
        'Cannot specify both customerGroupId and customerId on the same rule.',
      );
    }

    const discountPercentage =
      dto.discountPercentage === undefined || dto.discountPercentage === ''
        ? null
        : dto.discountPercentage;
    const maxDiscountPercentage =
      dto.maxDiscountPercentage === undefined ||
      dto.maxDiscountPercentage === ''
        ? null
        : dto.maxDiscountPercentage;

    this.validateDiscountPair(discountPercentage, maxDiscountPercentage);

    const rows = await this.db
      .insert(discountMatrix)
      .values({
        customerGroupId: dto.customerGroupId || null,
        customerId: dto.customerId || null,
        productGroupId: dto.productGroupId || null,
        discountPercentage,
        maxDiscountPercentage,
      })
      .returning();

    const target = this.resolveAuditTarget(rows[0]);

    // @sync-ignore
    await emitEvent(this.db, {
      ...target,
      eventType: EventType.UPDATED,
      payload: {
        action: 'discount_rule_created',
        ruleId: rows[0].discountMatrixId,
        discountPercentage,
        maxDiscountPercentage,
      },
      actor,
    });

    this.logger.log(
      `Discount rule created: ${rows[0].discountMatrixId} → default=${discountPercentage ?? 'none'}%, max=${maxDiscountPercentage ?? 'none'}%`,
    );
    return rows[0];
  }

  /**
   * Update a discount rule's default and/or maximum percentage.
   */
  async update(id: string, dto: UpdateDiscountMatrixDto, actor = 'system') {
    const existing = await this.findOne(id);

    const nextDiscount =
      dto.discountPercentage !== undefined
        ? dto.discountPercentage === ''
          ? null
          : dto.discountPercentage
        : existing.discountPercentage;
    const nextMax =
      dto.maxDiscountPercentage !== undefined
        ? dto.maxDiscountPercentage === ''
          ? null
          : dto.maxDiscountPercentage
        : existing.maxDiscountPercentage;

    this.validateDiscountPair(nextDiscount, nextMax);

    const normalizedDto: UpdateDiscountMatrixDto = {
      ...(dto.discountPercentage !== undefined
        ? { discountPercentage: nextDiscount }
        : {}),
      ...(dto.maxDiscountPercentage !== undefined
        ? { maxDiscountPercentage: nextMax }
        : {}),
    };

    const audit = calculateAuditTrail(normalizedDto, existing, AuditMode.DIFF);

    if (audit.hasChanges) {
      const rows = await this.db
        .update(discountMatrix)
        .set({
          ...audit.changes,
          modifiedOn: new Date(),
        })
        .where(eq(discountMatrix.discountMatrixId, id))
        .returning();

      const target = this.resolveAuditTarget(existing);

      // @sync-ignore
      await emitEvent(this.db, {
        ...target,
        eventType: EventType.UPDATED,
        payload: {
          action: 'discount_rule_updated',
          ruleId: id,
          changes: audit.changes,
          previous: audit.previousValues,
        },
        actor,
      });

      return rows[0];
    }
    return existing;
  }

  /**
   * Delete a discount rule.
   */
  async delete(id: string, actor = 'system') {
    const existing = await this.findOne(id);
    await this.db
      .delete(discountMatrix)
      .where(eq(discountMatrix.discountMatrixId, id));

    const target = this.resolveAuditTarget(existing);

    // @sync-ignore
    await emitEvent(this.db, {
      ...target,
      eventType: EventType.UPDATED,
      payload: { action: 'discount_rule_deleted', ruleId: id },
      actor,
    });

    return { deleted: true };
  }

  /**
   * Get a single rule by ID.
   */
  async findOne(id: string) {
    const rows = await this.db
      .select()
      .from(discountMatrix)
      .where(eq(discountMatrix.discountMatrixId, id))
      .limit(1);

    if (rows.length === 0) {
      throw new NotFoundException(`Discount rule '${id}' not found`);
    }
    return rows[0];
  }
}
