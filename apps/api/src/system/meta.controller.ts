import {
  BACKORDER_LIFECYCLE,
  BACKORDER_STATE,
  BACKORDER_TRANSITIONS,
  CUSTOMER_STATE,
  CUSTOMER_TRANSITIONS,
  getAllowedTransitions,
  GOODS_RECEIVED_LIFECYCLE,
  GOODS_RECEIVED_STATE,
  GOODS_RECEIVED_TRANSITIONS,
  isBackTransition,
  PAYMENT_STATE,
  PAYMENT_TRANSITIONS,
  PRODUCT_STATE,
  PRODUCT_TRANSITIONS,
  PROJECT_LIFECYCLE,
  PROJECT_STATE,
  PROJECT_TASK_LIFECYCLE,
  PROJECT_TASK_STATE,
  PROJECT_TASK_TRANSITIONS,
  PROJECT_TRANSITIONS,
  PURCHASE_DEBIT_NOTE_LIFECYCLE,
  PURCHASE_DEBIT_NOTE_STATE,
  PURCHASE_DEBIT_NOTE_TRANSITIONS,
  PURCHASE_INVOICE_LIFECYCLE,
  PURCHASE_INVOICE_STATE,
  PURCHASE_INVOICE_TRANSITIONS,
  PURCHASE_ORDER_LIFECYCLE,
  PURCHASE_ORDER_STATE,
  PURCHASE_ORDER_TRANSITIONS,
  PURCHASE_RETURN_LIFECYCLE,
  PURCHASE_RETURN_SHIPMENT_LIFECYCLE,
  PURCHASE_RETURN_SHIPMENT_STATE,
  PURCHASE_RETURN_SHIPMENT_TRANSITIONS,
  PURCHASE_RETURN_STATE,
  PURCHASE_RETURN_TRANSITIONS,
  RECONCILIATION_LIFECYCLE,
  RECONCILIATION_STATE,
  RECONCILIATION_TRANSITIONS,
  RETURN_LIFECYCLE,
  RETURN_STATE,
  RETURN_TRANSITIONS,
  SALES_CREDIT_NOTE_LIFECYCLE,
  SALES_CREDIT_NOTE_STATE,
  SALES_CREDIT_NOTE_TRANSITIONS,
  SALES_INVOICE_LIFECYCLE,
  SALES_INVOICE_STATE,
  SALES_INVOICE_TRANSITIONS,
  SALES_ORDER_LIFECYCLE,
  SALES_ORDER_PICK_LIFECYCLE,
  SALES_ORDER_PICK_STATE,
  SALES_ORDER_PICK_TRANSITIONS,
  SALES_ORDER_STATE,
  SALES_ORDER_TRANSITIONS,
  SHIPMENT_LIFECYCLE,
  SHIPMENT_STATE,
  SHIPMENT_TRANSITIONS,
  STOCKTAKE_LIFECYCLE,
  STOCKTAKE_STATE,
  STOCKTAKE_TRANSITIONS,
  SUPPLIER_STATE,
  SUPPLIER_TRANSITIONS,
  TRANSFER_ORDER_PICK_LIFECYCLE,
  TRANSFER_ORDER_PICK_STATE,
  TRANSFER_ORDER_PICK_TRANSITIONS,
  TRANSFER_ORDER_STATE,
  TRANSFER_ORDER_TRANSITIONS,
  WORK_ORDER_PICK_STATE,
  WORK_ORDER_PICK_TRANSITIONS,
  WORK_ORDER_STATE,
  WORK_ORDER_TRANSITIONS,
} from '@herobm/shared';
import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { SkipCasbin } from '../auth/casbin.guard';
import {
  EntityStateTransitionsResponseDto,
  StateMachineDefinitionDto,
  StateMachinesMetaResponseDto,
} from './dto';

interface StateMachineRegistryEntry {
  entity: string;
  statesObj: Record<string, string>;
  transitions: Record<string, string[]>;
  lifecycle?: Record<string, number>;
  aliases?: string[];
}

const STATE_MACHINE_REGISTRY: StateMachineRegistryEntry[] = [
  {
    entity: 'sales_orders',
    statesObj: SALES_ORDER_STATE,
    transitions: SALES_ORDER_TRANSITIONS,
    lifecycle: SALES_ORDER_LIFECYCLE,
    aliases: ['sales_order', 'orders', 'order'],
  },
  {
    entity: 'purchase_orders',
    statesObj: PURCHASE_ORDER_STATE,
    transitions: PURCHASE_ORDER_TRANSITIONS,
    lifecycle: PURCHASE_ORDER_LIFECYCLE,
    aliases: ['purchase_order'],
  },
  {
    entity: 'sales_invoices',
    statesObj: SALES_INVOICE_STATE,
    transitions: SALES_INVOICE_TRANSITIONS,
    lifecycle: SALES_INVOICE_LIFECYCLE,
    aliases: ['sales_invoice'],
  },
  {
    entity: 'purchase_invoices',
    statesObj: PURCHASE_INVOICE_STATE,
    transitions: PURCHASE_INVOICE_TRANSITIONS,
    lifecycle: PURCHASE_INVOICE_LIFECYCLE,
    aliases: ['purchase_invoice'],
  },
  {
    entity: 'shipments',
    statesObj: SHIPMENT_STATE,
    transitions: SHIPMENT_TRANSITIONS,
    lifecycle: SHIPMENT_LIFECYCLE,
    aliases: ['shipment'],
  },
  {
    entity: 'reconciliations',
    statesObj: RECONCILIATION_STATE,
    transitions: RECONCILIATION_TRANSITIONS,
    lifecycle: RECONCILIATION_LIFECYCLE,
    aliases: ['reconciliation'],
  },
  {
    entity: 'stocktakes',
    statesObj: STOCKTAKE_STATE,
    transitions: STOCKTAKE_TRANSITIONS,
    lifecycle: STOCKTAKE_LIFECYCLE,
    aliases: ['stocktake'],
  },
  {
    entity: 'goods_received',
    statesObj: GOODS_RECEIVED_STATE,
    transitions: GOODS_RECEIVED_TRANSITIONS,
    lifecycle: GOODS_RECEIVED_LIFECYCLE,
  },
  {
    entity: 'sales_order_picks',
    statesObj: SALES_ORDER_PICK_STATE,
    transitions: SALES_ORDER_PICK_TRANSITIONS,
    lifecycle: SALES_ORDER_PICK_LIFECYCLE,
    aliases: ['sales_order_pick'],
  },
  {
    entity: 'work_orders',
    statesObj: WORK_ORDER_STATE,
    transitions: WORK_ORDER_TRANSITIONS,
    aliases: ['work_order'],
  },
  {
    entity: 'work_order_picks',
    statesObj: WORK_ORDER_PICK_STATE,
    transitions: WORK_ORDER_PICK_TRANSITIONS,
    aliases: ['work_order_pick'],
  },
  {
    entity: 'transfer_order_picks',
    statesObj: TRANSFER_ORDER_PICK_STATE,
    transitions: TRANSFER_ORDER_PICK_TRANSITIONS,
    lifecycle: TRANSFER_ORDER_PICK_LIFECYCLE,
    aliases: ['transfer_order_pick'],
  },
  {
    entity: 'purchase_returns',
    statesObj: PURCHASE_RETURN_STATE,
    transitions: PURCHASE_RETURN_TRANSITIONS,
    lifecycle: PURCHASE_RETURN_LIFECYCLE,
    aliases: ['purchase_return'],
  },
  {
    entity: 'purchase_return_shipments',
    statesObj: PURCHASE_RETURN_SHIPMENT_STATE,
    transitions: PURCHASE_RETURN_SHIPMENT_TRANSITIONS,
    lifecycle: PURCHASE_RETURN_SHIPMENT_LIFECYCLE,
    aliases: ['purchase_return_shipment'],
  },
  {
    entity: 'purchase_debit_notes',
    statesObj: PURCHASE_DEBIT_NOTE_STATE,
    transitions: PURCHASE_DEBIT_NOTE_TRANSITIONS,
    lifecycle: PURCHASE_DEBIT_NOTE_LIFECYCLE,
    aliases: ['purchase_debit_note'],
  },
  {
    entity: 'returns',
    statesObj: RETURN_STATE,
    transitions: RETURN_TRANSITIONS,
    lifecycle: RETURN_LIFECYCLE,
    aliases: ['return', 'sales_returns', 'sales_return'],
  },
  {
    entity: 'sales_credit_notes',
    statesObj: SALES_CREDIT_NOTE_STATE,
    transitions: SALES_CREDIT_NOTE_TRANSITIONS,
    lifecycle: SALES_CREDIT_NOTE_LIFECYCLE,
    aliases: ['sales_credit_note'],
  },
  {
    entity: 'backorders',
    statesObj: BACKORDER_STATE,
    transitions: BACKORDER_TRANSITIONS,
    lifecycle: BACKORDER_LIFECYCLE,
    aliases: ['backorder'],
  },
  {
    entity: 'transfer_orders',
    statesObj: TRANSFER_ORDER_STATE,
    transitions: TRANSFER_ORDER_TRANSITIONS,
    aliases: ['transfer_order'],
  },
  {
    entity: 'payments',
    statesObj: PAYMENT_STATE,
    transitions: PAYMENT_TRANSITIONS,
    aliases: ['payment'],
  },
  {
    entity: 'customers',
    statesObj: CUSTOMER_STATE,
    transitions: CUSTOMER_TRANSITIONS,
    aliases: ['customer'],
  },
  {
    entity: 'suppliers',
    statesObj: SUPPLIER_STATE,
    transitions: SUPPLIER_TRANSITIONS,
    aliases: ['supplier'],
  },
  {
    entity: 'products',
    statesObj: PRODUCT_STATE,
    transitions: PRODUCT_TRANSITIONS,
    aliases: ['product'],
  },
  {
    entity: 'projects',
    statesObj: PROJECT_STATE,
    transitions: PROJECT_TRANSITIONS,
    lifecycle: PROJECT_LIFECYCLE,
    aliases: ['project'],
  },
  {
    entity: 'project_tasks',
    statesObj: PROJECT_TASK_STATE,
    transitions: PROJECT_TASK_TRANSITIONS,
    lifecycle: PROJECT_TASK_LIFECYCLE,
    aliases: ['project_task'],
  },
];

function normalizeEntityKey(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

function findRegistryEntry(
  rawEntity: string,
): StateMachineRegistryEntry | undefined {
  const key = normalizeEntityKey(rawEntity);
  return STATE_MACHINE_REGISTRY.find(
    (entry) =>
      entry.entity === key || (entry.aliases && entry.aliases.includes(key)),
  );
}

@ApiTags('System')
@ApiExtraModels(StateMachineDefinitionDto)
@Controller('meta')
export class MetaController {
  @Get('state-machines')
  @SkipCasbin()
  @ApiOperation({
    summary: 'List All Entity State Machines',
    description:
      'Returns the authoritative state machine definitions (states, allowed transitions, and lifecycle ordinals) from @herobm/shared.',
  })
  @ApiQuery({
    name: 'entity',
    required: false,
    type: String,
    description:
      'Optional entity name filter (e.g. sales_orders or sales-orders)',
  })
  @ApiOkResponse({ type: StateMachinesMetaResponseDto })
  getStateMachines(
    @Query('entity') entity?: string,
  ): StateMachinesMetaResponseDto {
    if (entity) {
      const entry = findRegistryEntry(entity);
      if (!entry) {
        throw new NotFoundException({
          code: 'UNKNOWN_STATE_MACHINE_ENTITY',
          message: `No state machine defined for entity '${entity}'.`,
          hint: `Available entities: ${STATE_MACHINE_REGISTRY.map((e) => e.entity).join(', ')}`,
        });
      }
      return {
        entities: {
          [entry.entity]: {
            entity: entry.entity,
            states: Object.values(entry.statesObj),
            transitions: entry.transitions,
            ...(entry.lifecycle ? { lifecycle: entry.lifecycle } : {}),
          },
        },
      };
    }

    const entities: Record<string, StateMachineDefinitionDto> = {};
    for (const entry of STATE_MACHINE_REGISTRY) {
      entities[entry.entity] = {
        entity: entry.entity,
        states: Object.values(entry.statesObj),
        transitions: entry.transitions,
        ...(entry.lifecycle ? { lifecycle: entry.lifecycle } : {}),
      };
    }

    return { entities };
  }

  @Get('state-machines/:entity/:currentState')
  @SkipCasbin()
  @ApiOperation({
    summary: 'Get Allowed State Transitions for Entity State',
    description:
      'Returns the allowed next states, lifecycle ordinal, and backward-transition flags for a specific entity and current state.',
  })
  @ApiOkResponse({ type: EntityStateTransitionsResponseDto })
  getAllowedEntityTransitions(
    @Param('entity') entity: string,
    @Param('currentState') currentState: string,
  ): EntityStateTransitionsResponseDto {
    const entry = findRegistryEntry(entity);
    if (!entry) {
      throw new NotFoundException({
        code: 'UNKNOWN_STATE_MACHINE_ENTITY',
        message: `No state machine defined for entity '${entity}'.`,
        hint: `Available entities: ${STATE_MACHINE_REGISTRY.map((e) => e.entity).join(', ')}`,
      });
    }

    const validStates = Object.keys(entry.transitions);
    if (!validStates.includes(currentState)) {
      throw new NotFoundException({
        code: 'UNKNOWN_STATE',
        message: `State '${currentState}' is not valid for entity '${entry.entity}'.`,
        hint: `Valid states: ${validStates.join(', ')}`,
      });
    }

    const allowedNextStates = getAllowedTransitions(
      entry.transitions,
      currentState,
    );
    const lifecycleOrdinal = entry.lifecycle?.[currentState];
    const backTransitions = entry.lifecycle
      ? allowedNextStates.filter((nextState) =>
          isBackTransition(entry.lifecycle!, currentState, nextState),
        )
      : [];

    return {
      entity: entry.entity,
      currentState,
      allowedNextStates,
      ...(lifecycleOrdinal !== undefined ? { lifecycleOrdinal } : {}),
      backTransitions,
    };
  }
}
