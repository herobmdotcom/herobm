import { SALES_ORDER_STATE, SALES_ORDER_TRANSITIONS } from '@herobm/shared';
import {
  CallHandler,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { TransitionsIncludeInterceptor } from '../common/interceptors/transitions-include.interceptor';
import { MetaController } from './meta.controller';

describe('MetaController & TransitionsIncludeInterceptor', () => {
  let controller: MetaController;

  beforeEach(() => {
    controller = new MetaController();
  });

  it('returns all shared state machines from @herobm/shared', () => {
    const res = controller.getStateMachines();
    expect(res.entities).toBeDefined();
    expect(res.entities.sales_orders).toEqual(
      expect.objectContaining({
        entity: 'sales_orders',
        states: Object.values(SALES_ORDER_STATE),
        transitions: SALES_ORDER_TRANSITIONS,
      }),
    );
    expect(res.entities.purchase_orders).toBeDefined();
    expect(res.entities.work_orders).toBeDefined();
    expect(res.entities.projects).toBeDefined();
  });

  it('filters by entity alias (e.g. kebab-case sales-orders)', () => {
    const res = controller.getStateMachines('sales-orders');
    expect(Object.keys(res.entities)).toEqual(['sales_orders']);
  });

  it('returns allowed next states, lifecycle ordinal, and backTransitions for entity state', () => {
    const res = controller.getAllowedEntityTransitions(
      'sales-orders',
      SALES_ORDER_STATE.CONFIRMED,
    );
    expect(res.entity).toBe('sales_orders');
    expect(res.currentState).toBe('confirmed');
    expect(res.allowedNextStates).toEqual(
      SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.CONFIRMED],
    );
    expect(res.lifecycleOrdinal).toBe(3);
    expect(res.backTransitions).toEqual(['quoted']);
  });

  it('throws NotFoundException for unknown entity or state', () => {
    expect(() => controller.getStateMachines('nonexistent_entity')).toThrow(
      NotFoundException,
    );
    expect(() =>
      controller.getAllowedEntityTransitions('sales_orders', 'bogus_state'),
    ).toThrow(NotFoundException);
  });

  it('TransitionsIncludeInterceptor attaches _transitions when ?include=_transitions is passed on GET', async () => {
    const interceptor = new TransitionsIncludeInterceptor();
    const ctx = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          originalUrl: '/api/sales-orders/so-1?include=_transitions',
          query: { include: '_transitions' },
        }),
      }),
    } as unknown as ExecutionContext;
    const next: CallHandler = {
      handle: () =>
        of({ salesOrderId: 'so-1', stateCode: SALES_ORDER_STATE.DRAFT }),
    };

    const res = await lastValueFrom(interceptor.intercept(ctx, next));
    expect(res).toEqual({
      salesOrderId: 'so-1',
      stateCode: SALES_ORDER_STATE.DRAFT,
      _transitions: SALES_ORDER_TRANSITIONS[SALES_ORDER_STATE.DRAFT],
    });
  });
});
