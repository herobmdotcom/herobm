import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Job } from 'bullmq';
import { idempotencyKeys } from '@herobm/db-schema';
import { purgeExpiredIdempotencyKeys } from './purge-idempotency-keys.service';
import { relayLogger } from './logger';

describe('purge-idempotency-keys.service', () => {
  let mockJob: Job;
  let mockDb: any;

  beforeEach(() => {
    mockJob = { id: 'job-purge-idem-1' } as unknown as Job;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should purge expired idempotency keys and return deleted count', async () => {
    mockDb = {
      delete: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValue([
              { idempotencyKey: 'k-1' },
              { idempotencyKey: 'k-2' },
            ]),
        }),
      }),
    };

    const result = await purgeExpiredIdempotencyKeys(mockJob, mockDb);

    expect(result).toEqual({ deletedCount: 2 });
    expect(mockDb.delete).toHaveBeenCalledWith(idempotencyKeys);
  });

  it('should handle zero expired idempotency keys gracefully', async () => {
    mockDb = {
      delete: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      }),
    };

    const result = await purgeExpiredIdempotencyKeys(mockJob, mockDb);

    expect(result).toEqual({ deletedCount: 0 });
    expect(mockDb.delete).toHaveBeenCalledWith(idempotencyKeys);
  });

  it('should log error and rethrow when delete fails', async () => {
    const errorSpy = vi
      .spyOn(relayLogger, 'error')
      .mockImplementation(() => {});
    const dbError = new Error('Connection reset');

    mockDb = {
      delete: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockRejectedValue(dbError),
        }),
      }),
    };

    await expect(purgeExpiredIdempotencyKeys(mockJob, mockDb)).rejects.toThrow(
      'Connection reset',
    );

    expect(errorSpy).toHaveBeenCalledWith(
      { err: 'Connection reset' },
      'Failed to purge expired idempotency keys',
    );
  });
});
