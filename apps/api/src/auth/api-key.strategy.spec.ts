import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type {
  ApiKeysService,
  VerifiedApiKeyRecord,
} from '../api-keys/api-keys.service';
import { ApiKeyStrategy } from './api-key.strategy';

describe('ApiKeyStrategy (ADV-291)', () => {
  let mockApiKeysService: {
    verifyRawKey: jest.Mock;
    recordLastUsed: jest.Mock;
  };
  let strategy: ApiKeyStrategy;

  beforeEach(() => {
    mockApiKeysService = {
      verifyRawKey: jest.fn(),
      recordLastUsed: jest.fn().mockResolvedValue(undefined),
    };
    strategy = new ApiKeyStrategy(
      mockApiKeysService as unknown as ApiKeysService,
    );
  });

  it('authenticates via x-api-key header (prefixed or legacy) and triggers recordLastUsed', async () => {
    const record: VerifiedApiKeyRecord = {
      // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
      apiKeyId: 'key-1',
      name: 'Warehouse Bot',
      role: 'agent',
      scopes: [{ resource: 'sales-orders', action: 'read' }],
    };
    mockApiKeysService.verifyRawKey.mockResolvedValue(record);

    const req = {
      headers: { 'x-api-key': 'hbm_sk_abcdef1234567890' },
    } as unknown as Request;

    const user = await strategy.validate(req);

    expect(mockApiKeysService.verifyRawKey).toHaveBeenCalledWith(
      'hbm_sk_abcdef1234567890',
    );
    expect(mockApiKeysService.recordLastUsed).toHaveBeenCalledWith('key-1');
    expect(user).toEqual({
      userId: 'key-1',
      username: 'api_key_warehouse_bot',
      sub: 'key-1',
      role: 'agent',
      scopes: [{ resource: 'sales-orders', action: 'read' }],
      authType: 'api_key',
    });
  });

  it('authenticates via Authorization: Bearer hbm_sk_... header', async () => {
    const record: VerifiedApiKeyRecord = {
      // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
      apiKeyId: 'key-2',
      name: 'Sync Worker',
      role: 'admin',
      scopes: null,
    };
    mockApiKeysService.verifyRawKey.mockResolvedValue(record);

    const req = {
      headers: { authorization: 'Bearer hbm_sk_9876543210abcdef' },
    } as unknown as Request;

    const user = await strategy.validate(req);

    expect(mockApiKeysService.verifyRawKey).toHaveBeenCalledWith(
      'hbm_sk_9876543210abcdef',
    );
    expect(user).toMatchObject({
      userId: 'key-2',
      role: 'admin',
      scopes: null,
      authType: 'api_key',
    });
  });

  it('reuses cached __verifiedApiKeyRecord without re-running verifyRawKey', async () => {
    const record: VerifiedApiKeyRecord = {
      // eslint-disable-next-line no-restricted-syntax -- ADV-024: TEST_CREDENTIAL mock key identifier
      apiKeyId: 'key-3',
      name: 'Cached Key',
      role: 'viewer',
      scopes: null,
    };

    const req = {
      headers: { 'x-api-key': 'hbm_sk_cached1234567890' },
      __verifiedApiKeyRecord: record,
    } as unknown as Request;

    const user = await strategy.validate(req);
    expect(mockApiKeysService.verifyRawKey).not.toHaveBeenCalled();
    expect(user).toMatchObject({ userId: 'key-3', authType: 'api_key' });
  });

  it('does NOT swallow invalid JWT Bearer tokens with Missing x-api-key header', async () => {
    const req = {
      headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.invalid.sig' },
    } as unknown as Request;

    await expect(strategy.validate(req)).rejects.toThrow(
      new UnauthorizedException('Invalid or expired authentication token'),
    );
    expect(mockApiKeysService.verifyRawKey).not.toHaveBeenCalled();
  });

  it('throws Missing authentication credentials when neither header is present', async () => {
    const req = { headers: {} } as unknown as Request;

    await expect(strategy.validate(req)).rejects.toThrow(
      new UnauthorizedException('Missing authentication credentials'),
    );
  });

  it('rejects invalid, inactive, or expired keys with Invalid API Key', async () => {
    mockApiKeysService.verifyRawKey.mockResolvedValue(null);

    const req = {
      headers: { 'x-api-key': 'hbm_sk_expired_or_invalid' },
    } as unknown as Request;

    await expect(strategy.validate(req)).rejects.toThrow(
      new UnauthorizedException('Invalid API Key'),
    );
  });
});
