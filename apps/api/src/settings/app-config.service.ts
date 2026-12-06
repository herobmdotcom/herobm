import { appSettings, glSettings } from '@herobm/db-schema';
import {
  type ExpenseRoutingStrategy,
  type RevenueRoutingStrategy,
  DEFAULT_CRM_ACTIVITY_TYPES,
} from '@herobm/shared';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

/**
 * Boot-time settings cache.
 *
 * Loads gl_settings and app_settings once at API startup into memory.
 * All services read from this cache — zero additional DB queries per request.
 *
 * Call `reload()` after setup completes or when admin changes settings.
 */
@Injectable()
export class AppConfigService implements OnModuleInit {
  private readonly logger = new Logger(AppConfigService.name);

  // GL settings cache
  private glCache: typeof glSettings.$inferSelect | null = null;
  // App settings cache
  private appCache: typeof appSettings.$inferSelect | null = null;

  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  async onModuleInit(): Promise<void> {
    await this.reload();
  }

  /**
   * Reload settings from the database into memory.
   * Called at startup and after setup/settings changes.
   */
  async reload(): Promise<void> {
    try {
      const [gl] = await this.db.select().from(glSettings).limit(1);
      this.glCache = gl ?? null;
    } catch (err) {
      this.logger.error('Failed to load glSettings:', err);
      // Table may not exist yet (pre-migration) — graceful degradation
      this.glCache = null;
    }

    try {
      let [app] = await this.db.select().from(appSettings).limit(1);

      // Auto-generate systemIdentifier if it doesn't exist yet (backfill)
      if (app && !app.systemIdentifier) {
        const timeHex = (
          app.setupCompletedAt ? app.setupCompletedAt.getTime() : Date.now()
        )
          .toString(16)
          .padStart(12, '0');
        const newId = `${globalThis.crypto.randomUUID()}-${timeHex}`;
        // @herobm-skip-audit
        const [updated] = await this.db
          .update(appSettings)
          .set({ systemIdentifier: newId })
          .where(eq(appSettings.settingsId, app.settingsId))
          .returning();
        app = updated;
      }

      this.appCache = app ?? null;
    } catch (err) {
      this.logger.error('Failed to load appSettings:', err);
      this.appCache = null;
    }

    this.logger.log(
      `Settings cache loaded: GL=${this.glCache ? 'yes' : 'empty'}, App=${this.appCache ? 'yes' : 'empty'}`,
    );
  }

  private getGl(): typeof glSettings.$inferSelect {
    if (!this.glCache) {
      throw new Error(
        'GL Settings not configured or cache empty. Run setup first.',
      );
    }
    return this.glCache;
  }

  private getApp(): typeof appSettings.$inferSelect {
    if (!this.appCache) {
      throw new Error(
        'App Settings not configured or cache empty. Run setup first.',
      );
    }
    return this.appCache;
  }

  // ---------------------------------------------------------------------------
  // GL Settings Getters
  // ---------------------------------------------------------------------------

  /** ISO currency code for the home/base currency. */
  homeCurrency(): string {
    return this.getGl().baseCurrency;
  }

  /** Month (1-12) the fiscal year starts. */
  fiscalYearStartMonth(): number {
    return this.getGl().fiscalYearStartMonth;
  }

  defaultCostCenterId(): string | null {
    return this.getGl().defaultCostCenterId || null;
  }

  defaultActivityId(): string | null {
    return this.getGl().defaultActivityId || null;
  }

  /** Revenue routing precedence */
  revenueRoutingPrecedence(): RevenueRoutingStrategy {
    return this.getGl().revenueRoutingPrecedence as RevenueRoutingStrategy;
  }

  /** Expense routing precedence */
  expenseRoutingPrecedence(): ExpenseRoutingStrategy {
    return this.getGl().expenseRoutingPrecedence as ExpenseRoutingStrategy;
  }

  /** Default AR customer UUID. */
  defaultArAccountId(): string | null {
    return this.getGl().defaultArAccountId;
  }

  /** Default Revenue customer UUID. */
  defaultRevenueAccountId(): string | null {
    return this.getGl().defaultRevenueAccountId;
  }

  /** Default Tax customer UUID. */
  defaultSalesTaxAccountId(): string | null {
    return this.getGl().defaultSalesTaxAccountId;
  }

  defaultPurchaseTaxAccountId(): string | null {
    return this.getGl().defaultPurchaseTaxAccountId;
  }

  /** Default Inventory Asset customer UUID. */
  defaultInventoryAccountId(): string | null {
    return this.getGl().defaultInventoryAccountId;
  }

  /** Default GRNI (Goods Received Not Invoiced) liability customer UUID. */
  defaultGrniAccountId(): string | null {
    return this.getGl().defaultGrniAccountId;
  }

  /** Default Inventory Shrinkage (Expense) customer UUID. */
  defaultShrinkageAccountId(): string | null {
    return this.getGl().defaultShrinkageAccountId;
  }

  /** Default Cost of Goods Sold (COGS) expense customer UUID. */
  defaultCogsAccountId(): string | null {
    return this.getGl().defaultCogsAccountId;
  }

  /** Default Purchase Price Variance (PPV) expense/liability customer UUID. */
  defaultPpvAccountId(): string | null {
    return this.getGl()?.defaultPpvAccountId || null;
  }

  /** Default Fee Revenue customer UUID (e.g. restocking fees). */
  defaultFeeRevenueAccountId(): string | null {
    return this.getGl().defaultFeeRevenueAccountId ?? null;
  }

  // ---------------------------------------------------------------------------
  // App Settings Getters
  // ---------------------------------------------------------------------------

  /** Default fulfillment location UUID. Returns null if not configured. */
  defaultFulfillmentLocationId(): string | null {
    return this.getApp().defaultFulfillmentLocationId;
  }

  /** Inventory valuation method: 'weighted_average' or 'fifo' or 'standard'. */
  valuationMethod(): string {
    return this.getApp().inventoryValuationMethod;
  }

  /** Inventory accounting mode: 'periodic' or 'perpetual'. */
  inventoryAccountingMode(): string {
    return this.getApp().inventoryAccountingMode;
  }

  /** Whether negative inventory balances are permitted in warehouse movements. */
  allowNegativeInventory(): boolean {
    return this.getApp().allowNegativeInventory ?? false;
  }

  /** Credit limit behavior: 'hard' or 'soft'. */
  creditLimitBehavior(): 'hard' | 'soft' {
    return this.getApp().creditLimitBehavior as 'hard' | 'soft';
  }

  /** Whether the initial setup wizard has been completed. */
  isSetupComplete(): boolean {
    return !!this.appCache?.setupCompletedAt;
  }

  /** The mapping of country code to external tax provider (e.g. {"US": "taxjar"}). */
  taxProviderMappings(): Record<string, string> {
    return (this.appCache?.taxProviderMappings as Record<string, string>) || {};
  }

  /** The mapping of field+country to external enrichment provider (e.g. {"customer.business_number": {"AU": "abr"}}). */
  enrichmentProviderMappings(): Record<string, Record<string, string>> {
    return (
      (this.appCache?.enrichmentProviderMappings as Record<
        string,
        Record<string, string>
      >) || {}
    );
  }

  /** The raw GL settings row, if available. */
  getGlSettingsRaw(): typeof glSettings.$inferSelect | null {
    return this.glCache;
  }

  /** The raw app settings row, if available. */
  getAppSettingsRaw(): typeof appSettings.$inferSelect | null {
    return this.appCache;
  }

  /** Configured CRM Activity types or defaults */
  activityTypes(): { value: string; order: number }[] {
    return (
      (this.appCache?.activityTypes as { value: string; order: number }[]) ||
      DEFAULT_CRM_ACTIVITY_TYPES
    );
  }

  /** Whether SMTP host is configured in app settings. */
  isSmtpConfigured(): boolean {
    return Boolean(
      this.appCache?.smtpHost && this.appCache.smtpHost.trim().length > 0,
    );
  }

  async update(dto: Partial<typeof appSettings.$inferInsert>, userId?: string) {
    const settings = this.getAppSettingsRaw();
    if (!settings) {
      throw new Error('App Settings not configured.');
    }

    const result = await this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(appSettings)
        .set(dto)
        .where(eq(appSettings.settingsId, settings.settingsId))
        .returning();

      // ADV-256: Never log encrypted credentials or secret fields in system_events audit payloads
      const sanitizedPayload = Object.fromEntries(
        Object.entries(dto).filter(
          ([k]) => !/(pass|secret|token|key|encrypted)/i.test(k),
        ),
      );

      await emitEvent(tx, {
        entityType: EntityType.APP_SETTINGS,
        entityId: settings.settingsId,
        eventType: EventType.UPDATED,
        entityDisplayName: 'App Settings',
        payload: sanitizedPayload,
        actor: userId,
      });

      return updated;
    });

    await this.reload();
    return result;
  }
}
