import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { Strategy } from 'passport-custom';
import {
  API_KEY_PREFIX,
  ApiKeysService,
  type VerifiedApiKeyRecord,
} from '../api-keys/api-keys.service';

export interface CandidateApiKeyResult {
  apiKey: string | null;
  hasNonKeyBearer: boolean;
}

export function extractCandidateApiKey(req: {
  headers?: Record<string, string | string[] | undefined>;
}): CandidateApiKeyResult {
  const xApiKey = req.headers?.['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim().length > 0) {
    return { apiKey: xApiKey.trim(), hasNonKeyBearer: false };
  }

  const authHeader = req.headers?.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) {
      const token = match[1].trim();
      if (token.startsWith(API_KEY_PREFIX)) {
        return { apiKey: token, hasNonKeyBearer: false };
      }
      if (token.length > 0) {
        return { apiKey: null, hasNonKeyBearer: true };
      }
    }
  }

  return { apiKey: null, hasNonKeyBearer: false };
}

@Injectable()
export class ApiKeyStrategy extends PassportStrategy(Strategy, 'api-key') {
  constructor(private readonly apiKeysService: ApiKeysService) {
    super();
  }

  async validate(req: Request): Promise<unknown> {
    const { apiKey, hasNonKeyBearer } = extractCandidateApiKey(
      req as { headers?: Record<string, string | string[] | undefined> },
    );

    if (!apiKey) {
      if (hasNonKeyBearer) {
        throw new UnauthorizedException(
          'Invalid or expired authentication token',
        );
      }
      throw new UnauthorizedException('Missing authentication credentials');
    }

    const reqWithCache = req as Request & {
      __verifiedApiKeyRecord?: VerifiedApiKeyRecord | null;
    };

    const verified =
      reqWithCache.__verifiedApiKeyRecord !== undefined
        ? reqWithCache.__verifiedApiKeyRecord
        : await this.apiKeysService.verifyRawKey(apiKey);

    if (!verified) {
      throw new UnauthorizedException('Invalid API Key');
    }

    void this.apiKeysService
      .recordLastUsed(verified.apiKeyId)
      .catch(() => undefined);

    return {
      userId: verified.apiKeyId,
      username: `api_key_${verified.name.replace(/\s+/g, '_').toLowerCase()}`,
      sub: verified.apiKeyId,
      role: verified.role,
      scopes: verified.scopes,
      authType: 'api_key' as const,
    };
  }
}
