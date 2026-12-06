import {
  bankStatementLines,
  financialEvents,
  glAccounts,
  glJournalEntries,
  glJournalLines,
  glReconciliations,
} from '@herobm/db-schema';
import { RECONCILIATION_STATE } from '@herobm/shared';
import { INestApplication } from '@nestjs/common';
import { TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import { and, eq, ne } from 'drizzle-orm';
import request from 'supertest';
import { DRIZZLE } from '../src/drizzle/drizzle.module';
import './suite-setup';
import { createE2eModule } from './utils/e2e-module';

describe('BankStatementController (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let bankAccountId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await (
      await createE2eModule()
    ).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');

    // Login
    const adminRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        username: 'admin',
        password: process.env.ADMIN_PASSWORD || 'password',
      });

    adminToken = adminRes.body.access_token;

    const db = app.get(DRIZZLE);

    const inserted = await db
      .insert(glAccounts)
      .values({
        accountCode: '9998-STATEMENT-' + Date.now(),
        name: 'E2E Bank Statement Account',
        accountType: 'asset',
        currencyCode: 'AUD',
        isBankAccount: true,
        isGroup: false,
        isSystem: false,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: glAccounts.accountCode,
        set: { name: 'E2E Bank Statement Account' },
      })
      .returning();

    bankAccountId = inserted[0].glAccountId;
  });

  afterAll(async () => {
    await app.close();
  });

  it('should create bank lines in bulk', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/gl/bank-statement/lines/bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send([
        {
          glAccountId: bankAccountId,
          date: '2026-06-01',
          description: 'Test Line 1 ' + Date.now(),
          amount: 150.0,
          reference: 'Ref123',
        },
        {
          glAccountId: bankAccountId,
          date: '2026-06-02',
          description: 'Test Line 2 ' + Date.now(),
          amount: -50.0,
          reference: 'Ref456',
        },
      ])
      .expect(201);

    expect(res.body.success).toBe(true);
  });

  it('should retrieve created bank lines', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/gl/bank-statement/lines?glAccountId=${bankAccountId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    expect(
      res.body.data.some((l: { description: string }) =>
        l.description.startsWith('Test Line 1'),
      ),
    ).toBe(true);
  });

  it('should match multiple lines perfectly', async () => {
    const db = app.get(DRIZZLE);

    // First retrieve the bank lines to get their IDs
    const linesRes = await request(app.getHttpServer())
      .get(`/api/gl/bank-statement/lines?glAccountId=${bankAccountId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const bankLine1 = linesRes.body.data.find((l: { description: string }) =>
      l.description.startsWith('Test Line 1'),
    );
    const bankLine2 = linesRes.body.data.find((l: { description: string }) =>
      l.description.startsWith('Test Line 2'),
    );

    expect(bankLine1).toBeDefined();
    expect(bankLine2).toBeDefined();

    // Create a dummy journal entry with 2 lines that exactly matches the variance
    // Bank lines sum: 150 - 50 = 100
    // Journal lines should sum to 100 net debit (to match the bank side which is +100)
    const je = await db
      .insert(glJournalEntries)
      .values({
        entryNumber: 'JE-' + crypto.randomUUID().substring(0, 8),
        entryDate: '2026-06-02',
        sourceType: 'manual',
        sourceId: '00000000-0000-4000-8000-000000000000',
        isReversed: false,
        createdBy: 'system',
      })
      .returning();

    await db.insert(financialEvents).values({
      entityType: 'system',
      entityId: je[0].journalEntryId,
      eventType: 'gl_posted',
      entityDisplayName: 'System',
      actor: 'system',
    });

    const otherAccounts = await db
      .select({ glAccountId: glAccounts.glAccountId })
      .from(glAccounts)
      .where(
        and(
          ne(glAccounts.glAccountId, bankAccountId),
          eq(glAccounts.isGroup, false),
          eq(glAccounts.isActive, true),
        ),
      )
      .limit(1);
    const offsetAccountId = otherAccounts[0]?.glAccountId || bankAccountId;

    const jl = await db
      .insert(glJournalLines)
      .values([
        {
          journalEntryId: je[0].journalEntryId,
          glAccountId: bankAccountId,
          debit: '100.00',
          credit: '0.00',
          foreignDebit: '100.00',
          foreignCredit: '0.00',
          foreignCurrencyCode: 'AUD',
          memo: 'Dummy match line',
          exchangeRate: '1',
          isReconciled: false,
        },
        {
          journalEntryId: je[0].journalEntryId,
          glAccountId: offsetAccountId,
          debit: '0.00',
          credit: '100.00',
          foreignDebit: '0.00',
          foreignCredit: '100.00',
          foreignCurrencyCode: 'AUD',
          memo: 'Dummy match offset line',
          exchangeRate: '1',
          isReconciled: false,
        },
      ])
      .returning();

    const rec = await db
      .insert(glReconciliations)
      .values({
        glAccountId: bankAccountId,
        statementDate: '2026-06-02',
        statementBalance: '1000.00',
        status: RECONCILIATION_STATE.DRAFT,
        createdBy: 'system',
      })
      .returning();

    // Perform bulk match
    const matchRes = await request(app.getHttpServer())
      .post('/api/gl/bank-statement/match-bulk')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        bankLineIds: [bankLine1.lineId, bankLine2.lineId],
        journalLineIds: [jl[0].journalLineId],
        reconciliationId: rec[0].reconciliationId,
      });

    if (matchRes.status !== 200) {
      console.error('Match failed:', matchRes.body);
    }
    expect(matchRes.status).toBe(200);
    expect(matchRes.body.success).toBe(true);

    // Since we queried without explicit matchGroupId we'll just check the specific lines
    const bank1After = await db
      .select()
      .from(bankStatementLines)
      .where(eq(bankStatementLines.lineId, bankLine1.lineId));
    expect(bank1After[0].isReconciled).toBe(true);
    expect(bank1After[0].matchGroupId).toBeDefined();

    const journalAfter = await db
      .select()
      .from(glJournalLines)
      .where(eq(glJournalLines.journalLineId, jl[0].journalLineId));
    expect(journalAfter[0].matchGroupId).toBe(bank1After[0].matchGroupId);
  });
});
