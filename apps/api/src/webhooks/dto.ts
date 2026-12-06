import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BasePaginationQuery } from '../common/pagination.dto';

export class CreateWebhookDto {
  @ApiProperty({ example: 'https://api.example.com/webhooks/herobm' })
  @IsUrl({
    require_tld: false,
    protocols: ['http', 'https'],
    require_protocol: true,
  })
  @IsNotEmpty()
  targetUrl!: string;

  @ApiProperty({
    type: [String],
    example: ['sales_order.*', 'payment.payment_allocated'],
  })
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  eventTypes!: string[];

  @ApiPropertyOptional({
    maxLength: 500,
    example: 'Production ERP order sync listener',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class UpdateWebhookDto {
  @ApiProperty({
    required: false,
    example: 'https://api.example.com/webhooks/herobm',
  })
  @IsOptional()
  @IsUrl({
    require_tld: false,
    protocols: ['http', 'https'],
    require_protocol: true,
  })
  targetUrl?: string;

  @ApiProperty({
    type: [String],
    required: false,
    example: ['sales_order.*', 'payment.payment_allocated'],
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  eventTypes?: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    maxLength: 500,
    example: 'Updated webhook description',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class WebhookResponseDto {
  @ApiProperty({ format: 'uuid' })
  webhookId!: string;

  @ApiProperty()
  targetUrl!: string;

  @ApiProperty({ type: [String] })
  eventTypes!: string[];

  @ApiProperty({ type: String, nullable: true })
  secretKey!: string | null;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true })
  previousSecretExpiresAt!: Date | null;

  @ApiProperty({ format: 'date-time', nullable: true })
  createdOn!: Date | null;
}

export { SuccessResponseDto } from '../common/dto/success-response.dto';

export class TestWebhookDto {
  @ApiPropertyOptional({
    example: 'webhook.test',
    description: 'Optional event type override (defaults to webhook.test)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  eventType?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Optional custom JSON payload for the test ping',
  })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}

export class TestWebhookResponseDto {
  @ApiProperty({ format: 'uuid' })
  deliveryId!: string;

  @ApiProperty({ enum: ['succeeded', 'failed'] })
  status!: 'succeeded' | 'failed';

  @ApiProperty({ type: Number, nullable: true })
  httpStatus!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  latencyMs!: number | null;

  @ApiProperty({ type: String, nullable: true })
  responseSnippet!: string | null;

  @ApiProperty({ type: String, nullable: true })
  error!: string | null;
}

export class RotateWebhookSecretDto {
  @ApiPropertyOptional({
    minimum: 0,
    maximum: 168,
    default: 24,
    description:
      'Grace period in hours during which both old and new secrets are signed (0–168h, default 24h)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(168)
  graceHours?: number;
}

export class RotateWebhookSecretResponseDto {
  @ApiProperty({ format: 'uuid' })
  webhookId!: string;

  @ApiProperty()
  secretKey!: string;

  @ApiProperty({ format: 'date-time', nullable: true })
  previousSecretExpiresAt!: Date | null;
}

export class WebhookDeliveryResponseDto {
  @ApiProperty({ format: 'uuid' })
  deliveryId!: string;

  @ApiProperty({ format: 'uuid', nullable: true })
  outboxId!: string | null;

  @ApiProperty({ format: 'uuid' })
  webhookId!: string;

  @ApiProperty()
  eventType!: string;

  @ApiProperty({ enum: ['pending', 'succeeded', 'failed', 'dead_letter'] })
  status!: 'pending' | 'succeeded' | 'failed' | 'dead_letter';

  @ApiProperty()
  attemptCount!: number;

  @ApiProperty({ type: Number, nullable: true })
  httpStatus!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  latencyMs!: number | null;

  @ApiProperty({ type: String, nullable: true })
  responseSnippet!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true })
  deliveredAt!: Date | null;

  @ApiProperty({ format: 'date-time' })
  createdOn!: Date;
}

export class WebhookDeliveriesQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({
    enum: ['pending', 'succeeded', 'failed', 'dead_letter'],
    description: 'Filter deliveries by delivery status',
  })
  @IsOptional()
  @IsIn(['pending', 'succeeded', 'failed', 'dead_letter'])
  status?: 'pending' | 'succeeded' | 'failed' | 'dead_letter';
}

export class ReplayWebhookDeliveryDto {
  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Optional operator reason for replaying this delivery',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReplayWebhookDeliveryResponseDto {
  @ApiProperty({ format: 'uuid' })
  deliveryId!: string;

  @ApiProperty({ enum: ['pending'] })
  status!: 'pending';
}

export class RetryOutboxEventDto {
  @ApiPropertyOptional({
    maxLength: 500,
    description: 'Optional operator reason for retrying this outbox event',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RetryOutboxEventResponseDto {
  @ApiProperty()
  success!: boolean;

  @ApiProperty({ format: 'uuid' })
  outboxId!: string;
}
