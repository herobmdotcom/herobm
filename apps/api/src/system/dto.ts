import { SALES_ORDER_STATE } from '@herobm/shared';
import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';

export class SystemLogResponseDto {
  @ApiProperty({ description: 'Array of log lines', type: [String] })
  lines!: string[];
}

export class SystemVersionResponseDto {
  @ApiProperty({ description: 'API version number' })
  apiVersion!: string;

  @ApiProperty({ description: 'API build timestamp' })
  apiBuildTime!: string;

  @ApiProperty({ description: 'Node.js version' })
  nodeVersion!: string;

  @ApiProperty({ description: 'OS platform' })
  osPlatform!: string;

  @ApiProperty({ description: 'OS release' })
  osRelease!: string;
}

export class StateMachineDefinitionDto {
  @ApiProperty({ example: 'sales_orders' })
  entity!: string;

  @ApiProperty({
    type: [String],
    example: [
      SALES_ORDER_STATE.DRAFT,
      SALES_ORDER_STATE.QUOTED,
      SALES_ORDER_STATE.CONFIRMED,
    ],
  })
  states!: string[];

  @ApiProperty({
    type: 'object',
    additionalProperties: {
      type: 'array',
      items: { type: 'string' },
    },
    description: 'Map of current state to allowed next states',
  })
  transitions!: Record<string, string[]>;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'number' },
    description:
      'Lifecycle ordinal per state (higher = further along happy path)',
  })
  lifecycle?: Record<string, number>;
}

export class StateMachinesMetaResponseDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: { $ref: getSchemaPath(StateMachineDefinitionDto) },
    description: 'All platform entity state machines keyed by entity name',
  })
  entities!: Record<string, StateMachineDefinitionDto>;
}

export class EntityStateTransitionsResponseDto {
  @ApiProperty({ example: 'sales_orders' })
  entity!: string;

  @ApiProperty({ example: SALES_ORDER_STATE.DRAFT })
  currentState!: string;

  @ApiProperty({
    type: [String],
    example: [SALES_ORDER_STATE.QUOTED, SALES_ORDER_STATE.CANCELLED],
  })
  allowedNextStates!: string[];

  @ApiPropertyOptional({ example: 1 })
  lifecycleOrdinal?: number;

  @ApiProperty({ type: [String], example: [] })
  backTransitions!: string[];
}
