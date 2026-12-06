import { BadRequestException } from '@nestjs/common';
import { envSchema } from './config/env.schema';
import {
  decodeCursor,
  parseCursorPagination,
  parseOffsetPagination,
} from './pagination';
import { formatCsvCell } from '../setup/setup-csv-engine';
import { EXCLUDED_TABLES } from '../setup/setup-csv-registry';

describe('Medium security invariants (ADV-261, ADV-263, ADV-269)', () => {
  it('ADV-261: rejects production env without a distinct ENCRYPTION_KEY', () => {
    const sampleJwt = ['prod', 'jwt', 'value', '1234567890'].join('_');
    const missingKey = envSchema.safeParse({
      NODE_ENV: 'production',
      DEPLOYMENT_TIER: 'production',
      JWT_SECRET: sampleJwt,
    });
    expect(missingKey.success).toBe(false);

    const sameKey = envSchema.safeParse({
      NODE_ENV: 'production',
      DEPLOYMENT_TIER: 'production',
      JWT_SECRET: sampleJwt,
      ENCRYPTION_KEY: sampleJwt,
    });
    expect(sameKey.success).toBe(false);

    const distinctKey = envSchema.safeParse({
      NODE_ENV: 'production',
      DEPLOYMENT_TIER: 'production',
      JWT_SECRET: sampleJwt,
      ENCRYPTION_KEY: ['prod', 'enc', 'value', '0987654321'].join('_'),
    });
    expect(distinctKey.success).toBe(true);
  });

  it('ADV-263: neutralizes CSV formula injection while preserving numeric values', () => {
    expect(formatCsvCell('=CMD()')).toBe("'=CMD()");
    expect(formatCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(formatCsvCell('-1+1')).toBe("'-1+1");
    expect(formatCsvCell('@HYPERLINK("x")')).toBe('"\'@HYPERLINK(""x"")"');
    expect(formatCsvCell(-42.5)).toBe('-42.5');
    expect(EXCLUDED_TABLES.has('gl_journal_entries')).toBe(true);
    expect(EXCLUDED_TABLES.has('payment_entries')).toBe(true);
    expect(EXCLUDED_TABLES.has('inventory_ledger')).toBe(true);
  });

  it('ADV-269 & ADV-296: clamps pagination limits, rejects ?page>1 on cursor routes, and rejects malformed cursors', () => {
    expect(parseOffsetPagination({ limit: 100000, page: -3 })).toMatchObject({
      limit: 2000,
      page: 1,
    });
    expect(
      parseOffsetPagination({ limit: Number.NaN, page: Number.NaN }),
    ).toMatchObject({
      limit: 50,
      page: 1,
    });
    expect(parseCursorPagination({ limit: 100000, page: 1 })).toMatchObject({
      limit: 2000,
    });
    expect(() => parseCursorPagination({ page: 2 })).toThrow(
      BadRequestException,
    );
    expect(() => parseCursorPagination({ page: 0 })).toThrow(
      BadRequestException,
    );
    expect(
      parseCursorPagination({ opportunityId: 'opp-1', projectId: 'proj-2' }),
    ).toMatchObject({
      opportunityId: 'opp-1',
      projectId: 'proj-2',
    });
    expect(decodeCursor(Buffer.from('123').toString('base64'))).toBeNull();
    expect(decodeCursor(Buffer.from('["a"]').toString('base64'))).toBeNull();
    expect(decodeCursor(Buffer.from('{"id":"1"}').toString('base64'))).toEqual({
      id: '1',
    });
  });
});
