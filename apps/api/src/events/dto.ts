import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { EXTERNAL_EVENT_PATTERN } from '../common/event-types';

export class PublishEventDto {
  @ApiProperty({
    description: "External event type (must match 'external.<name>')",
    example: 'external.crm_lead_captured',
    pattern: '^external\\.[a-z0-9_.-]{1,100}$',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(EXTERNAL_EVENT_PATTERN, {
    message:
      "Event type must start with 'external.' (e.g. external.crm_lead_captured)",
  })
  type!: string;

  @ApiProperty({
    description: 'Human-readable display name for the external event entity',
    required: false,
    example: 'Lead #1042 (Acme Corp)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  entityDisplayName?: string;

  @ApiProperty({ description: 'The payload of the event' })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class PublishEventResponseDto {
  @ApiProperty()
  success!: boolean;

  @ApiProperty({ format: 'uuid' })
  outboxId!: string;
}
