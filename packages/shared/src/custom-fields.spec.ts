import {
  isCustomFieldValuePresent,
  validateRequiredCustomFields,
} from './custom-fields';

describe('custom-fields validation (BL-071)', () => {
  const schema = {
    type: 'object',
    properties: {
      poRef: { type: 'string', title: 'Customer PO Ref' },
      priority: { type: 'string', title: 'Priority', enum: ['Low', 'High'] },
      estimatedWeight: { type: 'number', title: 'Estimated Weight' },
      complianceChecked: { type: 'boolean', title: 'Compliance Checked' },
      notes: { type: 'string', title: 'Optional Notes' },
    },
    required: ['poRef', 'priority', 'estimatedWeight', 'complianceChecked'],
  };

  it('passes when schema is null, empty, or has no required fields', () => {
    expect(validateRequiredCustomFields(null, null)).toEqual({
      valid: true,
      missingKeys: [],
      missingLabels: [],
    });
    expect(
      validateRequiredCustomFields({ type: 'object', properties: {} }, {}),
    ).toEqual({
      valid: true,
      missingKeys: [],
      missingLabels: [],
    });
  });

  it('identifies all missing required fields with human-readable labels', () => {
    const result = validateRequiredCustomFields(schema, {
      poRef: '   ',
      priority: '',
      estimatedWeight: null,
      complianceChecked: false,
    });

    expect(result.valid).toBe(false);
    expect(result.missingKeys).toEqual([
      'poRef',
      'priority',
      'estimatedWeight',
      'complianceChecked',
    ]);
    expect(result.missingLabels).toEqual([
      'Customer PO Ref',
      'Priority',
      'Estimated Weight',
      'Compliance Checked',
    ]);
  });

  it('accepts zero as a valid required number and passes when all required fields are set', () => {
    const result = validateRequiredCustomFields(schema, {
      poRef: 'PO-1234',
      priority: 'High',
      estimatedWeight: 0,
      complianceChecked: true,
    });

    expect(result.valid).toBe(true);
    expect(result.missingKeys).toEqual([]);
    expect(result.missingLabels).toEqual([]);
  });

  it('ignores stale required keys that are not present in properties', () => {
    const staleSchema = {
      type: 'object',
      properties: {
        poRef: { type: 'string', title: 'PO Ref' },
      },
      required: ['poRef', 'deleted_field'],
    };
    const result = validateRequiredCustomFields(staleSchema, { poRef: 'OK' });
    expect(result.valid).toBe(true);
  });

  it('rejects NaN for numeric fields', () => {
    expect(isCustomFieldValuePresent(Number.NaN, { type: 'number' })).toBe(
      false,
    );
    expect(isCustomFieldValuePresent('abc', { type: 'number' })).toBe(false);
    expect(isCustomFieldValuePresent('42.5', { type: 'number' })).toBe(true);
  });
});
