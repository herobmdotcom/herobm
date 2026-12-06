import { apiKeys } from '@herobm/db-schema';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { CreateApiKeyDto, UpdateApiKeyDto } from './dto';

export const API_KEY_PREFIX = 'hbm_sk_';

export interface ApiKeyScope {
  resource: string;
  action: string;
}

export interface VerifiedApiKeyRecord {
  apiKeyId: string;
  name: string;
  role: string;
  scopes: ApiKeyScope[] | null;
}

export function extractApiKeyPrefix(rawKey: string): string {
  return rawKey.startsWith(API_KEY_PREFIX)
    ? rawKey.slice(0, 12)
    : rawKey.slice(0, 4);
}

@Injectable()
export class ApiKeysService {
  // Maps `${apiKeyId}:${sha256(rawKey)}` -> timestamp so repeated key checks avoid redundant bcrypt work
  // while still verifying `isActive` and `expiresAt` against DB on every lookup.
  private readonly verifiedKeyDigestCache = new Map<string, number>();
  private readonly lastUsedDebounceMap = new Map<string, number>();
  private static readonly MAX_CACHE_ENTRIES = 1000;
  private static readonly LAST_USED_DEBOUNCE_MS = 60_000;
  private static readonly MAX_LAST_USED_ENTRIES = 5000;

  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  private invalidateDigestCache(apiKeyId: string) {
    const keyPrefix = `${apiKeyId}:`;
    for (const cacheKey of this.verifiedKeyDigestCache.keys()) {
      if (cacheKey.startsWith(keyPrefix)) {
        this.verifiedKeyDigestCache.delete(cacheKey);
      }
    }
  }

  async list() {
    return this.db
      .select({
        apiKeyId: apiKeys.apiKeyId,
        name: apiKeys.name,
        prefix: apiKeys.prefix,
        role: apiKeys.role,
        isActive: apiKeys.isActive,
        scopes: apiKeys.scopes,
        expiresAt: apiKeys.expiresAt,
        lastUsedAt: apiKeys.lastUsedAt,
        createdOn: apiKeys.createdOn,
      })
      .from(apiKeys);
  }

  async getById(id: string) {
    const [key] = await this.db
      .select({
        apiKeyId: apiKeys.apiKeyId,
        name: apiKeys.name,
        prefix: apiKeys.prefix,
        role: apiKeys.role,
        isActive: apiKeys.isActive,
        scopes: apiKeys.scopes,
        expiresAt: apiKeys.expiresAt,
        lastUsedAt: apiKeys.lastUsedAt,
        createdBy: apiKeys.createdBy,
        createdOn: apiKeys.createdOn,
      })
      .from(apiKeys)
      .where(eq(apiKeys.apiKeyId, id));

    if (!key) {
      throw new NotFoundException('API key not found');
    }

    return key;
  }

  async create(body: CreateApiKeyDto, actorUsername: string) {
    const secret = `${API_KEY_PREFIX}${randomBytes(32).toString('hex')}`;
    const prefix = extractApiKeyPrefix(secret);
    const hash = await bcrypt.hash(secret, 10);
    const scopes = body.scopes !== undefined ? body.scopes : null;
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

    const [key] = await this.db.transaction(async (tx) => {
      const [newKey] = await tx
        .insert(apiKeys)
        .values({
          name: body.name,
          prefix,
          role: body.role,
          keyHash: hash,
          createdBy: actorUsername,
          isActive: true,
          scopes,
          expiresAt,
          lastUsedAt: null,
        })
        .returning();

      await emitEvent(tx, {
        entityType: EntityType.API_KEY,
        entityId: newKey.apiKeyId,
        eventType: EventType.CREATED,
        entityDisplayName: newKey.name,
        payload: {
          name: newKey.name,
          role: newKey.role,
          scopes: newKey.scopes,
          expiresAt: newKey.expiresAt,
        },
        actor: actorUsername,
      });

      return [newKey];
    });

    const { keyHash: _omittedCreateHash, ...safeKey } = key;
    return {
      ...safeKey,
      secretKey: secret,
    };
  }

  async update(id: string, body: UpdateApiKeyDto, actorUsername: string) {
    const updates: Partial<typeof apiKeys.$inferInsert> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.scopes !== undefined) updates.scopes = body.scopes;
    if (body.expiresAt !== undefined) {
      updates.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    }

    if (Object.keys(updates).length === 0) {
      return this.getById(id);
    }

    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(apiKeys)
        .set(updates)
        .where(eq(apiKeys.apiKeyId, id))
        .returning();

      if (!row) {
        throw new NotFoundException('API key not found');
      }

      await emitEvent(tx, {
        entityType: EntityType.API_KEY,
        entityId: row.apiKeyId,
        eventType: EventType.UPDATED,
        entityDisplayName: row.name,
        payload: {
          updatedFields: Object.keys(updates),
          name: row.name,
          isActive: row.isActive,
          scopes: row.scopes,
          expiresAt: row.expiresAt,
        },
        actor: actorUsername,
      });

      return row;
    });

    this.invalidateDigestCache(id);
    const { keyHash: _omittedUpdateHash, ...safeUpdated } = updated;
    return safeUpdated;
  }

  async revoke(id: string, actorUsername: string) {
    const [deleted] = await this.db.transaction(async (tx) => {
      const [deletedKey] = await tx
        .delete(apiKeys)
        .where(eq(apiKeys.apiKeyId, id))
        .returning();

      if (deletedKey) {
        await emitEvent(tx, {
          entityType: EntityType.API_KEY,
          entityId: deletedKey.apiKeyId,
          eventType: EventType.DELETED,
          entityDisplayName: deletedKey.name,
          payload: {},
          actor: actorUsername,
        });
      }

      return [deletedKey];
    });

    if (!deleted) {
      throw new NotFoundException('API key not found');
    }

    this.invalidateDigestCache(id);
    const { keyHash: _omittedRevokeHash, ...safeDeleted } = deleted;
    return safeDeleted;
  }

  async verifyRawKey(rawKey: string): Promise<VerifiedApiKeyRecord | null> {
    if (!rawKey || typeof rawKey !== 'string' || rawKey.length < 10) {
      return null;
    }

    const prefix = extractApiKeyPrefix(rawKey);
    const keys = await this.db
      .select({
        apiKeyId: apiKeys.apiKeyId,
        name: apiKeys.name,
        role: apiKeys.role,
        keyHash: apiKeys.keyHash,
        isActive: apiKeys.isActive,
        scopes: apiKeys.scopes,
        expiresAt: apiKeys.expiresAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.prefix, prefix));

    if (keys.length === 0) {
      return null;
    }

    const now = Date.now();
    const rawDigest = createHash('sha256').update(rawKey).digest('hex');

    for (const key of keys) {
      if (!key.isActive) continue;
      if (key.expiresAt && new Date(key.expiresAt).getTime() <= now) continue;

      const cacheKey = `${key.apiKeyId}:${rawDigest}`;
      if (this.verifiedKeyDigestCache.has(cacheKey)) {
        return {
          apiKeyId: key.apiKeyId,
          name: key.name,
          role: key.role,
          scopes: key.scopes ?? null,
        };
      }

      const isMatch = await bcrypt.compare(rawKey, key.keyHash);
      if (isMatch) {
        if (
          this.verifiedKeyDigestCache.size >= ApiKeysService.MAX_CACHE_ENTRIES
        ) {
          const firstKey = this.verifiedKeyDigestCache.keys().next().value;
          if (firstKey) this.verifiedKeyDigestCache.delete(firstKey);
        }
        this.verifiedKeyDigestCache.set(cacheKey, now);
        return {
          apiKeyId: key.apiKeyId,
          name: key.name,
          role: key.role,
          scopes: key.scopes ?? null,
        };
      }
    }

    return null;
  }

  // @herobm-skip-audit
  async recordLastUsed(apiKeyId: string): Promise<void> {
    const now = Date.now();
    const lastRecorded = this.lastUsedDebounceMap.get(apiKeyId);
    if (
      lastRecorded !== undefined &&
      now - lastRecorded < ApiKeysService.LAST_USED_DEBOUNCE_MS
    ) {
      return;
    }

    if (this.lastUsedDebounceMap.size >= ApiKeysService.MAX_LAST_USED_ENTRIES) {
      const oldestKey = this.lastUsedDebounceMap.keys().next().value;
      if (oldestKey) this.lastUsedDebounceMap.delete(oldestKey);
    }
    this.lastUsedDebounceMap.set(apiKeyId, now);

    await this.db
      .update(apiKeys)
      .set({ lastUsedAt: new Date(now) })
      .where(eq(apiKeys.apiKeyId, apiKeyId));
  }
}
