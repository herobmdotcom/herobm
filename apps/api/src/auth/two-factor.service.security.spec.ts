import { BadRequestException } from '@nestjs/common';
import { TwoFactorService } from './two-factor.service';

describe('TwoFactorService security (ADV-282)', () => {
  function buildService(existingRow: { isEnabled: boolean } | null) {
    const mockDb = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue(existingRow ? [existingRow] : []),
      transaction: jest.fn(),
    };
    const mockEncryption = {
      encrypt: jest.fn((v: string) => `enc:${v}`),
      decrypt: jest.fn((v: string) => v.replace(/^enc:/, '')),
    };
    return new TwoFactorService(mockDb as never, mockEncryption as never);
  }

  it('rejects enable() when 2FA is already enabled (prevents silent overwrite)', async () => {
    const service = buildService({ isEnabled: true });

    await expect(
      service.enable(
        'user-1',
        '123456',
        'JBSWY3DPEHPK3PXP',
        undefined,
        'alice',
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
