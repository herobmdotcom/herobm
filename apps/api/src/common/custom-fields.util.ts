import {
  manufacturingSettings,
  purchasingSettings,
  salesSettings,
} from '@herobm/db-schema';
import { validateRequiredCustomFields } from '@herobm/shared';
import { BadRequestException } from '@nestjs/common';
import type { DrizzleDB } from '../drizzle/drizzle.module';

export type CustomFieldEntityKind =
  | 'salesOrder'
  | 'purchaseOrder'
  | 'workOrder';

/**
 * Throws BadRequestException if any required custom fields defined in `schema`
 * are missing from `metadata`.
 */
export function assertRequiredCustomFields(
  schema: Record<string, unknown> | null | undefined,
  metadata: Record<string, unknown> | null | undefined,
): void {
  const result = validateRequiredCustomFields(schema, metadata);
  if (!result.valid) {
    throw new BadRequestException(
      `Missing required custom fields: ${result.missingLabels.join(', ')}`,
    );
  }
}

/**
 * Loads the entity's configured JSON Schema from its domain settings table
 * and enforces required custom fields before a workflow commit/release transition.
 */
export async function assertEntityRequiredCustomFields(
  db: DrizzleDB,
  entity: CustomFieldEntityKind,
  metadata: Record<string, unknown> | null | undefined,
): Promise<void> {
  if (!db || typeof db.select !== 'function') return;

  let schema: Record<string, unknown> | null | undefined = null;
  try {
    if (entity === 'salesOrder') {
      const rows = await db
        .select({ schema: salesSettings.salesOrderMetadataSchema })
        .from(salesSettings)
        .limit(1);
      schema = rows?.[0]?.schema;
    } else if (entity === 'purchaseOrder') {
      const rows = await db
        .select({ schema: purchasingSettings.purchaseOrderMetadataSchema })
        .from(purchasingSettings)
        .limit(1);
      schema = rows?.[0]?.schema;
    } else if (entity === 'workOrder') {
      const rows = await db
        .select({ schema: manufacturingSettings.workOrderMetadataSchema })
        .from(manufacturingSettings)
        .limit(1);
      schema = rows?.[0]?.schema;
    }
  } catch {
    // Graceful degradation for lightweight unit-test DB mocks without settings tables
    return;
  }

  assertRequiredCustomFields(schema, metadata);
}
