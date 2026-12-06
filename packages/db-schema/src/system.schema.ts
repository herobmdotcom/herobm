import {
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  uuid,
  jsonb,
  primaryKey,
  unique,
  index,
} from 'drizzle-orm/pg-core';
import { herobmCore } from './core.schema';

import { locations } from './inventory.schema';
import { taxPositions, taxCategories } from './tax.schema';
import { tradingTerms, customerGroups, supplierGroups } from './crm.schema';

export const outbox = herobmCore.table('outbox', {
  outboxId: uuid('outbox_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastError: text('last_error'),
});

export const emailStatusEnum = herobmCore.enum('email_status', [
  'pending',
  'sending',
  'sent',
  'failed',
  'dismissed',
]);

export const emailOutbox = herobmCore.table('email_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  entityType: text('entity_type'),
  entityId: uuid('entity_id'),
  toAddress: text('to_address').notNull(),
  replyTo: text('reply_to'),
  subject: text('subject').notNull(),
  htmlBody: text('html_body').notNull(),
  attachments:
    jsonb('attachments').$type<
      { filename: string; contentType: string; content?: string }[]
    >(),
  status: emailStatusEnum('status').notNull(),
  retries: integer('retries').notNull(),
  lastError: text('last_error'),
  nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
});

export const macros = herobmCore.table('macros', {
  macroId: uuid('macro_id').primaryKey().defaultRandom(),
  name: text('name').unique().notNull(),
  macroType: text('macro_type').notNull(),
  content: text('content').notNull(),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
  modifiedOn: timestamp('modified_on', { withTimezone: true }).defaultNow(),
});

export type DisplayDensity = 'comfortable' | 'compact';

export interface UserPreferences {
  density?: DisplayDensity;
  defaultLandingPage?: string;
  tablePageSize?: number;
  [key: string]: unknown;
}

export const userSettings = herobmCore.table('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.userId, { onDelete: 'cascade' }),
  dashboardConfig: jsonb('dashboard_config').$type<Record<string, unknown>>(),
  reportConfigs: jsonb('report_configs').$type<Record<string, unknown>>(),
  preferences: jsonb('preferences').$type<UserPreferences>(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const userEvents = herobmCore.table('user_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export interface PdfThemeConfig {
  primaryColor?: string;
  accentColor?: string;
  mutedColor?: string;
  borderColor?: string;
  tableHeaderFill?: string;
  fontFamily?: string;
  baseFontSizePt?: number;
}

export const tenantSettings = herobmCore.table('tenant_settings', {
  tenantSettingsId: uuid('tenant_settings_id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  addressLine1: text('address_line_1'),
  addressLine2: text('address_line_2'),
  city: text('city'),
  state: text('state'),
  country: text('country'),
  postCode: text('post_code'),
  email: text('email'),
  phone: text('phone'),
  website: text('website'),
  companyNumber: text('company_number'),
  taxNumber: text('tax_number'),
  logoUrl: text('logo_url'),
  bankName: text('bank_name'),
  bankAccountName: text('bank_account_name'),
  bankAccountNumber: text('bank_account_number'),
  bankSwiftBic: text('bank_swift_bic'),
  bankIban: text('bank_iban'),
  pdfThemeConfig: jsonb('pdf_theme_config').$type<PdfThemeConfig>(),
});

export const appSettings = herobmCore.table('app_settings', {
  settingsId: uuid('settings_id').primaryKey().defaultRandom(),
  defaultFulfillmentLocationId: uuid(
    'default_fulfillment_location_id',
  ).references(() => locations.locationId),
  defaultCustomerTermsId: uuid('default_customer_terms_id').references(
    () => tradingTerms.tradingTermsId,
  ),
  defaultSupplierTermsId: uuid('default_supplier_terms_id').references(
    () => tradingTerms.tradingTermsId,
  ),
  defaultCustomerTaxPositionId: uuid(
    'default_customer_tax_position_id',
  ).references(() => taxPositions.taxPositionId),
  defaultSupplierTaxPositionId: uuid(
    'default_supplier_tax_position_id',
  ).references(() => taxPositions.taxPositionId),
  defaultPurchaseTaxCategoryId: uuid(
    'default_purchase_tax_category_id',
  ).references(() => taxCategories.taxCategoryId),
  defaultSalesTaxCategoryId: uuid('default_sales_tax_category_id').references(
    () => taxCategories.taxCategoryId,
  ),
  inventoryValuationMethod: text('inventory_valuation_method').notNull(), // 'weighted_average' | 'fifo' | 'standard'
  inventoryAccountingMode: text('inventory_accounting_mode').notNull(), // 'periodic' | 'perpetual'
  allowNegativeInventory: boolean('allow_negative_inventory').notNull(),
  creditLimitBehavior: text('credit_limit_behavior').notNull(), // 'hard' (block creation) | 'soft' (allow draft, block dispatch)
  smtpHost: text('smtp_host'),
  smtpPort: integer('smtp_port'),
  smtpUser: text('smtp_user'),
  smtpPassEncrypted: text('smtp_pass_encrypted'),
  smtpFromAddress: text('smtp_from_address'),
  organizationTags: jsonb('organization_tags').$type<{ value: string; order: number }[]>(),
  organizationContactRoles: jsonb('organization_contact_roles').$type<
    { value: string; order: number }[]
  >(),
  opportunityContactRoles: jsonb('opportunity_contact_roles').$type<
    { value: string; order: number }[]
  >(),
  opportunityOrganizationRoles: jsonb('opportunity_organization_roles').$type<
    { value: string; order: number }[]
  >(),
  opportunityStages:
    jsonb('opportunity_stages').$type<{ value: string; order: number }[]>(),
  opportunityTypes:
    jsonb('opportunity_types').$type<{ value: string; order: number }[]>(),
  projectStages:
    jsonb('project_stages').$type<{ value: string; order: number }[]>(),
  referralModes:
    jsonb('referral_modes').$type<{ value: string; order: number }[]>(),
  activityTypes:
    jsonb('activity_types').$type<{ value: string; order: number }[]>(),
  salesAnalysisCodes:
    jsonb('sales_analysis_codes').$type<{ value: string; order: number }[]>(),
  apiRateLimit: numeric('api_rate_limit').notNull(),
  setupCompletedAt: timestamp('setup_completed_at', { withTimezone: true }),
  systemIdentifier: text('system_identifier'), // UUID generated on first boot for hardware locking
  activeLicenseKey: text('active_license_key'), // The raw JWT
  activeLicensePayload: jsonb('active_license_payload'), // Decoded payload cache
  taxProviderMappings: jsonb('tax_provider_mappings').$type<
    Record<string, string>
  >(),
  enrichmentProviderMappings: jsonb('enrichment_provider_mappings').$type<
    Record<string, Record<string, string>>
  >(),
});

export const pdfTemplates = herobmCore.table('pdf_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  template: text('template').notNull(),
  mockData: jsonb('mock_data').$type<Record<string, unknown>>(),
  contextResolver: text('context_resolver'),
  outputNamePattern: text('output_name_pattern'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const pdfTemplateHooks = herobmCore.table('pdf_template_hooks', {
  id: uuid('id').primaryKey().defaultRandom(),
  hookSlug: text('hook_slug').notNull().unique(),
  reportId: uuid('report_id')
    .references(() => pdfTemplates.id, { onDelete: 'cascade' })
    .notNull(),
  contextSlug: text('context_slug').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const pdfTemplateContexts = herobmCore.table(
  'pdf_template_contexts',
  {
    templateId: uuid('template_id')
      .references(() => pdfTemplates.id, { onDelete: 'cascade' })
      .notNull(),
    context: text('context').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.templateId, t.context] }),
  }),
);

export const customerGroupPdfHooks = herobmCore.table(
  'customer_group_pdf_hooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerGroupId: uuid('customer_group_id')
      .notNull()
      .references(() => customerGroups.customerGroupId, { onDelete: 'cascade' }),
    hookSlug: text('hook_slug').notNull(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => pdfTemplates.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('uq_customer_group_pdf_hooks_group_hook').on(
      table.customerGroupId,
      table.hookSlug,
    ),
    index('idx_customer_group_pdf_hooks_report_id').on(table.reportId),
  ],
);

export const supplierGroupPdfHooks = herobmCore.table(
  'supplier_group_pdf_hooks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    supplierGroupId: uuid('supplier_group_id')
      .notNull()
      .references(() => supplierGroups.supplierGroupId, { onDelete: 'cascade' }),
    hookSlug: text('hook_slug').notNull(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => pdfTemplates.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique('uq_supplier_group_pdf_hooks_group_hook').on(
      table.supplierGroupId,
      table.hookSlug,
    ),
    index('idx_supplier_group_pdf_hooks_report_id').on(table.reportId),
  ],
);

export const businessReports = herobmCore.table('business_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').unique().notNull(),
  name: text('name').notNull(),
  description: text('description'),
  dataSourceHook: text('data_source_hook').notNull(),
  uiConfig: jsonb('ui_config').$type<Record<string, unknown>>().notNull(),
  isSystem: boolean('is_system').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const warehouseEvents = herobmCore.table('warehouse_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const masterDataEvents = herobmCore.table('master_data_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const inventoryEvents = herobmCore.table('inventory_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const systemEvents = herobmCore.table('system_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const businessReportEvents = herobmCore.table('business_report_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const emailEvents = herobmCore.table('email_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const integrationEvents = herobmCore.table('integration_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const groupEvents = herobmCore.table('group_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  eventType: text('event_type').notNull(),
  entityDisplayName: text('entity_display_name'),
  payload: jsonb('payload'),
  actor: text('actor'),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const dashboardTimeline = herobmCore
  .view('dashboard_timeline', {
    eventId: uuid('event_id'),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    eventType: text('event_type'),
    entityDisplayName: text('entity_display_name'),
    payload: jsonb('payload'),
    actor: text('actor'),
    createdOn: timestamp('created_on', { withTimezone: true }),
  })
  .existing();

export const apiKeys = herobmCore.table(
  'api_keys',
  {
    apiKeyId: uuid('api_key_id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    keyHash: text('key_hash').notNull(),
    prefix: text('prefix').notNull(),
    role: text('role').notNull(),
    isActive: boolean('is_active').notNull(),
    scopes: jsonb('scopes').$type<{ resource: string; action: string }[] | null>(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
  },
  (table) => [index('idx_api_keys_prefix').on(table.prefix)],
);

export const webhooks = herobmCore.table('webhooks', {
  webhookId: uuid('webhook_id').primaryKey().defaultRandom(),
  targetUrl: text('target_url').notNull(),
  eventTypes: jsonb('event_types').notNull(),
  secretKey: text('secret_key').notNull(),
  previousSecretKey: text('previous_secret_key'),
  previousSecretExpiresAt: timestamp('previous_secret_expires_at', {
    withTimezone: true,
  }),
  description: text('description'),
  isActive: boolean('is_active').notNull(),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
});

export const webhookDeliveryStatusEnum = herobmCore.enum(
  'webhook_delivery_status',
  ['pending', 'succeeded', 'failed', 'dead_letter'],
);

export const webhookDeliveries = herobmCore.table(
  'webhook_deliveries',
  {
    deliveryId: uuid('delivery_id').primaryKey().defaultRandom(),
    outboxId: uuid('outbox_id').references(() => outbox.outboxId, {
      onDelete: 'cascade',
    }),
    webhookId: uuid('webhook_id')
      .notNull()
      .references(() => webhooks.webhookId, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    status: webhookDeliveryStatusEnum('status')
      .$type<'pending' | 'succeeded' | 'failed' | 'dead_letter'>()
      .notNull(),
    attemptCount: integer('attempt_count').notNull(),
    httpStatus: integer('http_status'),
    latencyMs: integer('latency_ms'),
    responseSnippet: text('response_snippet'),
    lastError: text('last_error'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdOn: timestamp('created_on', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_webhook_deliveries_webhook_created').on(
      table.webhookId,
      table.createdOn,
    ),
    index('idx_webhook_deliveries_outbox_id').on(table.outboxId),
    index('idx_webhook_deliveries_status').on(table.status),
  ],
);

export const casbinRule = herobmCore.table('casbin_rule', {
  id: uuid('id').primaryKey().defaultRandom(),
  ptype: text('ptype').notNull(),
  v0: text('v0'),
  v1: text('v1'),
  v2: text('v2'),
  v3: text('v3'),
  v4: text('v4'),
  v5: text('v5'),
});

export const integrations = herobmCore.table('integrations', {
  integrationId: uuid('integration_id').primaryKey().defaultRandom(),
  provider: text('provider').unique().notNull(),
  config: jsonb('config').notNull(),
  isActive: boolean('is_active').notNull(),
  createdOn: timestamp('created_on', { withTimezone: true }).defaultNow(),
  modifiedOn: timestamp('modified_on', { withTimezone: true }).defaultNow(),
});

export const pipelineJobs = herobmCore.table('_pipeline_jobs', {
  jobId: text('job_id').primaryKey(),
  type: text('type').notNull(),
  status: text('status').notNull(),
  configJson: jsonb('config_json').$type<{
    legacyInvoicesPaidBeforeDate?: string;
    glCutoffMode?: 'start_of_month' | 'current_date';
    glImportMode?: 'full' | 'codes_only' | 'none';
  }>(),
  progressJson: jsonb('progress_json'),
  logsJson: jsonb('logs_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const users = herobmCore.table('users', {
  userId: uuid('user_id').primaryKey().defaultRandom(),
  username: text('username').unique().notNull(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  email: text('email'),
  role: text('role').notNull(), // admin | sales | warehouse | procurement
  isActive: boolean('is_active').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const userTwoFactor = herobmCore.table('user_two_factor', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.userId, { onDelete: 'cascade' }),
  secretEncrypted: text('secret_encrypted').notNull(),
  isEnabled: boolean('is_enabled').notNull(),
  backupCodes:
    jsonb('backup_codes')
      .$type<{ hash: string; usedAt?: string }[]>()
      .notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const idempotencyKeys = herobmCore.table(
  'idempotency_keys',
  {
    actor: text('actor').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    state: text('state').$type<'in_progress' | 'completed'>().notNull(),
    statusCode: integer('status_code'),
    responseBody: jsonb('response_body'),
    createdOn: timestamp('created_on', { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.actor, table.idempotencyKey] }),
    index('idx_idempotency_keys_expires_at').on(table.expiresAt),
  ],
);
