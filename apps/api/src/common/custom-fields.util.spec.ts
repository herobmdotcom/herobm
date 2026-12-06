import { BadRequestException } from '@nestjs/common';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import {
  assertEntityRequiredCustomFields,
  assertRequiredCustomFields,
} from './custom-fields.util';

describe('custom-fields.util (BL-071)', () => {
  const sampleSchema = {
    type: 'object',
    properties: {
      customerPo: { type: 'string', title: 'Customer PO #' },
      region: { type: 'string', title: 'Region', enum: ['AU', 'NZ'] },
    },
    required: ['customerPo', 'region'],
  };

  describe('assertRequiredCustomFields', () => {
    it('does not throw when schema is null or all required fields are populated', () => {
      expect(() => assertRequiredCustomFields(null, null)).not.toThrow();
      expect(() =>
        assertRequiredCustomFields(sampleSchema, {
          customerPo: 'PO-999',
          region: 'AU',
        }),
      ).not.toThrow();
    });

    it('throws BadRequestException listing missing required field labels', () => {
      expect(() =>
        assertRequiredCustomFields(sampleSchema, { customerPo: '   ' }),
      ).toThrow(BadRequestException);

      try {
        assertRequiredCustomFields(sampleSchema, { customerPo: '' });
      } catch (err) {
        expect((err as BadRequestException).message).toBe(
          'Missing required custom fields: Customer PO #, Region',
        );
      }
    });
  });

  describe('assertEntityRequiredCustomFields', () => {
    it('loads schema from settings table and throws when required metadata is missing', async () => {
      const mockDb = {
        select: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        limit: jest.fn().mockResolvedValue([{ schema: sampleSchema }]),
      } as unknown as DrizzleDB;

      await expect(
        assertEntityRequiredCustomFields(mockDb, 'salesOrder', {}),
      ).rejects.toThrow(
        'Missing required custom fields: Customer PO #, Region',
      );
    });

    it('passes when settings table has no schema or required metadata is present', async () => {
      const mockDb = {
        select: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        limit: jest.fn().mockResolvedValue([{ schema: sampleSchema }]),
      } as unknown as DrizzleDB;

      await expect(
        assertEntityRequiredCustomFields(mockDb, 'purchaseOrder', {
          customerPo: 'PO-1',
          region: 'NZ',
        }),
      ).resolves.toBeUndefined();
    });
  });
});
