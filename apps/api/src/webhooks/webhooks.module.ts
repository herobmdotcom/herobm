import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EncryptionService } from '../common/encryption.service';
import { DrizzleModule } from '../drizzle/drizzle.module';
import { WebhooksController } from './webhooks.controller';
import { ExternalSyncController } from './outbox-admin.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [DrizzleModule, AuthModule],
  controllers: [WebhooksController, ExternalSyncController],
  providers: [WebhooksService, EncryptionService],
})
export class WebhooksModule {}
