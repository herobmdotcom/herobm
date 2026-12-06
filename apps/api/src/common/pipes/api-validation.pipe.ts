import {
  ArgumentMetadata,
  Injectable,
  ValidationPipe,
  ValidationPipeOptions,
} from '@nestjs/common';
import { getMetadataStorage } from 'class-validator';
import { validationExceptionFactory } from '../validation-exception.factory';

/**
 * Query parameters consumed by global cross-cutting HTTP interceptors
 * (`FieldMaskInterceptor` and `TransitionsIncludeInterceptor`).
 */
export const GLOBAL_INTERCEPTOR_QUERY_KEYS = [
  'fields',
  'strictFields',
  'include',
] as const;

const BUILT_IN_METATYPES = new Set<unknown>([
  String,
  Boolean,
  Number,
  Array,
  Object,
  Buffer,
  Date,
]);

function isPlainQueryObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function isDtoMetatype(
  metatype: ArgumentMetadata['metatype'],
): metatype is new (...args: unknown[]) => object {
  return typeof metatype === 'function' && !BUILT_IN_METATYPES.has(metatype);
}

/**
 * Global ValidationPipe preserving cross-cutting HTTP interceptor query parameters
 * (`fields`, `strictFields`, `include`) on `@Query()` DTO endpoints while keeping
 * `forbidNonWhitelisted: true` active for all unknown query, body, and param keys.
 */
@Injectable()
export class ApiValidationPipe extends ValidationPipe {
  async transform(
    value: unknown,
    metadata: ArgumentMetadata,
  ): Promise<unknown> {
    const targetMetatype = this.expectedType ?? metadata.metatype;

    if (
      metadata.type === 'query' &&
      !metadata.data &&
      isDtoMetatype(targetMetatype) &&
      isPlainQueryObject(value)
    ) {
      const metadatas = getMetadataStorage().getTargetValidationMetadatas(
        targetMetatype,
        '',
        Boolean(this.validatorOptions?.always),
        Boolean(this.validatorOptions?.strictGroups),
        this.validatorOptions?.groups,
      );
      const declaredProperties = new Set(
        metadatas.map((meta) => meta.propertyName),
      );

      // Shallow-clone so request.query remains untouched for
      // FieldMaskInterceptor and TransitionsIncludeInterceptor.
      const sanitizedClone: Record<string, unknown> = { ...value };
      for (const key of GLOBAL_INTERCEPTOR_QUERY_KEYS) {
        if (
          !declaredProperties.has(key) &&
          Object.prototype.hasOwnProperty.call(sanitizedClone, key)
        ) {
          delete sanitizedClone[key];
        }
      }

      return super.transform(sanitizedClone, metadata);
    }

    return super.transform(value, metadata);
  }
}

export function createGlobalValidationPipe(
  overrides: ValidationPipeOptions = {},
): ApiValidationPipe {
  return new ApiValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: validationExceptionFactory,
    ...overrides,
  });
}
