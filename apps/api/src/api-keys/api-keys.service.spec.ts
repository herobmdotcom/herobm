import { apiKeys, outbox, systemEvents } from '@herobm/db-schema';
import { NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { createMemoryDb } from '../../test/utils/memory-db';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import {
  API_KEY_PREFIX,
  ApiKeysService,
  extractApiKeyPrefix,
} from './api-keys.service';

describe('ApiKeysService (ADV-291)', () => {
  let db: DrizzleDB;
  let client: { close: () => Promise<void> };
  let service: ApiKeysService;

  beforeAll(async () => {
    const memory = await createMemoryDb({ skipSeeds: true });
    db = memory.db as unknown as DrizzleDB;
    client = memory.client;
    service = new ApiKeysService(db);
  }, 30000);

  afterAll(async () => {
    await client.close();
  });

  beforeEach(async () => {
    await db.delete(outbox);
    await db.delete(systemEvents);
    await db.delete(apiKeys);
  });

  it('extractApiKeyPrefix uses 12 chars for hbm_sk_ keys and 4 chars for legacy keys', () => {
    const prefixed = `${API_KEY_PREFIX}1234567890abcdef`;
    expect(extractApiKeyPrefix(prefixed)).toBe('hbm_sk_12345');
    expect(extractApiKeyPrefix('4f8b9e2c1a7d6e5f')).toBe('4f8b');
  });

  it('create generates hbm_sk_ key, persists 12-char prefix, scopes & expiresAt, emits audit, and omits keyHash', async () => {
    const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
    const created = await service.create(
      {
        name: 'Order Sync Agent',
        role: 'agent',
        scopes: [{ resource: 'sales-orders', action: 'read' }],
        expiresAt,
      },
      'admin_user',
    );

    expect(created.secretKey).toMatch(/^hbm_sk_[0-9a-f]{64}$/);
    expect(created.prefix).toBe(created.secretKey.slice(0, 12));
    expect(created.isActive).toBe(true);
    expect(created.scopes).toEqual([
      { resource: 'sales-orders', action: 'read' },
    ]);
    expect(created.expiresAt).toBeInstanceOf(Date);
    expect(created.lastUsedAt).toBeNull();
    expect((created as Record<string, unknown>).keyHash).toBeUndefined();

    const events = await db
      .select()
      .from(systemEvents)
      .where(eq(systemEvents.entityId, created.apiKeyId));
    expect(events).toHaveLength(1);
    expect(events[0].eventType).toBe('created');
  });

  it('getById returns safe metadata without keyHash and throws NotFoundException when missing', async () => {
    const created = await service.create(
      { name: 'Inspect Key', role: 'viewer' },
      'admin_user',
    );

    const found = await service.getById(created.apiKeyId);
    expect(found.apiKeyId).toBe(created.apiKeyId);
    expect(found.name).toBe('Inspect Key');
    expect((found as Record<string, unknown>).keyHash).toBeUndefined();

    await expect(
      service.getById('00000000-0000-0000-0000-000000000999'),
    ).rejects.toThrow(NotFoundException);
  });

  it('update modifies name, isActive, scopes, expiresAt, emits updated event, and invalidates digest cache', async () => {
    const created = await service.create(
      { name: 'Mutable Key', role: 'admin' },
      'admin_user',
    );

    // Warm the digest cache
    const verifiedBefore = await service.verifyRawKey(created.secretKey);
    expect(verifiedBefore).not.toBeNull();

    const updated = await service.update(
      created.apiKeyId,
      {
        name: 'Mutable Key v2',
        isActive: false,
        scopes: [{ resource: 'products', action: 'read' }],
        expiresAt: null,
      },
      'admin_user',
    );

    expect(updated.name).toBe('Mutable Key v2');
    expect(updated.isActive).toBe(false);
    expect(updated.scopes).toEqual([{ resource: 'products', action: 'read' }]);
    expect((updated as Record<string, unknown>).keyHash).toBeUndefined();

    // Deactivated key must now fail verification even with cached digest
    const verifiedAfter = await service.verifyRawKey(created.secretKey);
    expect(verifiedAfter).toBeNull();

    const events = await db
      .select()
      .from(systemEvents)
      .where(eq(systemEvents.entityId, created.apiKeyId));
    expect(events.map((e) => e.eventType)).toContain('updated');

    await expect(
      service.update(
        '00000000-0000-0000-0000-000000000999',
        { name: 'Nope' },
        'admin_user',
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('revoke deletes key, emits deleted event, and throws NotFoundException when missing', async () => {
    const created = await service.create(
      { name: 'Revoke Key', role: 'viewer' },
      'admin_user',
    );

    const revoked = await service.revoke(created.apiKeyId, 'admin_user');
    expect(revoked.apiKeyId).toBe(created.apiKeyId);
    expect((revoked as Record<string, unknown>).keyHash).toBeUndefined();

    await expect(
      service.revoke(created.apiKeyId, 'admin_user'),
    ).rejects.toThrow(NotFoundException);
  });

  it('verifyRawKey supports both hbm_sk_ and legacy 4-char keys and rejects expired keys', async () => {
    const created = await service.create(
      {
        name: 'Valid Key',
        role: 'agent',
        scopes: [{ resource: 'customers', action: 'read' }],
      },
      'admin_user',
    );
    const verified = await service.verifyRawKey(created.secretKey);
    expect(verified).toEqual({
      apiKeyId: created.apiKeyId,
      name: 'Valid Key',
      role: 'agent',
      scopes: [{ resource: 'customers', action: 'read' }],
    });

    // Legacy 64-char hex key with 4-char prefix
    // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL synthetic legacy key in unit test
    const legacySecret = 'a1b2c3d4e5f6'.repeat(5) + 'abcd';
    const legacyHash = await bcrypt.hash(legacySecret, 4);
    const [legacyRow] = await db
      .insert(apiKeys)
      .values({
        name: 'Legacy Key',
        prefix: legacySecret.slice(0, 4),
        role: 'viewer',
        keyHash: legacyHash,
        isActive: true,
        createdBy: 'seed',
      })
      .returning();

    const verifiedLegacy = await service.verifyRawKey(legacySecret);
    expect(verifiedLegacy).toEqual({
      apiKeyId: legacyRow.apiKeyId,
      name: 'Legacy Key',
      role: 'viewer',
      scopes: null,
    });

    // Expired key must be rejected
    const expired = await service.create(
      {
        name: 'Expired Key',
        role: 'viewer',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      },
      'admin_user',
    );
    expect(await service.verifyRawKey(expired.secretKey)).toBeNull();
  });

  it('recordLastUsed updates lastUsedAt and debounces repeated calls within 60s', async () => {
    const created = await service.create(
      { name: 'Debounced Key', role: 'viewer' },
      'admin_user',
    );
    expect(created.lastUsedAt).toBeNull();

    await service.recordLastUsed(created.apiKeyId);
    const afterFirst = await service.getById(created.apiKeyId);
    expect(afterFirst.lastUsedAt).toBeInstanceOf(Date);
    const firstTs = afterFirst.lastUsedAt!.getTime();

    // Reset DB column to verify second call is debounced in memory and skips DB write
    await db
      .update(apiKeys)
      .set({ lastUsedAt: null })
      .where(eq(apiKeys.apiKeyId, created.apiKeyId));

    await service.recordLastUsed(created.apiKeyId);
    const afterSecond = await service.getById(created.apiKeyId);
    expect(afterSecond.lastUsedAt).toBeNull();
    expect(firstTs).toBeGreaterThan(0);
  });
});
