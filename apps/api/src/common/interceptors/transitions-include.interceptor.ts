import {
  BACKORDER_TRANSITIONS,
  CUSTOMER_TRANSITIONS,
  getAllowedTransitions,
  GOODS_RECEIVED_TRANSITIONS,
  PAYMENT_TRANSITIONS,
  PRODUCT_TRANSITIONS,
  PROJECT_TRANSITIONS,
  PURCHASE_DEBIT_NOTE_TRANSITIONS,
  PURCHASE_INVOICE_TRANSITIONS,
  PURCHASE_ORDER_TRANSITIONS,
  PURCHASE_RETURN_TRANSITIONS,
  RECONCILIATION_TRANSITIONS,
  RETURN_TRANSITIONS,
  SALES_CREDIT_NOTE_TRANSITIONS,
  SALES_INVOICE_TRANSITIONS,
  SALES_ORDER_TRANSITIONS,
  SHIPMENT_TRANSITIONS,
  STOCKTAKE_TRANSITIONS,
  SUPPLIER_TRANSITIONS,
  TRANSFER_ORDER_TRANSITIONS,
  WORK_ORDER_TRANSITIONS,
} from '@herobm/shared';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

const ROUTE_TRANSITION_ENTRIES: Array<{
  prefix: string;
  transitions: Record<string, string[]>;
}> = [
  { prefix: '/api/sales-orders', transitions: SALES_ORDER_TRANSITIONS },
  { prefix: '/api/orders', transitions: SALES_ORDER_TRANSITIONS },
  { prefix: '/api/purchase-orders', transitions: PURCHASE_ORDER_TRANSITIONS },
  { prefix: '/api/sales-invoices', transitions: SALES_INVOICE_TRANSITIONS },
  {
    prefix: '/api/purchase-invoices',
    transitions: PURCHASE_INVOICE_TRANSITIONS,
  },
  { prefix: '/api/shipments', transitions: SHIPMENT_TRANSITIONS },
  { prefix: '/api/reconciliations', transitions: RECONCILIATION_TRANSITIONS },
  { prefix: '/api/stocktakes', transitions: STOCKTAKE_TRANSITIONS },
  { prefix: '/api/goods-received', transitions: GOODS_RECEIVED_TRANSITIONS },
  { prefix: '/api/work-orders', transitions: WORK_ORDER_TRANSITIONS },
  { prefix: '/api/purchase-returns', transitions: PURCHASE_RETURN_TRANSITIONS },
  {
    prefix: '/api/purchase-debit-notes',
    transitions: PURCHASE_DEBIT_NOTE_TRANSITIONS,
  },
  { prefix: '/api/returns', transitions: RETURN_TRANSITIONS },
  {
    prefix: '/api/sales-credit-notes',
    transitions: SALES_CREDIT_NOTE_TRANSITIONS,
  },
  { prefix: '/api/backorders', transitions: BACKORDER_TRANSITIONS },
  { prefix: '/api/transfer-orders', transitions: TRANSFER_ORDER_TRANSITIONS },
  { prefix: '/api/payments', transitions: PAYMENT_TRANSITIONS },
  { prefix: '/api/customers', transitions: CUSTOMER_TRANSITIONS },
  { prefix: '/api/suppliers', transitions: SUPPLIER_TRANSITIONS },
  { prefix: '/api/products', transitions: PRODUCT_TRANSITIONS },
  { prefix: '/api/projects', transitions: PROJECT_TRANSITIONS },
];

function resolveTransitionMap(
  requestPath: string,
): Record<string, string[]> | undefined {
  const normalized = requestPath.split('?')[0];
  return ROUTE_TRANSITION_ENTRIES.find(
    (entry) =>
      normalized === entry.prefix || normalized.startsWith(`${entry.prefix}/`),
  )?.transitions;
}

function attachTransitions(
  record: unknown,
  transitionsMap: Record<string, string[]>,
): unknown {
  if (
    record === null ||
    record === undefined ||
    typeof record !== 'object' ||
    record instanceof Date ||
    record instanceof StreamableFile ||
    Buffer.isBuffer(record)
  ) {
    return record;
  }

  if (Array.isArray(record)) {
    return record.map((item) => attachTransitions(item, transitionsMap));
  }

  const obj = record as Record<string, unknown>;
  if ('data' in obj && Array.isArray(obj.data)) {
    return {
      ...obj,
      data: obj.data.map((item) => attachTransitions(item, transitionsMap)),
    };
  }

  const currentState = obj.stateCode;
  if (typeof currentState === 'string') {
    return {
      ...obj,
      _transitions: getAllowedTransitions(transitionsMap, currentState),
    };
  }

  return record;
}

/**
 * Opt-in GET `?include=_transitions` interceptor.
 * Attaches `_transitions: string[]` derived from @herobm/shared transition maps
 * whenever a record carries `stateCode`.
 */
@Injectable()
export class TransitionsIncludeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      method?: string;
      originalUrl?: string;
      url?: string;
      path?: string;
      query?: Record<string, unknown>;
    }>();

    if (request?.method && request.method.toUpperCase() !== 'GET') {
      return next.handle();
    }

    const rawInclude = request?.query?.include;
    if (!rawInclude || typeof rawInclude !== 'string') {
      return next.handle();
    }

    const includes = rawInclude
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!includes.includes('_transitions')) {
      return next.handle();
    }

    const path = request.originalUrl || request.url || request.path || '';
    const transitionsMap = resolveTransitionMap(path);
    if (!transitionsMap) {
      return next.handle();
    }

    return next
      .handle()
      .pipe(map((data) => attachTransitions(data, transitionsMap)));
  }
}
