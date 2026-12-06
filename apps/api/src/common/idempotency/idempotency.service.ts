import { idempotencyKeys } from '@herobm/db-schema';
import {
  ConflictException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { and, eq, lte } from 'drizzle-orm';
import type { DrizzleDB } from '../../drizzle/drizzle.module';
import { DRIZZLE } from '../../drizzle/drizzle.module';

export const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type IdempotencyAcquireResult =
  | { hit: false }
  | { hit: true; statusCode: number; responseBody: unknown };

export interface AcquireIdempotencyInput {
  actor: string;
  key: string;
  method: string;
  path: string;
  requestHash: string;
  ttlMs?: number;
}

@Injectable()
export class IdempotencyService {
  constructor(@Optional() @Inject(DRIZZLE) private readonly db?: DrizzleDB) {}

  // @herobm-skip-audit -- Ephemeral HTTP idempotency transport cache, not domain state
  async acquireOrReplay(
    input: AcquireIdempotencyInput,
  ): Promise<IdempotencyAcquireResult> {
    if (!this.db) {
      return { hit: false };
    }

    const now = new Date();
    const ttlMs = input.ttlMs ?? DEFAULT_IDEMPOTENCY_TTL_MS;
    const expiresAt = new Date(now.getTime() + ttlMs);

    const inserted = await this.tryInsertInProgress(input, now, expiresAt);
    if (inserted) {
      return { hit: false };
    }

    const [existing] = await this.db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.actor, input.actor),
          eq(idempotencyKeys.idempotencyKey, input.key),
        ),
      )
      .limit(1);

    if (!existing) {
      const retried = await this.tryInsertInProgress(input, now, expiresAt);
      if (retried) {
        return { hit: false };
      }
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message:
          'A request with this Idempotency-Key is currently in progress. Retry shortly.',
      });
    }

    if (existing.expiresAt <= now) {
      await this.db
        .delete(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.actor, input.actor),
            eq(idempotencyKeys.idempotencyKey, input.key),
            lte(idempotencyKeys.expiresAt, now),
          ),
        );

      const retried = await this.tryInsertInProgress(input, now, expiresAt);
      if (retried) {
        return { hit: false };
      }
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message:
          'A request with this Idempotency-Key is currently in progress. Retry shortly.',
      });
    }

    if (existing.requestHash !== input.requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        message:
          'Idempotency-Key was already used with a different request payload.',
      });
    }

    if (existing.state === 'in_progress') {
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message:
          'A request with this Idempotency-Key is currently in progress. Retry shortly.',
      });
    }

    return {
      hit: true,
      statusCode: existing.statusCode ?? 200,
      responseBody: existing.responseBody ?? null,
    };
  }

  // @herobm-skip-audit -- Ephemeral HTTP idempotency transport cache, not domain state
  async complete(input: {
    actor: string;
    key: string;
    statusCode: number;
    responseBody: unknown;
  }): Promise<void> {
    if (!this.db) {
      return;
    }

    await this.db
      .update(idempotencyKeys)
      .set({
        state: 'completed',
        statusCode: input.statusCode,
        responseBody: input.responseBody,
      })
      .where(
        and(
          eq(idempotencyKeys.actor, input.actor),
          eq(idempotencyKeys.idempotencyKey, input.key),
        ),
      );
  }

  // @herobm-skip-audit -- Ephemeral HTTP idempotency transport cache, not domain state
  async release(input: { actor: string; key: string }): Promise<void> {
    if (!this.db) {
      return;
    }

    await this.db
      .delete(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.actor, input.actor),
          eq(idempotencyKeys.idempotencyKey, input.key),
        ),
      );
  }

  // @herobm-skip-audit -- Ephemeral HTTP idempotency transport cache, not domain state
  async purgeExpired(now = new Date()): Promise<{ deletedCount: number }> {
    if (!this.db) {
      return { deletedCount: 0 };
    }

    const deleted = await this.db
      .delete(idempotencyKeys)
      .where(lte(idempotencyKeys.expiresAt, now))
      .returning({ idempotencyKey: idempotencyKeys.idempotencyKey });

    return { deletedCount: deleted.length };
  }

  // @herobm-skip-audit -- Ephemeral HTTP idempotency transport cache, not domain state
  private async tryInsertInProgress(
    input: AcquireIdempotencyInput,
    createdOn: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    if (!this.db) {
      return true;
    }

    const inserted = await this.db
      .insert(idempotencyKeys)
      .values({
        actor: input.actor,
        idempotencyKey: input.key,
        method: input.method,
        path: input.path,
        requestHash: input.requestHash,
        state: 'in_progress',
        statusCode: null,
        responseBody: null,
        createdOn,
        expiresAt,
      })
      .onConflictDoNothing({
        target: [idempotencyKeys.actor, idempotencyKeys.idempotencyKey],
      })
      .returning({ idempotencyKey: idempotencyKeys.idempotencyKey });

    return inserted.length > 0;
  }
}
