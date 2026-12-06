import { appSettings } from '@herobm/db-schema';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type {
  ThrottlerModuleOptions,
  ThrottlerRequest,
} from '@nestjs/throttler';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerStorage,
} from '@nestjs/throttler';
import {
  ApiKeysService,
  type VerifiedApiKeyRecord,
} from '../api-keys/api-keys.service';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { extractCandidateApiKey } from './api-key.strategy';
import { IS_PUBLIC_KEY } from './public.decorator';

@Injectable()
export class ApiThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(ApiThrottlerGuard.name);
  private fallbackApiKeysService?: ApiKeysService;
  private cachedApiRateLimit: { value: number; expiresAt: number } | null =
    null;
  private static readonly SETTINGS_CACHE_TTL_MS = 30_000;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Optional() private readonly apiKeysService?: ApiKeysService,
  ) {
    super(options, storageService, reflector);
  }

  private getApiKeysService(): ApiKeysService {
    if (this.apiKeysService) {
      return this.apiKeysService;
    }
    if (!this.fallbackApiKeysService) {
      this.fallbackApiKeysService = new ApiKeysService(this.db);
    }
    return this.fallbackApiKeysService;
  }

  private async getApiRateLimit(): Promise<number | null> {
    const now = Date.now();
    if (this.cachedApiRateLimit && now < this.cachedApiRateLimit.expiresAt) {
      return this.cachedApiRateLimit.value;
    }

    const settings = await this.db
      .select({ limit: appSettings.apiRateLimit })
      .from(appSettings)
      .limit(1);

    if (settings.length > 0 && settings[0].limit) {
      const parsed = Number(settings[0].limit);
      if (Number.isFinite(parsed) && parsed > 0) {
        this.cachedApiRateLimit = {
          value: parsed,
          expiresAt: now + ApiThrottlerGuard.SETTINGS_CACHE_TTL_MS,
        };
        return parsed;
      }
    }

    return null;
  }

  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const record = req.__verifiedApiKeyRecord as
      | VerifiedApiKeyRecord
      | null
      | undefined;
    if (record?.apiKeyId) {
      return `apikey:${record.apiKeyId}`;
    }
    return (req.ip as string) || 'unknown';
  }

  protected async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const { context, throttler } = requestProps;
    const req = context.switchToHttp().getRequest();

    // ADV-250: Public routes (e.g. /auth/login, /auth/2fa/verify-login) must NEVER
    // allow API key headers to bypass the strict 'default' throttler.
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const { apiKey } = extractCandidateApiKey(req);

    let isApiKey = false;
    if (!isPublic && apiKey) {
      // Cache per-request verification across the 'default' and 'api' throttler passes
      // and for ApiKeyStrategy so bcrypt.compare runs at most once per request.
      if (typeof req.__verifiedApiKey === 'boolean') {
        isApiKey = req.__verifiedApiKey;
      } else {
        const verified = await this.getApiKeysService().verifyRawKey(apiKey);
        req.__verifiedApiKeyRecord = verified;
        req.__verifiedApiKey = Boolean(verified);
        isApiKey = Boolean(verified);
      }
    }

    // Only a verified, active, non-expired API key on a non-public route bypasses the 'default' throttler
    if (isApiKey && throttler.name === 'default') {
      return true;
    }

    // Standard / unauthenticated / invalid-key / public requests bypass the 'api' throttler
    if (!isApiKey && throttler.name === 'api') {
      return true;
    }

    if (isApiKey && throttler.name === 'api') {
      const apiLimit = await this.getApiRateLimit();
      if (apiLimit !== null) {
        requestProps.limit = apiLimit;
        throttler.limit = apiLimit;
        this.logger.debug(
          `[ThrottlerGuard] Override limit to ${throttler.limit} for tracker ${req.__verifiedApiKeyRecord?.apiKeyId ?? req.ip} URL ${req.url}`,
        );
      }

      const mirrorApiRateLimitHeaders = () => {
        const http = context.switchToHttp();
        const res =
          typeof http.getResponse === 'function'
            ? http.getResponse()
            : undefined;
        if (
          !res ||
          typeof res.header !== 'function' ||
          typeof res.getHeader !== 'function'
        ) {
          return;
        }
        const pairs: Array<[string, string]> = [
          ['X-RateLimit-Limit-api', 'X-RateLimit-Limit'],
          ['X-RateLimit-Remaining-api', 'X-RateLimit-Remaining'],
          ['X-RateLimit-Reset-api', 'X-RateLimit-Reset'],
          ['Retry-After-api', 'Retry-After'],
        ];
        for (const [source, target] of pairs) {
          const val = res.getHeader(source);
          if (val !== undefined) {
            res.header(target, val);
          }
        }
      };

      try {
        const allowed = await super.handleRequest(requestProps);
        mirrorApiRateLimitHeaders();
        return allowed;
      } catch (err) {
        mirrorApiRateLimitHeaders();
        throw err;
      }
    }

    return super.handleRequest(requestProps);
  }
}
