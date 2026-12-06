import { emitEvent } from './emit-event';
import { EntityType, EventType, OUTBOX_EVENT_TYPES } from './event-types';

// ---------------------------------------------------------------------------
// Mock DB transaction — tracks all insert calls for assertion
// ---------------------------------------------------------------------------

interface InsertCall {
  table: any;
  values: any;
}

function createMockTx() {
  const calls: InsertCall[] = [];

  const tx = {
    insert: (table: any) => ({
      values: (vals: any) => {
        calls.push({ table, values: vals });
        return Promise.resolve();
      },
    }),
  } as any;

  return { tx, calls };
}

function createFailingTx(failOnTable?: unknown) {
  const tx = {
    insert: (table: unknown) => ({
      values: (_vals: unknown) => {
        if (!failOnTable || table === failOnTable) {
          return Promise.reject(new Error('DB_INSERT_FAILED'));
        }
        return Promise.resolve();
      },
    }),
  };

  return tx;
}

// ---------------------------------------------------------------------------
// Import tables for assertion matching
// ---------------------------------------------------------------------------

import {
  financialEvents,
  masterDataEvents,
  outbox,
  procurementEvents,
  salesEvents,
  warehouseEvents,
} from '@herobm/db-schema';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('emitEvent', () => {
  // ── 1. Routing correctness ────────────────────────────────────────────

  describe('routing correctness', () => {
    it('should route sales_order events to salesEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.SALES_ORDER,
        entityId: 'so-001',
        eventType: EventType.CREATED,
        entityDisplayName: 'Test Entity',
        payload: { orderNumber: 'ORD-001' },
        actor: 'admin',
      });

      expect(calls[0].table).toBe(salesEvents);
      expect(calls[0].values).toMatchObject({
        entityType: EntityType.SALES_ORDER,
        entityId: 'so-001',
        eventType: 'created',
        entityDisplayName: 'Test Entity',
        payload: { orderNumber: 'ORD-001' },
        actor: 'admin',
      });
    });

    it('should route purchase_order events to procurementEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.PURCHASE_ORDER,
        entityId: 'po-001',
        eventType: EventType.CREATED,
        entityDisplayName: 'Test Entity',
        payload: { receptionId: 'r-001' },
        actor: 'warehouse',
      });

      expect(calls[0].table).toBe(procurementEvents);
      expect(calls[0].values.entityId).toBe('po-001');
    });

    it('should route product events to masterDataEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.PRODUCT,
        entityId: 'prod-001',
        eventType: EventType.CREATED,
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      expect(calls[0].table).toBe(masterDataEvents);
      expect(calls[0].values.entityId).toBe('prod-001');
    });

    it('should route customer events to masterDataEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.CUSTOMER,
        entityId: 'acc-001',
        eventType: EventType.UPDATED,
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      expect(calls[0].table).toBe(masterDataEvents);
      expect(calls[0].values.entityId).toBe('acc-001');
    });

    it('should route supplier events to masterDataEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.SUPPLIER,
        entityId: 'sup-001',
        eventType: EventType.ARCHIVED,
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      expect(calls[0].table).toBe(masterDataEvents);
      expect(calls[0].values.entityId).toBe('sup-001');
    });

    it('should route product_supplier events to masterDataEvents', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.PRODUCT_SUPPLIER,
        entityId: 'ps-001',
        eventType: EventType.LINKED,
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      expect(calls[0].table).toBe(masterDataEvents);
      expect(calls[0].values.entityId).toBe('ps-001');
    });

    it('should route goods_received events to warehouseEvents', async () => {
      const { tx, calls } = createMockTx();
      // @sync-ignore
      await emitEvent(tx, {
        entityType: EntityType.GOODS_RECEIVED,
        entityId: 'gr-001',
        eventType: EventType.RECEIPT_CREATED,
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      expect(calls[0].table).toBe(warehouseEvents);
      expect(calls[0].values.entityId).toBe('gr-001');
    });
  });

  // ── 2. System events routing ──────────────────────────────────────────

  describe('system events routing', () => {
    it('should route system events to financialEvents for gl_posted', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.SYSTEM,
        entityId: 'je-001',
        eventType: EventType.GL_POSTED,
        entityDisplayName: 'Test Entity',
        payload: { entryNumber: 'JE-001' },
        actor: 'system',
      });

      expect(calls[0].table).toBe(financialEvents);
      expect(calls[0].values.entityType).toBe('system');
      expect(calls[0].values.entityId).toBe('je-001');
      expect(calls[0].values.eventType).toBe('gl_posted');
    });
  });

  // ── 3. Outbox gating ─────────────────────────────────────────────────

  describe('outbox gating', () => {
    it('should write to BOTH audit table AND outbox for integration events', async () => {
      const { tx, calls } = createMockTx();
      await emitEvent(tx, {
        entityType: EntityType.SALES_ORDER,
        entityId: 'so-001',
        eventType: EventType.CREATED,
        entityDisplayName: 'Test Entity',
        payload: { orderNumber: 'ORD-001' },
        actor: 'admin',
      });

      // Two inserts: audit + outbox
      expect(calls).toHaveLength(2);
      expect(calls[0].table).toBe(salesEvents);
      expect(calls[1].table).toBe(outbox);
      expect(calls[1].values).toMatchObject({
        entityType: 'sales_order',
        entityId: 'so-001',
        eventType: 'sales_order.created',
        entityDisplayName: 'Test Entity',
        payload: { orderNumber: 'ORD-001' },
      });
    });

    it('should write to audit table ONLY for non-integration events', async () => {
      const { tx, calls } = createMockTx();
      // @sync-ignore
      await emitEvent(tx, {
        entityType: EntityType.SALES_ORDER,
        entityId: 'so-001',
        eventType: 'internal_audit_only',
        entityDisplayName: 'Test Entity',
        payload: {},
        actor: 'admin',
      });

      // Only one insert: audit
      expect(calls).toHaveLength(1);
      expect(calls[0].table).toBe(salesEvents);
    });

    it('should enqueue shipment.shipment_created for both EntityType.SHIPMENT + CREATED and SHIPMENT_CREATED', async () => {
      const created = createMockTx();
      await emitEvent(created.tx, {
        entityType: EntityType.SHIPMENT,
        entityId: 'ship-001',
        eventType: EventType.CREATED,
        entityDisplayName: 'SHP-001',
        payload: { shipmentNumber: 'SHP-001' },
        actor: 'warehouse',
      });

      expect(created.calls).toHaveLength(2);
      expect(created.calls[0].table).toBe(warehouseEvents);
      expect(created.calls[1].table).toBe(outbox);
      expect(created.calls[1].values).toMatchObject({
        entityType: 'shipment',
        entityId: 'ship-001',
        eventType: 'shipment.shipment_created',
      });

      const explicit = createMockTx();
      await emitEvent(explicit.tx, {
        entityType: EntityType.SHIPMENT,
        entityId: 'ship-002',
        eventType: EventType.SHIPMENT_CREATED,
        entityDisplayName: 'SHP-002',
        payload: { shipmentNumber: 'SHP-002' },
        actor: 'warehouse',
      });

      expect(explicit.calls).toHaveLength(2);
      expect(explicit.calls[1].table).toBe(outbox);
      expect(explicit.calls[1].values).toMatchObject({
        entityType: 'shipment',
        entityId: 'ship-002',
        eventType: 'shipment.shipment_created',
      });
    });

    it('should have consistent gating for all declared integration event types', () => {
      // Sanity check: all OUTBOX_EVENT_TYPES should be fully qualified entity.action strings
      for (const outboxType of OUTBOX_EVENT_TYPES) {
        expect(outboxType).toMatch(/^[a-z_]+\.[a-z_]+$/);
      }
    });
  });

  // ── 4. Failure propagation (CRITICAL) ─────────────────────────────────

  describe('failure propagation', () => {
    it('should NOT swallow audit insert errors — they must propagate', async () => {
      const tx = createFailingTx(salesEvents);

      await expect(
        emitEvent(tx, {
          entityType: EntityType.SALES_ORDER,
          entityId: 'so-001',
          eventType: EventType.CREATED,
          entityDisplayName: 'Test Entity',
          payload: {},
          actor: 'admin',
        }),
      ).rejects.toThrow('DB_INSERT_FAILED');
    });

    it('should NOT swallow outbox insert errors — they must propagate', async () => {
      const tx = createFailingTx(outbox);

      await expect(
        emitEvent(tx, {
          entityType: EntityType.SALES_ORDER,
          entityId: 'so-001',
          eventType: EventType.CREATED, // in OUTBOX_EVENT_TYPES
          entityDisplayName: 'Test Entity',
          payload: {},
          actor: 'admin',
        }),
      ).rejects.toThrow('DB_INSERT_FAILED');
    });

    it('should NOT swallow system events insert errors', async () => {
      const tx = createFailingTx(financialEvents);

      await expect(
        emitEvent(tx, {
          entityType: EntityType.SYSTEM,
          entityId: 'je-001',
          eventType: EventType.GL_POSTED,
          entityDisplayName: 'Test Entity',
          payload: {},
          actor: 'system',
        }),
      ).rejects.toThrow('DB_INSERT_FAILED');
    });
  });

  // ── 5. Unknown aggregate type ─────────────────────────────────────────

  describe('unknown aggregate type', () => {
    it('should throw a clear error for unrecognized aggregate types', async () => {
      const { tx } = createMockTx();

      await expect(
        // @sync-ignore
        emitEvent(tx, {
          // @ts-expect-error -- deliberately triggering error case
          entityType: 'unknown_entity',
          entityId: 'id-001',
          eventType: EventType.CREATED,
          entityDisplayName: 'Test Entity',
          payload: {},
        }),
      ).rejects.toThrow("emitEvent: unknown entityType 'unknown_entity'");
    });
  });
});
