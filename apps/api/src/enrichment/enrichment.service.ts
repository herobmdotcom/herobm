import { integrations } from '@herobm/db-schema';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EncryptionService } from '../common/encryption.service';
import { EntityType, EventType } from '../common/event-types';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import { AbrProvider } from './providers/abr.provider';
import {
  EnrichmentResult,
  IEnrichmentProvider,
} from './providers/enrichment-provider.interface';
import { TaxJarProvider } from './providers/taxjar.provider';

@Injectable()
export class EnrichmentService {
  private readonly providers: Map<string, IEnrichmentProvider> = new Map();

  constructor(
    private readonly abrProvider: AbrProvider,
    private readonly taxJarProvider: TaxJarProvider,
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly encryptionService: EncryptionService,
    private readonly appConfig: AppConfigService,
    // Inject other providers here in the future
  ) {
    this.registerProvider(this.abrProvider);
    this.registerProvider(this.taxJarProvider);
  }

  private registerProvider(provider: IEnrichmentProvider) {
    this.providers.set(provider.name, provider);
  }

  getProviders() {
    return Array.from(this.providers.values()).map((p) => ({
      name: p.name,
      type: p.type,
      supportedCountries: p.supportedCountries,
      schema: p.getConfigSchema(),
    }));
  }

  private static readonly SECRET_MASK = '••••••••';
  private static readonly SECRET_KEY_PATTERN =
    /(key|secret|token|password|guid|credential)/i;

  private isSecretConfigKey(providerName: string, key: string): boolean {
    if (EnrichmentService.SECRET_KEY_PATTERN.test(key)) {
      return true;
    }
    const provider = this.providers.get(providerName);
    if (!provider) return false;
    const schema = provider.getConfigSchema() as
      | Record<string, { type?: string; secret?: boolean }>
      | Array<{ key?: string; name?: string; type?: string; secret?: boolean }>;
    if (Array.isArray(schema)) {
      return schema.some(
        (field) =>
          (field.key === key || field.name === key) &&
          (field.type === 'password' || field.secret === true),
      );
    }
    if (schema && typeof schema === 'object' && key in schema) {
      const field = schema[key];
      return field?.type === 'password' || field?.secret === true;
    }
    return false;
  }

  /**
   * ADV-251: Returns provider configuration with all secret fields redacted.
   * Safe to return from HTTP endpoints without exposing plaintext API keys/GUIDs.
   */
  async getSafeConfig(
    providerName: string,
    tx?: DrizzleDB,
  ): Promise<Record<string, unknown>> {
    const decrypted = await this.getConfig(providerName, tx);
    const redacted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(decrypted)) {
      if (this.isSecretConfigKey(providerName, key)) {
        const hasValue =
          typeof value === 'string'
            ? value.trim().length > 0
            : value !== null && value !== undefined;
        redacted[key] = hasValue ? EnrichmentService.SECRET_MASK : '';
        redacted[`has${key.charAt(0).toUpperCase()}${key.slice(1)}`] = hasValue;
      } else {
        redacted[key] = value;
      }
    }
    return redacted;
  }

  async getConfig(
    providerName: string,
    tx?: DrizzleDB,
  ): Promise<Record<string, unknown>> {
    const db = tx || this.db;
    const [integration] = await db
      .select()
      .from(integrations)
      .where(eq(integrations.provider, providerName))
      .limit(1);

    if (!integration) {
      return {};
    }

    return this.encryptionService.decryptConfig(
      integration.config as Record<string, unknown>,
    );
  }

  async updateConfig(providerName: string, config: Record<string, unknown>) {
    if (!this.providers.has(providerName)) {
      throw new NotFoundException(`Provider '${providerName}' not found`);
    }

    // Preserve existing secret values when the client echoes back the redaction mask
    const existingDecrypted = await this.getConfig(providerName);
    const mergedConfig: Record<string, unknown> = { ...config };
    for (const [key, value] of Object.entries(mergedConfig)) {
      if (
        this.isSecretConfigKey(providerName, key) &&
        value === EnrichmentService.SECRET_MASK &&
        key in existingDecrypted
      ) {
        mergedConfig[key] = existingDecrypted[key];
      }
      // Strip synthetic `has*` helper keys from persisted config
      if (
        key.startsWith('has') &&
        key.length > 3 &&
        typeof value === 'boolean'
      ) {
        const baseKey = key.charAt(3).toLowerCase() + key.slice(4);
        if (this.isSecretConfigKey(providerName, baseKey)) {
          delete mergedConfig[key];
        }
      }
    }

    const encryptedConfig = this.encryptionService.encryptConfig(mergedConfig);

    await this.db.transaction(async (tx) => {
      let intgId: string;
      const [existing] = await tx
        .select()
        .from(integrations)
        .where(eq(integrations.provider, providerName))
        .limit(1);

      if (existing) {
        intgId = existing.integrationId;
        await tx
          .update(integrations)
          .set({ config: encryptedConfig })
          .where(eq(integrations.provider, providerName));
      } else {
        const [inserted] = await tx
          .insert(integrations)
          .values({
            provider: providerName,
            config: encryptedConfig,
            isActive: true,
          })
          .returning({ integrationId: integrations.integrationId });
        intgId = inserted.integrationId;
      }

      await emitEvent(tx, {
        entityType: EntityType.INTEGRATION,
        entityId: intgId,
        eventType: EventType.UPDATED,
        entityDisplayName: providerName,
        payload: { providerName },
      });
    });

    return this.getSafeConfig(providerName);
  }

  async lookupByField(
    field: string,
    country: string,
    payload: string | Record<string, unknown>,
  ): Promise<EnrichmentResult> {
    const mappings = this.appConfig.enrichmentProviderMappings() || {};
    const providerName = mappings[field]?.[country];

    if (!providerName) {
      return { isValid: false, data: {} };
    }

    return this.lookup(providerName, payload);
  }

  async lookup(
    providerName: string,
    payload: string | Record<string, unknown>,
  ): Promise<EnrichmentResult> {
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new NotFoundException(
        `Enrichment provider '${providerName}' not found`,
      );
    }

    const config = await this.getConfig(providerName);
    return provider.lookup(payload, config);
  }

  async recordTransaction(
    providerName: string,
    payload: Record<string, unknown>,
    tx?: DrizzleDB,
  ): Promise<EnrichmentResult> {
    const provider = this.providers.get(providerName);

    if (!provider) {
      throw new NotFoundException(
        `Enrichment provider '${providerName}' not found`,
      );
    }

    if (!provider.recordTransaction) {
      return { isValid: false, data: { error: 'Not supported' } };
    }

    const config = await this.getConfig(providerName, tx);
    return provider.recordTransaction(payload, config);
  }

  async recordRefund(
    providerName: string,
    payload: Record<string, unknown>,
    tx?: DrizzleDB,
  ): Promise<EnrichmentResult> {
    const provider = this.providers.get(providerName);

    if (!provider) {
      throw new NotFoundException(
        `Enrichment provider '${providerName}' not found`,
      );
    }

    if (!provider.recordRefund) {
      return { isValid: false, data: { error: 'Not supported' } };
    }

    const config = await this.getConfig(providerName, tx);
    return provider.recordRefund(payload, config);
  }
}
