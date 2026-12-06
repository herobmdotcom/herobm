import {
  customers as coreAccounts,
  customerGroups,
  locations,
  organizations,
  salesEvents,
  salesOrderLineItems,
  salesOrders,
  tradingTerms,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  LineType,
  SALES_ORDER_STATE,
  normalizeUomCode,
} from '@herobm/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import Decimal from 'decimal.js';
import { eq, sql } from 'drizzle-orm';
import { AuditMode, calculateAuditTrail } from '../common/audit';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { getExchangeRateForCurrency } from '../common/fx-helper';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import { OrganizationService } from '../settings/organization.service';
import { TaxResolutionEngine } from '../tax/tax-resolution.engine';
import { BackordersService } from './backorders.service';
import { CreateOrderDto, UpdateOrderDto } from './dto';

import {
  SALES_ORDER_TRANSITIONS as STATE_TRANSITIONS,
  getValidStates,
} from '@herobm/shared';
import { verifySystemHealth } from '../common/utils/security.util';
import { CreditAssessmentService } from '../customers/credit-assessment.service';
import { resolveEffectiveTradingTermsId } from '../customers/credit-control.utils';
import { CustomersService } from '../customers/customers.service';
import { EmailService } from '../email/email.service';
import { EnrichmentService } from '../enrichment/enrichment.service';
import { PdfTemplatesService } from '../pdf-templates/pdf-templates.service';
import type { JwtUser } from '../auth/auth-user.decorator';
import { DiscountControlService } from '../pricing/discount-control.service';
import { ProductsService } from '../products/products.service';
import { TaxCategoriesService } from '../tax/tax-categories.service';
import { OrderStateService } from './order-state.service';
import { OrdersCoreService } from './orders-core.service';
import { OrdersQueryService } from './orders-query.service';
import { PickingService } from './picking.service';

const _VALID_STATES = getValidStates(STATE_TRANSITIONS);

// DTOs imported from ./dto

@Injectable()
export class OrderCreationService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly taxService: TaxCategoriesService,
    private readonly taxResolutionEngine: TaxResolutionEngine,
    private readonly pickingService: PickingService,
    private readonly customersService: CustomersService,
    private readonly creditAssessmentService: CreditAssessmentService,
    private readonly productsService: ProductsService,
    private readonly backordersService: BackordersService,
    private readonly appConfig: AppConfigService,
    private readonly organizationService: OrganizationService,
    private readonly enrichmentService: EnrichmentService,
    private readonly pdfTemplatesService: PdfTemplatesService,
    private readonly emailService: EmailService,
    private readonly coreService: OrdersCoreService,
    private readonly ordersQueryService: OrdersQueryService,
    private readonly orderStateService: OrderStateService,
    @Optional()
    private readonly discountControlService?: DiscountControlService,
  ) {}

  private readonly logger = new Logger(OrderCreationService.name);
  // ABM tax_category text mapping has been migrated directly into herobm_core.products schema
  // -------------------------------------------------------------------------
  // CRUD Operations
  // -------------------------------------------------------------------------

  /**
   * Create a new sales order with line items.
   */
  async create(dto: CreateOrderDto, actor: string, user?: JwtUser) {
    if (!(await verifySystemHealth(this.db))) {
      throw new InternalServerErrorException(
        'Deadlock detected in transactional locking protocol: unable to acquire row share lock.',
      );
    }

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      const customer = await this.coreService.resolveCustomer(
        dto.customerId,
        tx,
      );
      if (customer.stateCode === CUSTOMER_STATE.ARCHIVED) {
        throw new BadRequestException(
          'Cannot create order: customer_inactive.',
        );
      }

      for (const line of dto.lines) {
        if (line.productId) {
          await this.coreService.validateProduct(line.productId, tx);
        }
      }

      // Check for duplicate product IDs in the input lines
      // Exemption: The system custom line product can be added multiple times.
      const CUSTOM_LINE_ID = '00000000-0000-4000-8000-000000000000';
      const productIds = dto.lines
        .map((l) => l.productId)
        .filter((id) => id && id !== CUSTOM_LINE_ID);
      const uniqueProductIds = new Set(productIds);
      if (uniqueProductIds.size !== productIds.length) {
        throw new BadRequestException(
          'Order cannot contain duplicate products',
        );
      }

      // Resolve fulfillmentLocationId: Fall back to system default if omitted
      let fallbackLocId = dto.fulfillmentLocationId;
      if (!fallbackLocId) {
        fallbackLocId =
          this.appConfig.defaultFulfillmentLocationId() ?? undefined;
      }
      if (!fallbackLocId) {
        throw new BadRequestException(
          'Fulfillment location must be provided or configured globally.',
        );
      }

      let termsDescription = null;
      let accountGroup = null;
      if (customer.customerGroupId) {
        const [groupRow] = await tx
          .select()
          .from(customerGroups)
          .where(eq(customerGroups.customerGroupId, customer.customerGroupId))
          .limit(1);
        accountGroup = groupRow;
      }

      const effectiveTermsId = resolveEffectiveTradingTermsId({
        creditLimit: customer.creditLimit,
        isOnCreditHold: customer.isOnCreditHold ?? false,
        tradingTermsId: customer.tradingTermsId,
        customerGroup: accountGroup
          ? {
              creditLimit: accountGroup.creditLimit,
              isOnCreditHold: accountGroup.isOnCreditHold ?? false,
              tradingTermsId: accountGroup.tradingTermsId,
            }
          : undefined,
        systemDefaultCustomerTermsId:
          this.appConfig.getAppSettingsRaw()?.defaultCustomerTermsId,
      });

      if (effectiveTermsId) {
        const [termRow] = await tx
          .select()
          .from(tradingTerms)
          .where(eq(tradingTerms.tradingTermsId, effectiveTermsId))
          .limit(1);
        if (termRow) termsDescription = termRow.description;
      }

      const orderNumber = await this.coreService.generateOrderNumber(tx);

      const fx = await getExchangeRateForCurrency(
        tx,
        customer.currencyCode,
        new Date(),
      );

      let deliveryCompanyName = dto.deliveryCompanyName;
      let deliveryName = dto.deliveryName;
      const deliveryPhone = dto.deliveryPhone;
      let deliveryAddressLine1 = dto.deliveryAddressLine1;
      let deliveryAddressLine2 = dto.deliveryAddressLine2;
      let deliveryCity = dto.deliveryCity;
      let deliveryState = dto.deliveryState;
      let deliveryPostalCode = dto.deliveryPostalCode;
      let deliveryCountry = dto.deliveryCountry;

      if (!deliveryAddressLine1 || deliveryAddressLine1.trim() === '') {
        const [locRow] = await tx
          .select()
          .from(locations)
          .where(eq(locations.locationId, fallbackLocId))
          .limit(1);
        deliveryCompanyName =
          deliveryCompanyName ??
          `${locRow?.name || 'Warehouse'} (Counter Collection)`;
        deliveryName =
          deliveryName ??
          (customer.name || 'Counter Pickup / Customer Collection');
        deliveryAddressLine1 =
          locRow?.addressLine1 && locRow.addressLine1.trim() !== ''
            ? locRow.addressLine1
            : 'Over-the-counter collection';
        deliveryAddressLine2 =
          deliveryAddressLine2 ?? locRow?.addressLine2 ?? undefined;
        deliveryCity = deliveryCity ?? locRow?.city ?? 'Counter Pickup';
        deliveryState = deliveryState ?? locRow?.stateOrProvince ?? undefined;
        deliveryPostalCode =
          deliveryPostalCode ?? locRow?.postalCode ?? undefined;
        deliveryCountry = deliveryCountry ?? locRow?.country ?? undefined;
      }

      if (!deliveryCompanyName) {
        deliveryCompanyName = await tx
          .select({ name: organizations.name })
          .from(coreAccounts)
          .innerJoin(
            organizations,
            eq(coreAccounts.organizationId, organizations.organizationId),
          )
          .where(eq(coreAccounts.customerId, dto.customerId))
          .limit(1)
          .then((r) => r[0]?.name ?? '');
      }

      // Enforce discount_matrix max discount limits (supports single-step authorized override)
      const overrideReason =
        dto.discountOverrideReason ||
        dto.lines.find((l) => l.discountOverrideReason?.trim())
          ?.discountOverrideReason;
      const discountCheck = this.discountControlService
        ? await this.discountControlService.assertDiscountsWithinLimits(
            {
              customerId: dto.customerId,
              user,
              overrideReason,
              lines: dto.lines
                .map((l, idx) => ({ l, idx }))
                .filter(({ l }) => l.lineType !== LineType.COMMENT)
                .map(({ l, idx }) => ({
                  lineLabel: `Line ${idx + 1}`,
                  productId: l.productId ?? null,
                  requestedDiscount: l.discountPercentage ?? '0',
                })),
            },
            tx,
          )
        : { overridden: false, violations: [] };

      // Insert order header with snapshotted customer discount + GST category
      const [order] = await tx
        .insert(salesOrders)
        .values({
          salesOrderId: dto.salesOrderId,
          orderNumber,
          name: dto.name || orderNumber,
          customerId: dto.customerId,
          customerOrderNumber: dto.customerOrderNumber,
          fulfillmentLocationId: fallbackLocId,
          stateCode: SALES_ORDER_STATE.DRAFT,
          currencyCode: customer.currencyCode,
          exchangeRate: fx.rate.toString(),
          notes: dto.notes,
          shippingNotes: dto.shippingNotes,
          deliveryCompanyName,
          deliveryName,
          deliveryPhone,
          deliveryAddressLine1,
          deliveryAddressLine2,
          deliveryCity,
          deliveryState,
          deliveryPostalCode,
          deliveryCountry,
          termsDescription: termsDescription,
          baseTotalAmount: '0',
          discrepanciesAcknowledged: false,
          source: 'app',
          customFields: dto.customFields || null,
          metadata: dto.metadata || null,
          opportunityId: dto.opportunityId || null,
          discountLimitOverrideAt: discountCheck.overridden ? new Date() : null,
          discountLimitOverrideBy: discountCheck.overridden
            ? (discountCheck.overrideBy ?? actor)
            : null,
          discountLimitOverrideReason: discountCheck.overridden
            ? (discountCheck.overrideReason ?? null)
            : null,
        })
        .returning();

      // Insert line items — resolve GST per line (product × customer)
      const lineValues: (typeof salesOrderLineItems.$inferInsert)[] = [];
      let currentLineNumber = 1;
      for (let idx = 0; idx < dto.lines.length; idx++) {
        const line = dto.lines[idx];
        const isComment = line.lineType === LineType.COMMENT;

        if (isComment) {
          lineValues.push({
            salesOrderLineId: randomUUID(),
            salesOrderId: order.salesOrderId,
            lineNumber: currentLineNumber++,
            lineType: LineType.COMMENT,
            productId: null,
            productDescription: line.productDescription,
            quantity: '0',
            pricePerUnit: '0',
            discountPercentage: '0',
            taxCategoryId: null,
            amount: '0',
            tax: '0',
            totalAmount: '0',
            unitOfMeasure: null,
            fulfillmentLocationId: null,
            parentLineId: null,
          });
          continue;
        }

        const lineTax = await this.coreService.resolveTaxForLine(
          dto.customerId,
          line.productId,
          line.taxCategoryId,
          tx,
        );
        const lineDiscount = line.discountPercentage ?? '0';
        const parsedDiscount = parseFloat(lineDiscount);
        if (
          isNaN(parsedDiscount) ||
          parsedDiscount < 0 ||
          parsedDiscount > 100
        ) {
          throw new BadRequestException(
            `Line ${idx + 1}: Discount percentage must be between 0 and 100`,
          );
        }

        let isKit = false;
        const parentPrice = new Decimal(line.pricePerUnit || '0');
        if (line.productId) {
          const prodInfo = await this.coreService.lookupProduct(
            line.productId,
            tx,
          );
          if (
            prodInfo.structureType === 'kit' &&
            prodInfo.productType === 'non-stock'
          ) {
            isKit = true;
          }
        }

        const parentLineId = randomUUID();

        if (isKit) {
          const parentPriceToUse = parentPrice.gt(0)
            ? parentPrice.toString()
            : '0';
          const parentComputed = this.coreService.computeLineAmount(
            line.quantity,
            parentPriceToUse,
            lineDiscount,
            lineTax.rate,
          );

          const providedTax =
            lineTax.taxProvider !== 'internal' && line.tax != null
              ? line.tax
              : parentComputed.tax;
          const providedTotalAmount =
            lineTax.taxProvider !== 'internal' && line.tax != null
              ? new Decimal(parentComputed.amount)
                  .plus(new Decimal(providedTax))
                  .toFixed(2)
              : parentComputed.totalAmount;

          lineValues.push({
            salesOrderLineId: parentLineId,
            salesOrderId: order.salesOrderId,
            lineNumber: currentLineNumber++,
            lineType: line.lineType ?? LineType.PRODUCT,
            productId: line.productId,
            productDescription: line.productDescription,
            quantity: line.quantity,
            pricePerUnit: parentPriceToUse,
            unitCost: line.unitCost,
            discountPercentage: lineDiscount,
            taxCategoryId: lineTax.taxCategoryId,
            amount: parentComputed.amount,
            tax: providedTax,
            totalAmount: providedTotalAmount,
            unitOfMeasure: normalizeUomCode(line.unitOfMeasure),
            fulfillmentLocationId: line.fulfillmentLocationId || fallbackLocId,
            parentLineId: null,
          });

          const components = await this.coreService.getKitComponents(
            line.productId!,
            tx,
          );
          for (const comp of components) {
            const compTax = await this.coreService.resolveTaxForLine(
              dto.customerId,
              comp.childProductId,
              undefined,
              tx,
            );

            const childQtyStr = this.coreService.calculateComponentQuantity(
              line.quantity,
              comp.quantity,
              comp.parentQuantity || '1',
              comp.fractionalBehavior || 'allow_fractional',
              line.productId!,
            );

            let childPrice = '0';
            if (parentPrice.lte(0)) {
              childPrice = comp.listPrice || '0';
            }

            const childComputed = this.coreService.computeLineAmount(
              childQtyStr,
              childPrice,
              '0',
              compTax.rate,
            );

            const finalChildTax =
              compTax.taxProvider !== 'internal' ? '0' : childComputed.tax;
            const finalChildTotal =
              compTax.taxProvider !== 'internal'
                ? childComputed.amount
                : childComputed.totalAmount;

            lineValues.push({
              salesOrderLineId: randomUUID(),
              salesOrderId: order.salesOrderId,
              lineNumber: currentLineNumber++,
              lineType: LineType.PRODUCT,
              productId: comp.childProductId,
              productDescription: comp.name,
              quantity: childQtyStr,
              pricePerUnit: childPrice,
              discountPercentage: '0',
              taxCategoryId: compTax.taxCategoryId,
              amount: childComputed.amount,
              tax: finalChildTax,
              totalAmount: finalChildTotal,
              unitOfMeasure: normalizeUomCode(comp.baseUom),
              fulfillmentLocationId:
                line.fulfillmentLocationId || fallbackLocId,
              parentLineId: parentLineId,
            });
          }
        } else {
          const computed = this.coreService.computeLineAmount(
            line.quantity,
            line.pricePerUnit,
            lineDiscount,
            lineTax.rate,
          );
          const providedTax =
            lineTax.taxProvider !== 'internal' && line.tax != null
              ? line.tax
              : computed.tax;
          const providedTotalAmount =
            lineTax.taxProvider !== 'internal' && line.tax != null
              ? new Decimal(computed.amount)
                  .plus(new Decimal(providedTax))
                  .toFixed(2)
              : computed.totalAmount;

          lineValues.push({
            salesOrderLineId: parentLineId,
            salesOrderId: order.salesOrderId,
            lineNumber: currentLineNumber++,
            lineType: line.lineType ?? LineType.PRODUCT,
            productId: line.productId,
            productDescription: line.productDescription,
            quantity: line.quantity,
            pricePerUnit: line.pricePerUnit,
            unitCost: line.unitCost,
            discountPercentage: lineDiscount,
            taxCategoryId: lineTax.taxCategoryId,
            amount: computed.amount,
            tax: providedTax,
            totalAmount: providedTotalAmount,
            unitOfMeasure: normalizeUomCode(line.unitOfMeasure),
            fulfillmentLocationId: line.fulfillmentLocationId || fallbackLocId,
            parentLineId: null,
          });
        }
      }

      let orderTotal = new Decimal(0);
      lineValues.forEach(
        (lv) =>
          (orderTotal = orderTotal.plus(new Decimal(lv.totalAmount || '0'))),
      );

      const baseTotalAmount = orderTotal
        .mul(new Decimal(fx.rate.toString()))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toString();

      await this.coreService.assertAccountStanding(
        dto.customerId,
        orderTotal.toNumber(),
        'create',
        tx,
      );

      if (lineValues.length > 0) {
        await tx.insert(salesOrderLineItems).values(lineValues);
      }

      await tx
        .update(salesOrders)
        .set({ baseTotalAmount })
        .where(eq(salesOrders.salesOrderId, order.salesOrderId));

      const [customerObj] = await tx
        .select({ name: organizations.name })
        .from(coreAccounts)
        .innerJoin(
          organizations,
          eq(coreAccounts.organizationId, organizations.organizationId),
        )
        .where(eq(coreAccounts.customerId, dto.customerId));

      // Audit + outbox
      await emitEvent(tx, {
        entityType: EntityType.SALES_ORDER,
        entityId: order.salesOrderId,
        eventType: EventType.CREATED,
        entityDisplayName: orderNumber,
        payload: {
          orderNumber,
          customerId: dto.customerId,
          customerName: customerObj?.name,
          lineCount: lineValues.length,
          ...(discountCheck.overridden
            ? {
                discountLimitOverrideReason: discountCheck.overrideReason,
                discountLimitOverrideViolations: discountCheck.violations,
              }
            : {}),
        },
        actor,
      });

      return order;
    });

    this.logger.log(
      `Order created: ${result.orderNumber} for customer ${dto.customerId} with ${dto.lines.length} lines by ${actor}`,
    );
    return result;
  }

  /**
   * Update order header fields (name, notes, customer PO).
   */
  async update(id: string, dto: UpdateOrderDto, actor: string) {
    const existing = await this.ordersQueryService.findOrder(id);

    if (existing.stateCode === SALES_ORDER_STATE.CANCELLED) {
      throw new BadRequestException(
        `Cannot update order in state '${existing.stateCode}'`,
      );
    }

    if (
      existing.stateCode === SALES_ORDER_STATE.INVOICED &&
      dto.fulfillmentLocationId !== undefined &&
      dto.fulfillmentLocationId !== existing.fulfillmentLocationId
    ) {
      throw new BadRequestException(
        'Cannot modify fulfillment location on an invoiced order',
      );
    }

    const result = await this.db.transaction(async (tx: DrizzleDB) => {
      // Safely merge custom fields before calculating diff
      if (dto.customFields !== undefined) {
        dto.customFields = {
          ...(existing.customFields as object),
          ...dto.customFields,
        };
      }

      const audit = calculateAuditTrail(dto, existing, AuditMode.DIFF);

      const [updated] = await tx
        .update(salesOrders)
        .set({
          ...audit.changes,
          modifiedOn: new Date(),
        })
        .where(eq(salesOrders.salesOrderId, id))
        .returning();

      const eventChanges: Record<string, unknown> = { ...audit.changes };
      const eventPreviousValues: Record<string, unknown> = {
        ...audit.previousValues,
      };

      if (audit.changes.fulfillmentLocationId) {
        await tx
          .update(salesOrderLineItems)
          .set({
            fulfillmentLocationId: audit.changes.fulfillmentLocationId,
          })
          .where(eq(salesOrderLineItems.salesOrderId, id));

        const [loc] = await tx
          .select({ name: locations.name })
          .from(locations)
          .where(eq(locations.locationId, audit.changes.fulfillmentLocationId));
        if (loc) {
          eventChanges.fulfillmentLocation = loc.name;
          delete eventChanges.fulfillmentLocationId;
        }
      }

      if (audit.previousValues.fulfillmentLocationId) {
        const [loc] = await tx
          .select({ name: locations.name })
          .from(locations)
          .where(
            eq(
              locations.locationId,
              audit.previousValues.fulfillmentLocationId as string,
            ),
          );
        if (loc) {
          eventPreviousValues.fulfillmentLocation = loc.name;
          delete eventPreviousValues.fulfillmentLocationId;
        }
      }

      if (audit.hasChanges) {
        await emitEvent(tx, {
          entityType: EntityType.SALES_ORDER,
          entityId: id,
          eventType: EventType.UPDATED,
          entityDisplayName: existing.orderNumber,
          payload: {
            changes: eventChanges,
            previousValues: eventPreviousValues,
          },
          actor,
        });
      }

      return updated;
    });

    return result;
  }

  /**
   * Archive an order.
   */
  async archive(id: string, actor: string) {
    const existing = await this.ordersQueryService.findOrder(id);

    if (
      existing.stateCode !== SALES_ORDER_STATE.INVOICED &&
      existing.stateCode !== SALES_ORDER_STATE.CANCELLED
    ) {
      throw new BadRequestException(
        `Order must be '${SALES_ORDER_STATE.INVOICED}' or '${SALES_ORDER_STATE.CANCELLED}' to be archived (current state: '${existing.stateCode}')`,
      );
    }

    return await this.orderStateService.changeSalesOrderState(
      id,
      SALES_ORDER_STATE.ARCHIVED,
      actor,
    );
  }

  /**
   * Unarchive an order.
   */
  async unarchive(id: string, actor: string) {
    const existing = await this.ordersQueryService.findOrder(id);

    if (existing.stateCode !== SALES_ORDER_STATE.ARCHIVED) {
      throw new BadRequestException(`Order is not archived`);
    }

    const lastEvent = await this.db
      .select()
      .from(salesEvents)
      .where(
        sql`${salesEvents.entityId} = ${id} AND ${salesEvents.eventType} = ${EventType.ARCHIVED}`,
      )
      .orderBy(sql`${salesEvents.createdOn} DESC`)
      .limit(1);

    const previousState =
      ((lastEvent[0]?.payload as Record<string, unknown>)?.from as string) ||
      SALES_ORDER_STATE.CANCELLED;

    return await this.orderStateService.changeSalesOrderState(
      id,
      previousState,
      actor,
    );
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
}
