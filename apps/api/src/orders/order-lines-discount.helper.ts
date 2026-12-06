import { salesOrderLineItems } from '@herobm/db-schema';
import { LineType } from '@herobm/shared';
import { BadRequestException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { JwtUser } from '../auth/auth-user.decorator';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import type {
  DiscountControlService,
  DiscountOverrideResult,
} from '../pricing/discount-control.service';
import type { CreateOrderLineDto } from './dto';
import type { OrdersCoreService } from './orders-core.service';

export async function validateNewOrderLineContext(
  db: DrizzleDB,
  coreService: OrdersCoreService,
  discountControlService: DiscountControlService | undefined,
  orderId: string,
  customerId: string | null,
  dto: CreateOrderLineDto,
  user?: JwtUser,
) {
  const isComment = dto.lineType === LineType.COMMENT;
  const CUSTOM_LINE_ID = '00000000-0000-4000-8000-000000000000';
  let taxCategoryId: string | null = null;
  let taxRate = 0;
  let isExternalTax = false;
  const lineDiscount = dto.discountPercentage ?? '0';

  if (!isComment) {
    if (dto.productId) {
      await coreService.validateProduct(dto.productId);
      if (dto.productId !== CUSTOM_LINE_ID) {
        const existingLine = await db
          .select({ id: salesOrderLineItems.salesOrderLineId })
          .from(salesOrderLineItems)
          .where(
            sql`${salesOrderLineItems.salesOrderId} = ${orderId} AND ${salesOrderLineItems.productId} = ${dto.productId}`,
          )
          .limit(1);
        if (existingLine.length > 0) {
          throw new BadRequestException(
            `Product '${dto.productId}' is already present in this order.`,
          );
        }
      }
    }
    const lineTax = await coreService.resolveTaxForLine(
      customerId ?? '',
      dto.productId,
      dto.taxCategoryId,
    );
    taxCategoryId = lineTax.taxCategoryId;
    isExternalTax = lineTax.taxProvider !== 'internal';
    taxRate = isExternalTax ? 0 : lineTax.rate;

    const parsedDiscount = parseFloat(lineDiscount);
    if (isNaN(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > 100) {
      throw new BadRequestException(
        'Discount percentage must be between 0 and 100',
      );
    }
  }

  const discountCheck = await checkOrderLineDiscountLimit(
    discountControlService,
    {
      isComment,
      customerId,
      productId: dto.productId ?? null,
      requestedDiscount: lineDiscount,
      overrideReason: dto.discountOverrideReason,
      user,
    },
  );

  return {
    isComment,
    taxCategoryId,
    taxRate,
    isExternalTax,
    lineDiscount,
    discountCheck,
  };
}

export async function checkOrderLineDiscountLimit(
  discountControlService: DiscountControlService | undefined,
  params: {
    isComment: boolean;
    customerId: string | null;
    productId: string | null;
    requestedDiscount: string;
    existingDiscount?: string | null;
    overrideReason?: string;
    user?: JwtUser;
  },
): Promise<DiscountOverrideResult> {
  if (params.isComment || !discountControlService) {
    return { overridden: false, violations: [] };
  }
  return discountControlService.assertDiscountsWithinLimits({
    customerId: params.customerId,
    user: params.user,
    overrideReason: params.overrideReason,
    lines: [
      {
        productId: params.productId,
        requestedDiscount: params.requestedDiscount,
        ...(params.existingDiscount !== undefined
          ? { existingDiscount: params.existingDiscount }
          : {}),
      },
    ],
  });
}

export function buildOrderDiscountOverrideSet(
  discountCheck: DiscountOverrideResult,
  actor: string,
) {
  return {
    modifiedOn: new Date(),
    ...(discountCheck.overridden
      ? {
          discountLimitOverrideAt: new Date(),
          discountLimitOverrideBy: discountCheck.overrideBy ?? actor,
          discountLimitOverrideReason: discountCheck.overrideReason,
        }
      : {}),
  };
}

export function buildOrderDiscountOverridePayload(
  discountCheck: DiscountOverrideResult,
) {
  return discountCheck.overridden
    ? {
        discountLimitOverrideReason: discountCheck.overrideReason,
        discountLimitOverrideViolations: discountCheck.violations,
      }
    : {};
}
