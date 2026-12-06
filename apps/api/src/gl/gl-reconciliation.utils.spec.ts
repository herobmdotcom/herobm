import {
  glAccounts,
  glJournalEntries,
  glJournalLines,
  glSettings,
  goodsReceived,
  goodsReceivedLines,
  locations,
  products,
  suppliers,
} from '@herobm/db-schema';
import {
  GOODS_RECEIVED_STATE,
  MATCH_STATUS,
  PUTAWAY_STATUS,
} from '@herobm/shared';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { setupPgliteSuite } from '../test-utils/pglite-suite';
import { calculateSubledgerReconciliation } from './gl-reconciliation.utils';

describe('calculateSubledgerReconciliation (ADV-299 GRNI parity)', () => {
  const pg = setupPgliteSuite();

  it('excludes matched (invoiced) and cancelled goods receipt lines from GRNI subledger', async () => {
    const grniAccountId = randomUUID();
    const receivedGrId = randomUUID();
    const cancelledGrId = randomUUID();
    const jeId = randomUUID();

    const [supplier] = await pg.db.select().from(suppliers).limit(1);
    const [location] = await pg.db.select().from(locations).limit(1);
    const [product] = await pg.db.select().from(products).limit(1);
    const [settings] = await pg.db.select().from(glSettings).limit(1);

    await pg.db.insert(glAccounts).values({
      glAccountId: grniAccountId,
      accountCode: '0535',
      name: 'Stock Delivered not invoiced',
      accountType: 'asset',
      reportCategory: 'inventory',
      currencyCode: 'AUD',
      isActive: true,
      isGroup: false,
      isSystem: false,
      isBankAccount: false,
    });

    await pg.db
      .update(glSettings)
      .set({ defaultGrniAccountId: grniAccountId })
      .where(eq(glSettings.settingsId, settings.settingsId));

    await pg.db.insert(goodsReceived).values([
      {
        goodsReceivedId: receivedGrId,
        receiptNumber: 'GR-ADV299-001',
        vendorId: supplier.vendorId,
        locationId: location.locationId,
        stateCode: GOODS_RECEIVED_STATE.RECEIVED,
      },
      {
        goodsReceivedId: cancelledGrId,
        receiptNumber: 'GR-ADV299-002',
        vendorId: supplier.vendorId,
        locationId: location.locationId,
        stateCode: GOODS_RECEIVED_STATE.CANCELLED,
      },
    ]);

    await pg.db.insert(goodsReceivedLines).values([
      // Historical / invoiced line: MUST NOT be counted as open GRNI
      {
        goodsReceivedLineId: randomUUID(),
        goodsReceivedId: receivedGrId,
        productId: product.productId,
        quantityReceived: '100',
        unitCost: '500.00',
        matchStatus: MATCH_STATUS.MATCHED,
        putawayStatus: PUTAWAY_STATUS.COMPLETED,
      },
      // Open uninvoiced line: MUST be counted (10 * 25.50 = 255.00)
      {
        goodsReceivedLineId: randomUUID(),
        goodsReceivedId: receivedGrId,
        productId: product.productId,
        quantityReceived: '10',
        unitCost: '25.50',
        matchStatus: MATCH_STATUS.UNMATCHED,
        putawayStatus: PUTAWAY_STATUS.COMPLETED,
      },
      // Cancelled receipt line: MUST NOT be counted even if unmatched
      {
        goodsReceivedLineId: randomUUID(),
        goodsReceivedId: cancelledGrId,
        productId: product.productId,
        quantityReceived: '50',
        unitCost: '100.00',
        matchStatus: MATCH_STATUS.UNMATCHED,
        putawayStatus: PUTAWAY_STATUS.COMPLETED,
      },
    ]);

    // Post matching GL credit of 255.00 to 0535
    await pg.db.insert(glJournalEntries).values({
      journalEntryId: jeId,
      entryNumber: 'JE-ADV299-1',
      entryDate: '2026-12-01',
      memo: 'Open GRNI',
      sourceType: 'goods_received',
      isReversed: false,
      createdBy: 'test',
    });

    await pg.db.insert(glJournalLines).values({
      journalLineId: randomUUID(),
      journalEntryId: jeId,
      glAccountId: grniAccountId,
      debit: '0',
      credit: '255.00',
      foreignDebit: '0',
      foreignCredit: '255.00',
      foreignCurrencyCode: 'AUD',
      exchangeRate: '1',
      isReconciled: false,
    });

    const result = await calculateSubledgerReconciliation(pg.db);
    const grniCheck = result.goodsReceivedNotInvoiced;

    expect(grniCheck.controlAccountCode).toBe('0535');
    expect(grniCheck.subledgerBalance).toBe(255);
    expect(grniCheck.glBalance).toBe(255);
    expect(grniCheck.drift).toBe(0);
    expect(grniCheck.isMatched).toBe(true);
  });
});
