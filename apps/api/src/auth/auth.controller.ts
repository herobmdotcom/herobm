import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Enforcer } from 'casbin';
import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express';
import { EnvService } from '../common/config/env.service';
import { RATE_LIMITS } from '../common/config/throttler.config';
import {
  clearSessionCookie,
  isSecureCookieRequest,
  setSessionCookie,
} from './auth-cookie.util';
import type { JwtUser } from './auth-user.decorator';
import { AuthUser } from './auth-user.decorator';
import { AuthService } from './auth.service';
import { SkipCasbin } from './casbin.guard';
import { CASBIN_ENFORCER } from './casbin.provider';
import {
  Disable2FaDto,
  Disable2FaResponseDto,
  Enable2FaDto,
  Enable2FaResponseDto,
  LoginDto,
  LoginResponseDto,
  LogoutResponseDto,
  MeResponseDto,
  RegenerateBackupCodesDto,
  RegenerateBackupCodesResponseDto,
  TwoFactorSetupResponseDto,
  TwoFactorStatusDto,
  Verify2FaLoginDto,
} from './dto';
import { TwoFactorService } from './two-factor.service';

import { Public } from './public.decorator';

@ApiTags('Auth')
@Controller('auth')
@SkipCasbin()
export class AuthController {
  constructor(
    private authService: AuthService,
    private twoFactorService: TwoFactorService,
    @Inject(CASBIN_ENFORCER) private enforcer: Enforcer,
    private readonly env: EnvService,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({ type: LoginResponseDto })
  @SkipCasbin()
  @Public()
  @Throttle({
    default: RATE_LIMITS.AUTH_LOGIN,
  })
  @ApiOperation({
    summary: 'Login User',
    description:
      'Authenticates a user, sets an httpOnly session cookie, and returns user metadata (or a temp token if 2FA is required).',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    const result = await this.authService.login(dto.username, dto.password);
    if (
      'access_token' in result &&
      typeof result.access_token === 'string' &&
      !('twoFactorRequired' in result && result.twoFactorRequired)
    ) {
      setSessionCookie(
        res,
        result.access_token,
        isSecureCookieRequest(req, this.env.isProduction),
      );
    }
    return result;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: LogoutResponseDto })
  @SkipCasbin()
  @Public()
  @Throttle({
    default: RATE_LIMITS.AUTH_LOGOUT,
  })
  @ApiOperation({
    summary: 'Logout User',
    description: 'Clears the httpOnly authentication session cookie.',
  })
  logout(
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    clearSessionCookie(res, isSecureCookieRequest(req, this.env.isProduction));
    return { loggedOut: true };
  }

  @Post('2fa/verify-login')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: Verify2FaLoginDto })
  @ApiOkResponse({ type: LoginResponseDto })
  @SkipCasbin()
  @Public()
  @Throttle({
    default: RATE_LIMITS.AUTH_2FA_VERIFY,
  })
  @ApiOperation({
    summary: 'Verify 2FA Login',
    description:
      'Completes the two-factor authentication login by verifying a TOTP code or backup code and sets the httpOnly session cookie.',
  })
  async verify2FaLogin(
    @Body() dto: Verify2FaLoginDto,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: ExpressResponse,
  ) {
    const result = await this.authService.verify2FaLogin(
      dto.tempToken,
      dto.code,
    );
    if (result.access_token) {
      setSessionCookie(
        res,
        result.access_token,
        isSecureCookieRequest(req, this.env.isProduction),
      );
    }
    return result;
  }

  // ── 2FA Self-Service Endpoints ──────────────────────────────────────

  @Post('2fa/setup')
  @HttpCode(HttpStatus.OK)
  @SkipCasbin()
  @ApiOkResponse({ type: TwoFactorSetupResponseDto })
  @ApiOperation({
    summary: 'Setup 2FA',
    description:
      'Generates a TOTP secret, QR code, and backup codes for two-factor authentication setup.',
  })
  async setup2Fa(@AuthUser() user: JwtUser) {
    return this.twoFactorService.generateSetup(user.userId, user.username);
  }

  @Post('2fa/enable')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: Enable2FaDto })
  @ApiOkResponse({ type: Enable2FaResponseDto })
  @SkipCasbin()
  @ApiOperation({
    summary: 'Enable 2FA',
    description:
      'Enables two-factor authentication after verifying the setup code.',
  })
  async enable2Fa(@AuthUser() user: JwtUser, @Body() dto: Enable2FaDto) {
    const result = await this.twoFactorService.enable(
      user.userId,
      dto.code,
      dto.secret,
      undefined,
      user.username,
    );
    return { enabled: true, backupCodes: result.backupCodes };
  }

  @Post('2fa/disable')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: Disable2FaDto })
  @ApiOkResponse({ type: Disable2FaResponseDto })
  @SkipCasbin()
  @ApiOperation({
    summary: 'Disable 2FA',
    description:
      'Disables two-factor authentication. Requires password and current TOTP code.',
  })
  async disable2Fa(@AuthUser() user: JwtUser, @Body() dto: Disable2FaDto) {
    await this.twoFactorService.disable(
      user.userId,
      dto.password,
      dto.code,
      user.username,
    );
    return { disabled: true };
  }

  @Post('2fa/backup-codes/regenerate')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RegenerateBackupCodesDto })
  @ApiOkResponse({ type: RegenerateBackupCodesResponseDto })
  @SkipCasbin()
  @ApiOperation({
    summary: 'Regenerate Backup Codes',
    description:
      'Regenerates two-factor authentication backup codes. Requires password and current TOTP code.',
  })
  async regenerateBackupCodes(
    @AuthUser() user: JwtUser,
    @Body() dto: RegenerateBackupCodesDto,
  ) {
    return this.twoFactorService.regenerateBackupCodes(
      user.userId,
      dto.password,
      dto.code,
      user.username,
    );
  }

  @Get('2fa/status')
  @SkipCasbin()
  @ApiOkResponse({ type: TwoFactorStatusDto })
  @ApiOperation({
    summary: 'Get 2FA Status',
    description:
      'Returns whether two-factor authentication is enabled for the current user.',
  })
  async get2FaStatus(@AuthUser() user: JwtUser) {
    return this.twoFactorService.getStatus(user.userId);
  }

  // ── Existing Endpoints ──────────────────────────────────────────────

  /** Return the current user's identity from JWT — used by frontend for role-aware UI. */
  @Get('me')
  @ApiOkResponse({ type: MeResponseDto })
  @SkipCasbin()
  @Throttle({
    default: RATE_LIMITS.AUTH_ME,
  })
  @ApiOperation({
    summary: 'Get Current User',
    description:
      'Returns the identity and role of the currently authenticated user.',
  })
  async me(
    @Request()
    req: {
      user: {
        userId?: string;
        username: string;
        displayName?: string | null;
        role: string;
      };
    },
  ) {
    const implicitPolicies = await this.enforcer.getImplicitPermissionsForUser(
      req.user.role,
    );
    const permissions = implicitPolicies.map((p) => ({
      resource: p[1],
      action: p[2],
      effect: p[3] || 'allow',
    }));

    return {
      userId: req.user.userId,
      username: req.user.username,
      displayName: req.user.displayName,
      role: req.user.role,
      permissions,
    };
  }
}
