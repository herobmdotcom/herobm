export interface CustomFieldPropertySchema {
  type?: string;
  title?: string;
  description?: string;
  format?: string;
  enum?: string[];
  [key: string]: unknown;
}

export interface CustomFieldObjectSchema {
  type?: string;
  properties?: Record<string, CustomFieldPropertySchema>;
  required?: string[];
  [key: string]: unknown;
}

export interface CustomFieldValidationResult {
  valid: boolean;
  missingKeys: string[];
  missingLabels: string[];
}

/**
 * Determine whether a custom field value satisfies a `required` constraint.
 */
export function isCustomFieldValuePresent(
  value: unknown,
  propertySchema?: CustomFieldPropertySchema,
): boolean {
  if (value === undefined || value === null) return false;

  const type = propertySchema?.type;
  if (type === 'boolean') {
    return value === true;
  }

  if (type === 'number' || type === 'integer') {
    if (typeof value === 'number') {
      return !Number.isNaN(value);
    }
    const str = String(value).trim();
    return str.length > 0 && !Number.isNaN(Number(str));
  }

  if (type === 'array' || Array.isArray(value)) {
    return Array.isArray(value) && value.length > 0;
  }

  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  return true;
}

/**
 * Validate that all `required` properties defined in a JSON Schema object
 * are populated in the provided metadata payload.
 */
export function validateRequiredCustomFields(
  schema: Record<string, unknown> | null | undefined,
  data: Record<string, unknown> | null | undefined,
): CustomFieldValidationResult {
  const emptyResult: CustomFieldValidationResult = {
    valid: true,
    missingKeys: [],
    missingLabels: [],
  };

  if (!schema || typeof schema !== 'object') return emptyResult;
  const typedSchema = schema as CustomFieldObjectSchema;
  if (
    typedSchema.type !== 'object' ||
    !typedSchema.properties ||
    !Array.isArray(typedSchema.required) ||
    typedSchema.required.length === 0
  ) {
    return emptyResult;
  }

  const values = data && typeof data === 'object' ? data : {};
  const missingKeys: string[] = [];
  const missingLabels: string[] = [];

  for (const key of typedSchema.required) {
    const propSchema = typedSchema.properties[key];
    // Ignore stale required entries not defined in properties
    if (!propSchema) continue;

    if (!isCustomFieldValuePresent(values[key], propSchema)) {
      missingKeys.push(key);
      missingLabels.push(propSchema.title || key);
    }
  }

  return {
    valid: missingKeys.length === 0,
    missingKeys,
    missingLabels,
  };
}
