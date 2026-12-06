export enum AuditMode {
  FULL = 'FULL',
  DIFF = 'DIFF',
}

export interface AuditTrail<T extends object = Record<string, unknown>> {
  changes: Partial<T>;
  previousValues: Partial<Record<keyof T, unknown>>;
  hasChanges: boolean;
}

/**
 * Compares a DTO with an existing record and returns an audit trail object.
 *
 * @param dto The changes being applied
 * @param existing The current state of the record
 * @param mode AuditMode.DIFF (only log actual changes) or AuditMode.FULL (log everything in DTO)
 */
export function calculateAuditTrail<T extends object, U extends object>(
  dto: T,
  existing: U,
  mode: AuditMode = AuditMode.DIFF,
): AuditTrail<T> {
  const changes: Partial<T> = {};
  const previousValues: Partial<Record<keyof T, unknown>> = {};
  let hasChanges = false;

  const existingRecord = existing as unknown as Record<string, unknown>;

  for (const [key, value] of Object.entries(dto)) {
    const typedKey = key as keyof T;
    const original = existingRecord[key];

    let isDifferent = false;
    if (typeof value === 'object' && value !== null) {
      isDifferent = JSON.stringify(value) !== JSON.stringify(original);
    } else {
      const origStr =
        original === null || original === undefined
          ? ''
          : typeof original === 'object'
            ? JSON.stringify(original)
            : typeof original === 'string'
              ? original
              : typeof original === 'number' || typeof original === 'boolean'
                ? original.toString()
                : JSON.stringify(original);
      isDifferent = String(value ?? '') !== origStr;
    }

    if (mode === AuditMode.FULL || isDifferent) {
      changes[typedKey] = value as T[keyof T];
      previousValues[typedKey] = original;
      if (isDifferent) hasChanges = true;
    }
  }

  return {
    changes,
    previousValues,
    hasChanges:
      mode === AuditMode.FULL
        ? Object.keys(dto as Record<string, unknown>).length > 0
        : hasChanges,
  };
}
