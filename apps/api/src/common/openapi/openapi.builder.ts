import { INestApplication, RequestMethod } from '@nestjs/common';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import type {
  OperationObject,
  ParameterObject,
  ReferenceObject,
  ResponseObject,
  SchemaObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import * as fs from 'fs';
import * as path from 'path';
import { IS_PUBLIC_KEY } from '../../auth/public.decorator';
import { ErrorResponseDto, FieldErrorDto } from '../dto/error-response.dto';

export const API_GLOBAL_PREFIX = 'api';

export const API_PREFIX_EXCLUDES = [
  { path: 'internal/setup/webhook', method: RequestMethod.POST },
  { path: 'llms.txt', method: RequestMethod.GET },
];

const STANDARD_ERROR_STATUSES: Array<{
  status: string;
  description: string;
  authOnly?: boolean;
}> = [
  {
    status: '400',
    description: 'Bad Request / Validation Error',
  },
  {
    status: '401',
    description: 'Unauthorized — missing or invalid credentials',
    authOnly: true,
  },
  {
    status: '403',
    description: 'Forbidden — insufficient permissions or read-only mode',
    authOnly: true,
  },
  {
    status: '404',
    description: 'Resource Not Found',
  },
  {
    status: '409',
    description:
      'Conflict (e.g. duplicate key, state conflict, or idempotency conflict)',
  },
  {
    status: '412',
    description: 'Precondition Failed (ETag / If-Match mismatch)',
  },
  {
    status: '422',
    description:
      'Unprocessable Entity (foreign key or business rule violation)',
  },
  {
    status: '429',
    description: 'Too Many Requests — rate limit exceeded',
  },
  {
    status: '500',
    description: 'Internal Server Error',
  },
];

function isBinaryOrNonJsonGet(
  routePath: string,
  operation: OperationObject,
): boolean {
  if (routePath === '/llms.txt') {
    return true;
  }
  const resp200 = operation.responses?.['200'] as ResponseObject | undefined;
  if (!resp200?.content) {
    return false;
  }
  const contentTypes = Object.keys(resp200.content);
  if (contentTypes.length > 0 && !contentTypes.includes('application/json')) {
    return true;
  }
  const jsonSchema = resp200.content['application/json']?.schema as
    | SchemaObject
    | undefined;
  if (jsonSchema?.format === 'binary') {
    return true;
  }
  return false;
}

function deduplicateAndEnsureParam(
  params: Array<ParameterObject | ReferenceObject>,
  candidate: ParameterObject,
): void {
  const targetKey = `${candidate.in}:${candidate.name.toLowerCase()}`;
  const exists = params.some((p) => {
    if ('$ref' in p) return false;
    return `${p.in}:${p.name.toLowerCase()}` === targetKey;
  });
  if (!exists) {
    params.push(candidate);
  }
}

function deduplicateParams(
  params: Array<ParameterObject | ReferenceObject> | undefined,
): Array<ParameterObject | ReferenceObject> {
  if (!params || params.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const result: Array<ParameterObject | ReferenceObject> = [];
  for (const param of params) {
    if ('$ref' in param) {
      if (!seen.has(`$ref:${param.$ref}`)) {
        seen.add(`$ref:${param.$ref}`);
        result.push(param);
      }
      continue;
    }
    const key = `${param.in}:${param.name.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(param);
    }
  }
  return result;
}

function readApiPackageVersion(): string {
  const candidates = [
    path.resolve(__dirname, '../../../package.json'),
    path.resolve(process.cwd(), 'apps/api/package.json'),
    path.resolve(process.cwd(), 'package.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        name?: string;
        version?: string;
      };
      if (
        pkg.name === 'api' &&
        typeof pkg.version === 'string' &&
        pkg.version
      ) {
        return pkg.version;
      }
    } catch {
      // Try next candidate
    }
  }
  return '1.2.5';
}

function collectPublicOperationIds(app: INestApplication): Set<string> {
  const publicOperationIds = new Set<string>();
  const modulesContainer = app.get(ModulesContainer);
  const reflector = app.get(Reflector);
  const scanner = new MetadataScanner();

  for (const moduleRef of modulesContainer.values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      const metatype = wrapper.metatype;
      if (!metatype || typeof metatype !== 'function' || !metatype.prototype) {
        continue;
      }
      const methodNames = scanner.getAllMethodNames(metatype.prototype);
      for (const methodName of methodNames) {
        const handler = (metatype.prototype as Record<string, unknown>)[
          methodName
        ];
        if (typeof handler !== 'function') continue;
        const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
          handler,
          metatype,
        ]);
        if (isPublic) {
          publicOperationIds.add(`${metatype.name}_${methodName}`);
        }
      }
    }
  }

  return publicOperationIds;
}

const DECIMAL_MONETARY_FIELDS = new Set([
  'actualValue',
  'additionalCost',
  'amount',
  'assemblyCostPerUnit',
  'baseTotalAmount',
  'buyRate',
  'cogsAmount',
  'costPrice',
  'credit',
  'creditLimit',
  'customerDiscount',
  'customerGroupCreditLimit',
  'debit',
  'debitNoteTotalAmount',
  'directUnitCost',
  'discountPercent',
  'discountPercentage',
  'earlyPaymentDiscount',
  'effectiveCreditLimit',
  'effectiveEarlyPaymentDiscount',
  'estimatedValue',
  'feeAmount',
  'lastPurchasePrice',
  'lineTotal',
  'listPrice',
  'outstandingAmount',
  'preferredSupplierCost',
  'preferredSupplierDiscount',
  'priceLevel3',
  'priceLevel4',
  'pricePerUnit',
  'rate',
  'returnFee',
  'sellRate',
  'standardCost',
  'tax',
  'taxAmount',
  'taxRate',
  'totalAmount',
  'totalCost',
  'totalCostBase',
  'totalPrice',
  'totalPriceBase',
  'totalValue',
  'tradePrice',
  'unitCost',
  'unitCostBase',
  'unitPrice',
  'unitPriceBase',
  'weightedAverageCost',
]);

function applyDecimalFormatToSchemaObject(schema: SchemaObject): void {
  if (schema.properties) {
    for (const [propName, propDef] of Object.entries(schema.properties)) {
      if (!propDef || '$ref' in propDef) continue;
      const propSchema = propDef;
      if (
        DECIMAL_MONETARY_FIELDS.has(propName) &&
        propSchema.type === 'string' &&
        !propSchema.format
      ) {
        propSchema.format = 'decimal';
      }
      if (propSchema.properties) {
        applyDecimalFormatToSchemaObject(propSchema);
      }
      if (propSchema.items && !('$ref' in propSchema.items)) {
        applyDecimalFormatToSchemaObject(propSchema.items);
      }
    }
  }
  if (schema.items && !('$ref' in schema.items)) {
    applyDecimalFormatToSchemaObject(schema.items);
  }
}

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const pkgVersion = readApiPackageVersion();

  const config = new DocumentBuilder()
    .setTitle('HeroBM API')
    .setDescription('Core API System endpoints')
    .setVersion(pkgVersion)
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'api-key')
    .addServer('http://localhost:3001', 'Local Development API')
    .addTag('Auth', 'Authentication, sessions, and two-factor security')
    .addTag('API Keys', 'API key management and scopes')
    .addTag(
      'Webhooks & Events',
      'Webhooks, deliveries, outbox sync, and events',
    )
    .addTag('Users & Roles', 'User accounts and Casbin role permissions')
    .addTag(
      'Settings',
      'Application, organization, and enrichment configuration',
    )
    .addTag('Reporting', 'Business reports, PDF templates, and data sources')
    .addTag('Emails', 'Email outbox queue and delivery actions')
    .addTag('Setup', 'System installation, validation, and bulk import/export')
    .addTag(
      'System',
      'Dashboard, telemetry, health, macros, and system metadata',
    )
    .addTag('Organizations', 'CRM Organizations')
    .addTag('Projects', 'Project management')
    .addTag('Opportunities', 'Opportunities and pipeline')
    .addTag('CRM Activities', 'CRM activity logging and tasks')
    .addTag('CRM Map', 'CRM interactive map')
    .addTag('Customers', 'Customer management and CRM')
    .addTag('Contacts', 'Customer and supplier contacts')
    .addTag('Delivery Addresses', 'Delivery locations')
    .addTag('Products', 'Product catalog and master data')
    .addTag('Suppliers', 'Supplier and vendor management')
    .addTag('Sales Orders', 'Sales order processing')
    .addTag('Sales Returns', 'Customer returns (RMA)')
    .addTag('Sales Invoices', 'Accounts Receivable invoices')
    .addTag('Purchase Orders', 'Purchase order processing')
    .addTag('Purchase Returns', 'Return to vendor (RTV)')
    .addTag('Purchase Invoices', 'Accounts Payable invoices')
    .addTag('Transfer Orders', 'Multi-location inventory transfers')
    .addTag(
      'Manufacturing / Work Orders',
      'Manufacturing work orders and assembly',
    )
    .addTag('Warehouse', 'Inventory, warehouse locations, and goods receiving')
    .addTag(
      'Fulfillment & Shipments',
      'Demand allocations, picking, and shipments',
    )
    .addTag('Stocktakes', 'Physical inventory audits and count reconciliations')
    .addTag('Payments', 'Payment processing and reconciliation')
    .addTag('General Ledger', 'Accounting, charts, journals, and GL dimensions')
    .addTag(
      'Banking & Reconciliation',
      'Bank feeds, statements, and bank reconciliations',
    )
    .addTag('Tax', 'Tax configuration and mappings')
    .addTag(
      'Unified Returns',
      'Global queries across sales and purchase returns',
    )
    .addTag('Global Notes', 'Global cross-domain notes')
    .addTag('Help', 'In-app user documentation and field guides')
    .addTag('Storage', 'Image and file storage')
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    extraModels: [ErrorResponseDto, FieldErrorDto],
  });
  document.security = [{ bearer: [] }, { 'api-key': [] }];

  const publicOperationIds = collectPublicOperationIds(app);
  const httpMethods = [
    'get',
    'put',
    'post',
    'delete',
    'options',
    'head',
    'patch',
    'trace',
  ] as const;
  const mutatingMethods = new Set(['post', 'patch', 'put', 'delete']);

  const registeredTags = new Set((document.tags ?? []).map((t) => t.name));

  for (const [routePath, pathItem] of Object.entries(document.paths ?? {})) {
    if (!pathItem) continue;
    for (const method of httpMethods) {
      const operation = pathItem[method];
      if (!operation) continue;

      if (operation.tags && operation.tags.length > 1) {
        const knownTags = operation.tags.filter((t) => registeredTags.has(t));
        if (knownTags.length > 0) {
          operation.tags = knownTags;
        }
      }

      const isPublic = Boolean(
        operation.operationId && publicOperationIds.has(operation.operationId),
      );

      if (isPublic) {
        operation.security = [];
      } else {
        delete operation.security;
      }

      const params = deduplicateParams(operation.parameters);

      if (method === 'get' && !isBinaryOrNonJsonGet(routePath, operation)) {
        deduplicateAndEnsureParam(params, {
          name: 'fields',
          in: 'query',
          required: false,
          schema: { type: 'string' },
          description:
            'Comma-separated list of nested dot-path fields to include in the response (e.g. "id,customer.name,lines.sku")',
        });
        deduplicateAndEnsureParam(params, {
          name: 'strictFields',
          in: 'query',
          required: false,
          schema: { type: 'boolean' },
          description:
            'When true, returns 400 INVALID_FIELD_MASK if any requested top-level field does not exist on the response record',
        });
      }

      if (mutatingMethods.has(method)) {
        deduplicateAndEnsureParam(params, {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 255 },
          description:
            'Optional client-generated idempotency key (max 255 chars) enabling safe retries on mutating requests',
        });
      }

      if (params.length > 0) {
        operation.parameters = params;
      }

      operation.responses = operation.responses ?? {};
      for (const errSpec of STANDARD_ERROR_STATUSES) {
        if (errSpec.authOnly && isPublic) {
          continue;
        }
        if (!operation.responses[errSpec.status]) {
          operation.responses[errSpec.status] = {
            description: errSpec.description,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponseDto' },
              },
            },
          };
        }
      }
    }
  }

  for (const schema of Object.values(document.components?.schemas ?? {})) {
    if (schema && !('$ref' in schema)) {
      applyDecimalFormatToSchemaObject(schema);
    }
  }

  return document;
}
