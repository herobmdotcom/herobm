import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CasbinGuard } from './casbin.guard';
import { CASBIN_ENFORCER, CasbinEnforcerProvider } from './casbin.provider';
import { JwtStrategy } from './jwt.strategy';
import { TwoFactorService } from './two-factor.service';

import { EnvService } from '../common/config/env.service';
import { EncryptionService } from '../common/encryption.service';
import { ApiKeyStrategy } from './api-key.strategy';

@Global()
@Module({
  imports: [
    ApiKeysModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [EnvService],
      useFactory: (env: EnvService) => ({
        secret: env.jwtSecret,
        signOptions: { expiresIn: '8h' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TwoFactorService,
    EncryptionService,
    JwtStrategy,
    ApiKeyStrategy,
    CasbinEnforcerProvider,
    CasbinGuard,
  ],
  exports: [
    CasbinGuard,
    CASBIN_ENFORCER,
    JwtStrategy,
    ApiKeyStrategy,
    PassportModule,
    TwoFactorService,
  ],
})
export class AuthModule {}
