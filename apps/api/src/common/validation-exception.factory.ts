import { BadRequestException, ValidationError } from '@nestjs/common';
import type { FieldErrorDto } from './dto/error-response.dto';

export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): FieldErrorDto[] {
  const result: FieldErrorDto[] = [];

  for (const err of errors) {
    const fieldPath = parentPath
      ? `${parentPath}.${err.property}`
      : err.property;

    if (err.constraints && Object.keys(err.constraints).length > 0) {
      result.push({
        field: fieldPath,
        constraints: { ...err.constraints },
        messages: Object.values(err.constraints),
      });
    }

    if (err.children && err.children.length > 0) {
      result.push(...flattenValidationErrors(err.children, fieldPath));
    }
  }

  return result;
}

export function validationExceptionFactory(
  errors: ValidationError[],
): BadRequestException {
  const fieldErrors = flattenValidationErrors(errors);
  const messages = fieldErrors.flatMap((item) => item.messages);
  const message =
    messages.length > 0 ? messages.join('; ') : 'Validation failed';

  const unknownFields = fieldErrors
    .filter((item) => 'whitelistValidation' in item.constraints)
    .map((item) => item.field);

  const isWhitelistError = unknownFields.length > 0;

  return new BadRequestException({
    statusCode: 400,
    errorCode: isWhitelistError ? 'UNKNOWN_PROPERTIES' : 'VALIDATION_ERROR',
    message,
    fieldErrors,
    ...(isWhitelistError
      ? {
          hint: `Remove unrecognized properties: ${unknownFields.join(', ')}. Refer to the OpenAPI schema for allowed fields.`,
        }
      : {}),
  });
}
