import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express';

// Mock AuthService at the module level to prevent requireEnv() from firing
// during module load (it calls bcrypt.hashSync(requireEnv(...)) at top level).
jest.mock('./auth.service', () => ({
  AuthService: jest.fn().mockImplementation(() => ({
    login: jest.fn(),
    verify2FaLogin: jest.fn(),
  })),
}));

import { EnvService } from '../common/config/env.service';
import {
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
} from './auth-cookie.util';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TwoFactorService } from './two-factor.service';

describe('AuthController', () => {
  let controller: AuthController;
  let service: jest.Mocked<AuthService>;
  let mockReq: ExpressRequest;
  let mockRes: { cookie: jest.Mock; clearCookie: jest.Mock };

  // eslint-disable-next-line no-restricted-syntax -- Hardcoded string exceptions for standard system IDs, technical constants, or non-translatable symbols.
  const mockToken = { access_token: 'jwt.token.here' }; // TEST_CREDENTIAL

  beforeEach(async () => {
    mockReq = { secure: false, headers: {} } as unknown as ExpressRequest;
    mockRes = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 10 }])],
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: {
            login: jest.fn().mockResolvedValue(mockToken),
            verify2FaLogin: jest.fn().mockResolvedValue(mockToken),
          },
        },
        {
          provide: TwoFactorService,
          useValue: {
            generateSetup: jest.fn(),
            enable: jest.fn(),
            disable: jest.fn(),
            verifyLogin: jest.fn(),
            getStatus: jest.fn(),
            regenerateBackupCodes: jest.fn(),
          },
        },
        {
          provide: 'CASBIN_ENFORCER',
          useValue: {
            getImplicitPermissionsForUser: jest.fn().mockResolvedValue([]),
          },
        },
        {
          provide: EnvService,
          useValue: {
            isProduction: false,
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
    service = module.get(AuthService);
  });

  describe('login', () => {
    it('should return a JWT token and set httpOnly session cookie for valid credentials', async () => {
      const result = await controller.login(
        {
          username: 'admin',
          // eslint-disable-next-line no-restricted-syntax -- Hardcoded string exceptions for standard system IDs, technical constants, or non-translatable symbols.
          password: 'password123', // TEST_CREDENTIAL
        },
        mockReq,
        mockRes as unknown as ExpressResponse,
      );
      expect(result).toEqual(mockToken);
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Jest assertion
      expect(service.login).toHaveBeenCalledWith('admin', 'password123');
      expect(mockRes.cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        mockToken.access_token,
        {
          httpOnly: true,
          sameSite: 'lax',
          secure: false,
          path: '/',
          maxAge: SESSION_COOKIE_MAX_AGE_MS,
        },
      );
    });

    it('should NOT set session cookie when 2FA is required', async () => {
      service.login.mockResolvedValueOnce({
        twoFactorRequired: true,
        // eslint-disable-next-line no-restricted-syntax -- TEST_CREDENTIAL
        tempToken: 'temp.jwt.token',
        username: 'admin',
        role: 'admin',
      } as never);

      const result = await controller.login(
        {
          username: 'admin',
          // eslint-disable-next-line no-restricted-syntax -- TEST_CREDENTIAL
          password: 'REDACTED', // TEST_CREDENTIAL
        },
        mockReq,
        mockRes as unknown as ExpressResponse,
      );

      expect(result).toHaveProperty('twoFactorRequired', true);
      expect(mockRes.cookie).not.toHaveBeenCalled();
    });

    it('should propagate UnauthorizedException from service', async () => {
      service.login.mockRejectedValueOnce(
        new UnauthorizedException('Invalid credentials'),
      );
      await expect(
        controller.login(
          // eslint-disable-next-line no-restricted-syntax -- Hardcoded string exceptions for standard system IDs, technical constants, or non-translatable symbols.
          { username: 'bad', password: 'wrong' }, // TEST_CREDENTIAL
          mockReq,
          mockRes as unknown as ExpressResponse,
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockRes.cookie).not.toHaveBeenCalled();
    });

    it('should pass username and password from DTO body', async () => {
      await controller.login(
        // eslint-disable-next-line no-restricted-syntax -- Hardcoded string exceptions for standard system IDs, technical constants, or non-translatable symbols.
        { username: 'viewer', password: 'REDACTED' }, // TEST_CREDENTIAL
        mockReq,
        mockRes as unknown as ExpressResponse,
      );
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Jest assertion
      expect(service.login).toHaveBeenCalledWith('viewer', 'REDACTED');
    });
  });

  describe('verify2FaLogin', () => {
    it('should set httpOnly session cookie after valid 2FA verification', async () => {
      const result = await controller.verify2FaLogin(
        {
          // eslint-disable-next-line no-restricted-syntax -- TEST_CREDENTIAL
          tempToken: 'temp.jwt',
          code: '123456',
        },
        mockReq,
        mockRes as unknown as ExpressResponse,
      );
      expect(result).toEqual(mockToken);
      expect(mockRes.cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        mockToken.access_token,
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'lax',
          path: '/',
        }),
      );
    });
  });

  describe('logout', () => {
    it('should clear the httpOnly session cookie and return loggedOut: true', () => {
      const result = controller.logout(
        mockReq,
        mockRes as unknown as ExpressResponse,
      );
      expect(result).toEqual({ loggedOut: true });
      expect(mockRes.clearCookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
      });
    });
  });

  describe('me', () => {
    it('should return userId, username, displayName, role, and permissions', async () => {
      const result = await controller.me({
        user: {
          userId: 'user-uuid-1',
          username: 'admin',
          displayName: 'Admin User',
          role: 'admin',
        },
      });
      expect(result).toEqual({
        userId: 'user-uuid-1',
        username: 'admin',
        displayName: 'Admin User',
        role: 'admin',
        permissions: [],
      });
    });
  });
});
