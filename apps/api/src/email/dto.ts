import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { BasePaginationQuery } from '../common/pagination.dto';

export class EmailListQueryDto extends BasePaginationQuery {
  @ApiPropertyOptional({ description: 'Filter by linked entity type' })
  @IsOptional()
  @IsString()
  entityType?: string;

  @ApiPropertyOptional({ description: 'Filter by linked entity ID' })
  @IsOptional()
  @IsString()
  entityId?: string;

  @ApiPropertyOptional({
    enum: ['pending', 'sending', 'sent', 'failed', 'dismissed'],
    description: 'Filter by outbox delivery status',
  })
  @IsOptional()
  @IsIn(['pending', 'sending', 'sent', 'failed', 'dismissed'])
  status?: 'pending' | 'sending' | 'sent' | 'failed' | 'dismissed';
}

export class EmailAttachmentMetadataDto {
  @ApiPropertyOptional()
  filename?: string;

  @ApiPropertyOptional()
  contentType?: string;
}

export class EmailOutboxItemDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  entityType?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  entityId?: string | null;

  @ApiProperty()
  toAddress!: string;

  @ApiProperty()
  subject!: string;

  @ApiProperty({ enum: ['pending', 'sending', 'sent', 'failed', 'dismissed'] })
  status!: string;

  @ApiProperty()
  retries!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  lastError?: string | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  nextRetryAt?: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  processedAt?: Date | null;

  @ApiPropertyOptional({
    type: () => [EmailAttachmentMetadataDto],
    nullable: true,
  })
  attachments?: EmailAttachmentMetadataDto[] | null;
}
