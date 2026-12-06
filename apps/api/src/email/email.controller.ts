import { emailOutbox } from '@herobm/db-schema';
import { SystemResource } from '@herobm/shared';
import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { and, eq, or } from 'drizzle-orm';
import * as nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { emitEvent } from '../common/emit-event';
import { EncryptionService } from '../common/encryption.service';
import {
  EntityType,
  EventType,
  type EntityTypeValue,
} from '../common/event-types';
import { ApiPaginatedResponse } from '../common/pagination';
import { DRIZZLE, type DrizzleDB } from '../drizzle/drizzle.module';
import { AppConfigService } from '../settings/app-config.service';
import { EmailListQueryDto, EmailOutboxItemDto } from './dto';
import { EmailService } from './email.service';

@ApiTags('Emails')
@ApiBearerAuth()
@Controller('emails')
@CasbinResource(SystemResource.SETTINGS)
export class EmailController {
  private readonly logger = new Logger(EmailController.name);

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private appConfigService: AppConfigService,
    private encryptionService: EncryptionService,
    private emailService: EmailService,
  ) {}

  @Get()
  @CasbinAction('write')
  @ApiOperation({
    summary: 'List emails',
    description:
      'Retrieve a paginated list of emails in the outbox queue (attachment binaries omitted).',
  })
  @ApiPaginatedResponse(EmailOutboxItemDto)
  @ApiFieldMask()
  async listEmails(@Query() query: EmailListQueryDto) {
    return this.emailService.findAll(query);
  }

  @Post(':id/retry')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Retry a failed email',
    description: 'Retry sending a failed email.',
  })
  @ApiOkResponse({
    description: 'Email updated',
    schema: { type: 'object', properties: {} },
  })
  async retryEmail(@Param('id') id: string) {
    const [updated] = await this.db
      .update(emailOutbox)
      .set({
        status: 'pending',
        retries: 0,
        lastError: null,
        nextRetryAt: null,
      })
      .where(
        and(
          eq(emailOutbox.id, id),
          or(
            eq(emailOutbox.status, 'failed'),
            eq(emailOutbox.status, 'pending'),
          ),
        ),
      )
      .returning();

    if (!updated) {
      throw new BadRequestException(
        'Email not found or not in a retryable state',
      );
    }

    return updated;
  }

  @Post(':id/dismiss')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Dismiss a failed email',
    description: 'Dismiss a failed email so it is no longer shown as an error.',
  })
  @ApiOkResponse({
    description: 'Email dismissed',
    schema: { type: 'object', properties: {} },
  })
  async dismissEmail(@Param('id') id: string, @AuthUser() user: JwtUser) {
    const updated = await this.db.transaction(async (tx) => {
      const [updatedEmail] = await tx
        .update(emailOutbox)
        .set({ status: 'dismissed' })
        .where(
          and(
            eq(emailOutbox.id, id),
            or(
              eq(emailOutbox.status, 'failed'),
              eq(emailOutbox.status, 'pending'),
            ),
          ),
        )
        .returning();

      if (!updatedEmail) {
        throw new BadRequestException(
          'Email not found or not in a dismissible state',
        );
      }

      const payload = {
        emailId: updatedEmail.id,
        toAddress: updatedEmail.toAddress,
        subject: updatedEmail.subject,
      };

      // 1. Log to EMAIL generic entity
      await emitEvent(tx, {
        entityType: EntityType.EMAIL,
        entityId: updatedEmail.id,
        eventType: EventType.DISMISSED,
        entityDisplayName: `Email to ${updatedEmail.toAddress}`,
        payload,
        actor: user.username,
      });

      // 2. Log to business entity if present
      if (updatedEmail.entityType && updatedEmail.entityId) {
        // @sync-ignore - Dynamic dispatch is intentional for emails mapped to other entities
        await emitEvent(tx, {
          entityType: updatedEmail.entityType as EntityTypeValue,
          entityId: updatedEmail.entityId,
          eventType: `email.${EventType.DISMISSED}`,
          entityDisplayName: `Email to ${updatedEmail.toAddress}`,
          payload,
          actor: user.userId,
        });
      }

      return updatedEmail;
    });

    return updated;
  }

  @Get('test-connection')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'test-connection',
    description: 'Test SMTP connection',
  })
  @ApiOkResponse({ schema: { type: 'object', properties: {} } })
  async testConnection() {
    const settings = this.appConfigService.getAppSettingsRaw();
    if (!settings || !settings.smtpHost) {
      throw new BadRequestException('SMTP configuration is missing.');
    }

    let smtpPass = '';
    if (settings.smtpPassEncrypted) {
      smtpPass = this.encryptionService.decrypt(settings.smtpPassEncrypted);
    }

    const transporter = nodemailer.createTransport({
      host: settings.smtpHost,
      port: Number(settings.smtpPort) || 587,
      secure: Number(settings.smtpPort) === 465,
      auth: {
        user: settings.smtpUser,
        pass: smtpPass,
      },
    } as SMTPTransport.Options);

    try {
      await transporter.verify();
      return { success: true, message: 'SMTP connection successful' };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`SMTP connection test failed: ${message}`);
      throw new BadRequestException(
        'SMTP connection failed. Verify host, port, TLS settings, and credentials.',
      );
    }
  }
}
