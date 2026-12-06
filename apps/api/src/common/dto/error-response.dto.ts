import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class FieldErrorDto {
  @ApiProperty({
    example: 'lines.0.quantity',
    description: 'Dot-path to the invalid field in the request payload.',
  })
  field!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { min: 'quantity must not be less than 1' },
    description: 'Validation constraints failed on this field.',
  })
  constraints!: Record<string, string>;

  @ApiProperty({
    type: [String],
    example: ['quantity must not be less than 1'],
    description: 'Human-readable validation messages for this field.',
  })
  messages!: string[];
}

export class ErrorResponseDto {
  @ApiProperty({ example: 400 })
  statusCode!: number;

  @ApiProperty({
    example: 'VALIDATION_ERROR',
    description: 'Machine-readable error code.',
  })
  errorCode!: string;

  @ApiProperty({
    example: 'quantity must not be less than 1',
    description: 'Normalized single-string human-readable error message.',
  })
  message!: string;

  @ApiPropertyOptional({
    type: [FieldErrorDto],
    description: 'Structured per-field validation errors when applicable.',
  })
  fieldErrors?: FieldErrorDto[];

  @ApiPropertyOptional({
    example: 'Re-fetch the latest resource and retry with updated If-Match.',
    description: 'Optional actionable recovery hint for callers and AI agents.',
  })
  hint?: string;

  @ApiProperty({
    example: 'req_550e8400-e29b-41d4-a716-446655440000',
    description: 'Request correlation ID (matches X-Request-Id header).',
  })
  requestId!: string;

  @ApiProperty({ example: '2026-11-29T20:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ example: '/api/sales-orders' })
  path!: string;
}
