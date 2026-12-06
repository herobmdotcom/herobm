import {
  EXTERNAL_EVENT_PATTERN,
  OUTBOX_ENTITY_PREFIXES,
  OUTBOX_EVENT_TYPES,
  WEBHOOK_CANONICAL_TO_LEGACY,
  WEBHOOK_EVENT_ALIASES,
  WEBHOOK_LEGACY_TO_CANONICAL,
  canonicalizeWebhookEventName,
  getMatchingWebhookPatternsForEvent,
  isValidWebhookEventPattern,
  matchesWebhookEventPattern,
  resolveWebhookEventAliases,
} from './event-types';

describe('webhook event pattern helpers', () => {
  it('includes api_key.updated, lifecycle invoice/email events, and goods_received in registries', () => {
    expect(OUTBOX_EVENT_TYPES.has('api_key.updated')).toBe(true);
    expect(OUTBOX_EVENT_TYPES.has('sales_invoice.created')).toBe(true);
    expect(OUTBOX_EVENT_TYPES.has('purchase_invoice.created')).toBe(true);
    expect(OUTBOX_EVENT_TYPES.has('email.sent')).toBe(true);
    expect(OUTBOX_EVENT_TYPES.has('email.failed')).toBe(true);
    expect(OUTBOX_ENTITY_PREFIXES.has('api_key')).toBe(true);
    expect(OUTBOX_ENTITY_PREFIXES.has('sales_order')).toBe(true);
    expect(OUTBOX_ENTITY_PREFIXES.has('shipment')).toBe(true);
    expect(OUTBOX_ENTITY_PREFIXES.has('goods_received')).toBe(true);
    expect(OUTBOX_ENTITY_PREFIXES.has('order')).toBe(false);
  });

  describe('WEBHOOK_EVENT_ALIASES & canonicalization helpers', () => {
    it('maintains bidirectional canonical <-> legacy mappings for all 16 pairs', () => {
      const pairs = Object.entries(WEBHOOK_CANONICAL_TO_LEGACY);
      expect(pairs).toHaveLength(16);

      for (const [canonical, legacy] of pairs) {
        expect(WEBHOOK_EVENT_ALIASES[canonical]).toBe(legacy);
        expect(WEBHOOK_EVENT_ALIASES[legacy]).toBe(canonical);
        expect(WEBHOOK_LEGACY_TO_CANONICAL[legacy]).toBe(canonical);
        expect(canonicalizeWebhookEventName(legacy)).toBe(canonical);
        expect(canonicalizeWebhookEventName(canonical)).toBe(canonical);
        expect(resolveWebhookEventAliases(canonical)).toEqual([canonical, legacy]);
        expect(resolveWebhookEventAliases(legacy)).toEqual([legacy, canonical]);
      }

      expect(canonicalizeWebhookEventName('sales_order.created')).toBe('sales_order.created');
      expect(resolveWebhookEventAliases('sales_order.created')).toEqual(['sales_order.created']);
      expect(resolveWebhookEventAliases('')).toEqual([]);
    });
  });

  describe('isValidWebhookEventPattern', () => {
    it('accepts global wildcard, exact outbox events, canonical aliases, entity wildcards, and external events', () => {
      expect(isValidWebhookEventPattern('*')).toBe(true);
      expect(isValidWebhookEventPattern('sales_order.created')).toBe(true);
      expect(isValidWebhookEventPattern('sales_invoice.created')).toBe(true);
      expect(isValidWebhookEventPattern('purchase_invoice.created')).toBe(true);
      expect(isValidWebhookEventPattern('email.sent')).toBe(true);
      expect(isValidWebhookEventPattern('email.failed')).toBe(true);
      expect(isValidWebhookEventPattern('payment.payment_allocated')).toBe(true);
      expect(isValidWebhookEventPattern('payment.allocated')).toBe(true);
      expect(isValidWebhookEventPattern('payment.cancelled')).toBe(true);
      expect(isValidWebhookEventPattern('api_key.updated')).toBe(true);
      expect(isValidWebhookEventPattern('shipment.shipment_created')).toBe(true);
      expect(isValidWebhookEventPattern('shipment.created')).toBe(true);
      expect(isValidWebhookEventPattern('goods_received.created')).toBe(true);
      expect(isValidWebhookEventPattern('goods_received.*')).toBe(true);
      expect(isValidWebhookEventPattern('sales_order.invoiced')).toBe(true);
      expect(isValidWebhookEventPattern('supplier.expiry_added')).toBe(true);
      expect(isValidWebhookEventPattern('work_order_pick.cancelled')).toBe(true);
      expect(isValidWebhookEventPattern('sales_order.*')).toBe(true);
      expect(isValidWebhookEventPattern('external.*')).toBe(true);
      expect(isValidWebhookEventPattern('external.crm_lead_captured')).toBe(true);
      expect(isValidWebhookEventPattern('external.sync-v1.completed')).toBe(true);
    });

    it('rejects unknown events, invalid wildcards, malformed external names, and whitespace', () => {
      expect(isValidWebhookEventPattern('')).toBe(false);
      expect(isValidWebhookEventPattern('   ')).toBe(false);
      expect(isValidWebhookEventPattern(' sales_order.created')).toBe(false);
      expect(isValidWebhookEventPattern('order.created')).toBe(false);
      expect(isValidWebhookEventPattern('payment.unknown_action')).toBe(false);
      expect(isValidWebhookEventPattern('sales_invoiced')).toBe(false);
      expect(isValidWebhookEventPattern('unknown.*')).toBe(false);
      expect(isValidWebhookEventPattern('sales_order.created.*')).toBe(false);
      expect(isValidWebhookEventPattern('.*')).toBe(false);
      expect(isValidWebhookEventPattern('external.')).toBe(false);
      expect(isValidWebhookEventPattern('external.invalid space')).toBe(false);
      expect(EXTERNAL_EVENT_PATTERN.test('external.ok_1')).toBe(true);
    });
  });

  describe('matchesWebhookEventPattern', () => {
    it('matches global wildcard, exact events, canonical <-> legacy aliases, and entity wildcards accurately', () => {
      expect(matchesWebhookEventPattern('*', 'sales_order.created')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.created', 'sales_order.created')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.created', 'sales_order.updated')).toBe(false);
      expect(matchesWebhookEventPattern('sales_order.*', 'sales_order.created')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.*', 'sales_order.status_changed')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.*', 'purchase_order.created')).toBe(false);
      expect(matchesWebhookEventPattern('sales_order.*', 'sales_order_line.created')).toBe(false);
      expect(matchesWebhookEventPattern('external.*', 'external.crm_lead_captured')).toBe(true);
      expect(matchesWebhookEventPattern('', 'sales_order.created')).toBe(false);
      expect(matchesWebhookEventPattern('*', '')).toBe(false);

      // Bidirectional alias matching
      expect(matchesWebhookEventPattern('payment.allocated', 'payment.payment_allocated')).toBe(true);
      expect(matchesWebhookEventPattern('payment.payment_allocated', 'payment.allocated')).toBe(true);
      expect(matchesWebhookEventPattern('payment.*', 'payment.allocated')).toBe(true);
      expect(matchesWebhookEventPattern('shipment.created', 'shipment.shipment_created')).toBe(true);
      expect(matchesWebhookEventPattern('shipment.*', 'shipment.created')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.invoiced', 'sales_order.sales_invoiced')).toBe(true);
      expect(matchesWebhookEventPattern('sales_order.*', 'sales_order.invoiced')).toBe(true);
      expect(matchesWebhookEventPattern('supplier.expiry_added', 'supplier.added_expiry')).toBe(true);
      expect(matchesWebhookEventPattern('supplier.*', 'supplier.expiry_updated')).toBe(true);
      expect(matchesWebhookEventPattern('work_order_pick.cancelled', 'work_order_pick.pick_cancelled')).toBe(true);
      expect(matchesWebhookEventPattern('work_order_pick.*', 'work_order_pick.cancelled')).toBe(true);
      expect(matchesWebhookEventPattern('goods_received.created', 'warehouse.receipt_created')).toBe(true);
      expect(matchesWebhookEventPattern('warehouse.receipt_created', 'goods_received.created')).toBe(true);
      expect(matchesWebhookEventPattern('goods_received.*', 'warehouse.receipt_matched')).toBe(true);
      expect(matchesWebhookEventPattern('warehouse.*', 'goods_received.status_changed')).toBe(true);
      expect(matchesWebhookEventPattern('goods_received.*', 'warehouse.shipment_dispatched')).toBe(false);
    });
  });

  describe('getMatchingWebhookPatternsForEvent', () => {
    it('returns wildcard, exact event, and entity wildcard in deduplicated order', () => {
      expect(getMatchingWebhookPatternsForEvent('sales_order.status_changed')).toEqual([
        '*',
        'sales_order.status_changed',
        'sales_order.*',
      ]);
      expect(getMatchingWebhookPatternsForEvent('external.crm_lead_captured')).toEqual([
        '*',
        'external.crm_lead_captured',
        'external.*',
      ]);
      expect(getMatchingWebhookPatternsForEvent('plain_event')).toEqual([
        '*',
        'plain_event',
      ]);
    });

    it('includes bidirectional aliases and entity wildcards for aliased events', () => {
      expect(getMatchingWebhookPatternsForEvent('payment.payment_allocated')).toEqual([
        '*',
        'payment.payment_allocated',
        'payment.*',
        'payment.allocated',
      ]);
      expect(getMatchingWebhookPatternsForEvent('payment.allocated')).toEqual([
        '*',
        'payment.allocated',
        'payment.*',
        'payment.payment_allocated',
      ]);
      expect(getMatchingWebhookPatternsForEvent('warehouse.receipt_created')).toEqual([
        '*',
        'warehouse.receipt_created',
        'warehouse.*',
        'goods_received.created',
        'goods_received.*',
      ]);
      expect(getMatchingWebhookPatternsForEvent('goods_received.created')).toEqual([
        '*',
        'goods_received.created',
        'goods_received.*',
        'warehouse.receipt_created',
        'warehouse.*',
      ]);
    });
  });
});
