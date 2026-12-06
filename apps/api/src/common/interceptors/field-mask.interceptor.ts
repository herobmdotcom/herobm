import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

type FieldTree = Map<string, FieldTree | true>;

interface HttpRequestLike {
  method?: string;
  query?: Record<string, unknown>;
}

interface HttpResponseLike {
  headersSent?: boolean;
  getHeader?: (name: string) => unknown;
  setHeader?: (name: string, value: string) => void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !(value instanceof StreamableFile) &&
    !Buffer.isBuffer(value)
  );
}

function buildFieldTree(specs: string[]): FieldTree {
  const root: FieldTree = new Map();

  for (const spec of specs) {
    const segments = spec
      .split('.')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) {
      continue;
    }

    let cursor = root;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const isLeaf = i === segments.length - 1;
      const existing = cursor.get(seg);

      if (isLeaf) {
        cursor.set(seg, true);
      } else {
        if (existing === true) {
          // A broader parent field was already requested; keep full subtree.
          break;
        }
        if (existing instanceof Map) {
          cursor = existing;
        } else {
          const nextMap: FieldTree = new Map();
          cursor.set(seg, nextMap);
          cursor = nextMap;
        }
      }
    }
  }

  return root;
}

function projectNested(value: unknown, tree: FieldTree): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value !== 'object' ||
    value instanceof Date ||
    value instanceof StreamableFile ||
    Buffer.isBuffer(value)
  ) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => projectNested(item, tree));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    const child = tree.get(key);
    if (child === undefined) {
      continue;
    }
    out[key] = child === true ? val : projectNested(val, child);
  }
  return out;
}

/**
 * Global interceptor that filters JSON GET responses based on the `?fields=` query parameter.
 * Supports nested dot-paths (e.g. `customer.name,lines.sku`), preserves pagination envelopes
 * and `?include=_transitions` metadata when requested, emits `X-FieldMask-Unknown-Fields`
 * on unknown top-level fields, and enforces `?strictFields=true`.
 */
@Injectable()
export class FieldMaskInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<HttpRequestLike>();
    const response =
      typeof http.getResponse === 'function'
        ? http.getResponse<HttpResponseLike | undefined>()
        : undefined;

    if (request?.method && String(request.method).toUpperCase() !== 'GET') {
      return next.handle();
    }

    const fieldsQuery = request?.query?.fields;
    if (!fieldsQuery || typeof fieldsQuery !== 'string') {
      return next.handle();
    }

    const fieldSpecs = fieldsQuery
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);

    if (fieldSpecs.length === 0) {
      return next.handle();
    }

    const fieldTree = buildFieldTree(fieldSpecs);
    if (fieldTree.size === 0) {
      return next.handle();
    }

    const rawInclude = request?.query?.include;
    const includeTransitions =
      typeof rawInclude === 'string' &&
      rawInclude
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .includes('_transitions');

    return next.handle().pipe(
      map((data) => {
        if (response?.headersSent) {
          return data;
        }

        const contentType =
          response?.getHeader?.('Content-Type') ??
          response?.getHeader?.('content-type');
        if (contentType !== undefined && contentType !== null) {
          const ctText = Array.isArray(contentType)
            ? contentType.map((item) => String(item)).join(',')
            : typeof contentType === 'string'
              ? contentType
              : '';
          if (ctText && !/json/i.test(ctText)) {
            return data;
          }
        }

        if (
          data === null ||
          data === undefined ||
          typeof data !== 'object' ||
          data instanceof StreamableFile ||
          Buffer.isBuffer(data) ||
          data instanceof Date
        ) {
          return data;
        }

        const matchedTopLevel = new Set<string>();
        const availableTopLevel = new Set<string>();
        let inspectedRecordCount = 0;

        const projectTopLevelRecord = (record: unknown): unknown => {
          if (!isPlainRecord(record)) {
            return record;
          }

          const keys = Object.keys(record);
          if (keys.length > 0) {
            inspectedRecordCount += 1;
            for (const key of keys) {
              availableTopLevel.add(key);
            }
          }

          const filtered: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(record)) {
            const subtree = fieldTree.get(key);
            if (subtree === undefined) {
              if (includeTransitions && key === '_transitions') {
                filtered[key] = value;
              }
              continue;
            }
            matchedTopLevel.add(key);
            filtered[key] =
              subtree === true ? value : projectNested(value, subtree);
          }
          return filtered;
        };

        let projected: unknown;
        if (Array.isArray(data)) {
          projected = data.map((item) => projectTopLevelRecord(item));
        } else if (
          'data' in data &&
          Array.isArray((data as Record<string, unknown>).data)
        ) {
          const envelope = data as Record<string, unknown>;
          projected = {
            ...envelope,
            data: (envelope.data as unknown[]).map((item) =>
              projectTopLevelRecord(item),
            ),
          };
        } else {
          projected = projectTopLevelRecord(data);
        }

        if (inspectedRecordCount > 0) {
          const unknownTopLevel = Array.from(fieldTree.keys()).filter(
            (key) => !matchedTopLevel.has(key),
          );

          if (unknownTopLevel.length > 0) {
            response?.setHeader?.(
              'X-FieldMask-Unknown-Fields',
              unknownTopLevel.join(','),
            );

            const rawStrict = request?.query?.strictFields;
            const strictFlag =
              typeof rawStrict === 'string'
                ? rawStrict.toLowerCase()
                : typeof rawStrict === 'boolean'
                  ? String(rawStrict)
                  : '';
            if (strictFlag === 'true' || strictFlag === '1') {
              const availableList = Array.from(availableTopLevel).sort();
              throw new BadRequestException({
                code: 'INVALID_FIELD_MASK',
                errorCode: 'INVALID_FIELD_MASK',
                message: `Unknown field(s) requested: ${unknownTopLevel.join(', ')}`,
                hint: `Available top-level fields: ${availableList.join(', ')}`,
              });
            }
          }
        }

        return projected;
      }),
    );
  }
}
