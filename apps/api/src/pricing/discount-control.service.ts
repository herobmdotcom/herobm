import { customers, products } from '@herobm/db-schema';
import {
  type DiscountLimitScope,
  SystemResource,
  resolveEffectiveMaxDiscount,
  toDecimal,
} from '@herobm/shared';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { Enforcer } from 'casbin';
import Decimal from 'decimal.js';
import { eq, inArray } from 'drizzle-orm';
import type { JwtUser } from '../auth/auth-user.decorator';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { DiscountMatrixService } from './discount-matrix.service';

export interface DiscountCheckLine {
  lineLabel?: string;
  productId?: string | null;
  productGroupId?: string | null;
  requestedDiscount: string | number | null | undefined;
  existingDiscount?: string | number | null | undefined;
}

export interface DiscountCheckInput {
  customerId?: string | null;
  lines: DiscountCheckLine[];
  user?: JwtUser;
  overrideReason?: string | null;
}

export interface DiscountViolation {
  lineLabel?: string;
  productId?: string | null;
  requestedDiscount: string;
  effectiveMax: string;
  limitingScope: DiscountLimitScope;
}

export interface DiscountOverrideResult {
  overridden: boolean;
  overrideBy?: string;
  overrideReason?: string;
  violations: DiscountViolation[];
}

const SCOPE_LABELS: Record<DiscountLimitScope, string> = {
  customer_product_group: 'Customer × Product Group limit',
  customer_group_product_group: 'Customer Group × Product Group limit',
  customer: 'Customer limit',
  customer_group: 'Customer Group limit',
  product_group: 'Product Group limit',
  global: 'Global limit',
  system_bound: 'System limit',
};

@Injectable()
export class DiscountControlService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly discountMatrixService: DiscountMatrixService,
    @Optional() @Inject(CASBIN_ENFORCER) private readonly enforcer?: Enforcer,
  ) {}

  /**
   * Returns true if the user has permission to modify discount_matrix caps
   * (Casbin `settings:write`, including API key scope enforcement).
   */
  async canOverrideDiscountLimit(user?: JwtUser): Promise<boolean> {
    if (!user?.role || !this.enforcer) {
      return false;
    }

    const allowed = await this.enforcer.enforce(
      user.role,
      SystemResource.SETTINGS,
      'write',
    );
    if (!allowed) {
      return false;
    }

    if (Array.isArray(user.scopes)) {
      const settingsResource: string = SystemResource.SETTINGS;
      return user.scopes.some(
        (scope) =>
          (scope.resource === settingsResource || scope.resource === '*') &&
          (scope.action === 'write' || scope.action === '*'),
      );
    }

    return true;
  }

  /**
   * Validates that every requested discount line complies with the resolved
   * `discount_matrix` max discount caps.
   *
   * - If a line's discount is unchanged or reduced compared to `existingDiscount`,
   *   it is permitted without re-requiring override authority (so non-privileged
   *   users can edit quantities/notes on manager-overridden lines).
   * - If any line exceeds its effective max:
   *   - With a non-empty `overrideReason` AND Casbin `settings:write` permission,
   *     returns `{ overridden: true, ... }` for the caller to stamp audit fields.
   *   - With `overrideReason` but WITHOUT `settings:write`, throws 403 Forbidden.
   *   - Without `overrideReason`, throws 400 BadRequest (`DISCOUNT_LIMIT_EXCEEDED`).
   */
  async assertDiscountsWithinLimits(
    input: DiscountCheckInput,
    tx?: DrizzleDB,
  ): Promise<DiscountOverrideResult> {
    if (!input.lines || input.lines.length === 0) {
      return { overridden: false, violations: [] };
    }

    const db = tx || this.db;

    // 1. Check if any line actually requests a positive discount above existingDiscount
    const linesToCheck = input.lines.filter((line) => {
      if (
        line.requestedDiscount === null ||
        line.requestedDiscount === undefined ||
        line.requestedDiscount === ''
      ) {
        return false;
      }
      const reqDec = toDecimal(line.requestedDiscount);
      if (reqDec.lte(0)) {
        return false;
      }
      if (
        line.existingDiscount !== undefined &&
        line.existingDiscount !== null &&
        line.existingDiscount !== ''
      ) {
        const existingDec = toDecimal(line.existingDiscount);
        if (reqDec.lte(existingDec)) {
          return false;
        }
      }
      return true;
    });

    if (linesToCheck.length === 0) {
      return { overridden: false, violations: [] };
    }

    // 2. Batch-fetch customerGroupId and productGroupIds (zero N+1)
    let customerGroupId: string | null = null;
    if (input.customerId) {
      const [cust] = await db
        .select({ customerGroupId: customers.customerGroupId })
        .from(customers)
        .where(eq(customers.customerId, input.customerId))
        .limit(1);
      customerGroupId = cust?.customerGroupId ?? null;
    }

    const productIdsToLookup = [
      ...new Set(
        linesToCheck
          .filter((l) => l.productId && l.productGroupId === undefined)
          .map((l) => l.productId as string),
      ),
    ];

    const productGroupMap = new Map<string, string | null>();
    if (productIdsToLookup.length > 0) {
      const prodRows = await db
        .select({
          productId: products.productId,
          productGroupId: products.productGroupId,
        })
        .from(products)
        .where(inArray(products.productId, productIdsToLookup));
      for (const p of prodRows) {
        productGroupMap.set(p.productId, p.productGroupId ?? null);
      }
    }

    // 3. Load all applicable discount_matrix rules in one query
    const rules = await this.discountMatrixService.resolveRulesForAccount(
      input.customerId ?? null,
      customerGroupId,
      db,
    );

    // 4. Evaluate each line against resolved max discount
    const violations: DiscountViolation[] = [];
    for (const line of linesToCheck) {
      const productGroupId =
        line.productGroupId !== undefined
          ? line.productGroupId
          : line.productId
            ? (productGroupMap.get(line.productId) ?? null)
            : null;

      const reqDec = toDecimal(line.requestedDiscount);
      const maxRes = resolveEffectiveMaxDiscount(rules, productGroupId);
      const maxDec = new Decimal(maxRes.effectiveMax);

      if (reqDec.gt(maxDec)) {
        violations.push({
          lineLabel: line.lineLabel,
          productId: line.productId ?? null,
          requestedDiscount: reqDec.toString(),
          effectiveMax: maxRes.effectiveMax,
          limitingScope: maxRes.limitingScope,
        });
      }
    }

    if (violations.length === 0) {
      return { overridden: false, violations: [] };
    }

    const trimmedReason = input.overrideReason?.trim();
    if (trimmedReason) {
      const canOverride = await this.canOverrideDiscountLimit(input.user);
      if (!canOverride) {
        throw new ForbiddenException({
          errorCode: 'DISCOUNT_LIMIT_OVERRIDE_FORBIDDEN',
          message:
            'You do not have permission to override discount limits. Requires settings:write permission.',
        });
      }
      return {
        overridden: true,
        overrideBy: input.user?.username || 'system',
        overrideReason: trimmedReason,
        violations,
      };
    }

    const first = violations[0];
    const prefix = first.lineLabel ? `${first.lineLabel}: ` : '';
    const scopeLabel = SCOPE_LABELS[first.limitingScope] ?? first.limitingScope;
    throw new BadRequestException({
      errorCode: 'DISCOUNT_LIMIT_EXCEEDED',
      message: `${prefix}Discount of ${first.requestedDiscount}% exceeds maximum allowed discount of ${first.effectiveMax}% (${scopeLabel}).`,
    });
  }
}
