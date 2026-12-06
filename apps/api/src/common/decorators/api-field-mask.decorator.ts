import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';

/**
 * Documents the `?fields=` query parameter on the OpenAPI spec.
 * Field masking itself is applied globally via FieldMaskInterceptor (APP_INTERCEPTOR).
 */
export function ApiFieldMask() {
  return applyDecorators(
    ApiQuery({
      name: 'fields',
      required: false,
      type: String,
      description:
        'Comma-separated list of nested dot-path fields to include in the response (e.g. "id,customer.name,lines.sku")',
    }),
  );
}
