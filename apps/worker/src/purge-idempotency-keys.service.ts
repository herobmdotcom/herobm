import { Job } from 'bullmq';
import { idempotencyKeys } from '@herobm/db-schema';
import { lte } from 'drizzle-orm';
import { relayLogger as logger } from './logger';

/**
 * BullMQ processor for the system maintenance queue.
 * Purges expired idempotency_keys rows daily to keep table size bounded.
 */
export async function purgeExpiredIdempotencyKeys(job: Job, db: any) {
  try {
    const now = new Date();
    logger.info(
      { jobId: job.id, before: now.toISOString() },
      'Starting purge of expired idempotency keys',
    );

    const result = await db
      .delete(idempotencyKeys)
      .where(lte(idempotencyKeys.expiresAt, now))
      .returning({ idempotencyKey: idempotencyKeys.idempotencyKey });

    const deletedCount = result.length;
    logger.info(
      { jobId: job.id, deletedCount },
      `Successfully purged ${deletedCount} expired idempotency keys.`,
    );

    return { deletedCount };
  } catch (error: any) {
    logger.error(
      { err: error?.message || String(error) },
      'Failed to purge expired idempotency keys',
    );
    throw error;
  }
}
