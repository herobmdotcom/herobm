import {
  activities,
  appSettings,
  costCenters,
  customers,
  glAccounts,
  GLReportCategory,
  glSettings,
  organizations,
  pdfTemplateContexts,
  pdfTemplateHooks,
  pdfTemplates,
  products,
  suppliers,
  taxCategories,
  tenantSettings,
  tradingTerms,
  uomDictionary,
  users,
} from '@herobm/db-schema';
import {
  CUSTOMER_STATE,
  DEFAULT_OPPORTUNITY_CONTACT_ROLES,
  DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES,
  DEFAULT_OPPORTUNITY_STAGES,
  DEFAULT_OPPORTUNITY_TYPES,
  DEFAULT_ORGANIZATION_CONTACT_ROLES,
  DEFAULT_ORGANIZATION_TAGS,
  DEFAULT_PROJECT_STAGES,
  DEFAULT_REFERRAL_MODES,
  ORGANIZATION_STATE,
  PRODUCT_STATE,
  SUPPLIER_STATE,
  SystemResource,
} from '@herobm/shared';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { eq, sql } from 'drizzle-orm';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import type { SeedDB } from '../run';

const NAMESPACE_COA = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

function uuidv5(name: string, namespace: string): string {
  const nsBuffer = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const nameBuffer = Buffer.from(name, 'utf8');
  const hash = crypto
    .createHash('sha1')
    .update(nsBuffer)
    .update(nameBuffer)
    .digest();

  hash[6] = (hash[6] & 0x0f) | 0x50; // set version 5
  hash[8] = (hash[8] & 0x3f) | 0x80; // set variant 1

  return [
    hash.toString('hex', 0, 4),
    hash.toString('hex', 4, 6),
    hash.toString('hex', 6, 8),
    hash.toString('hex', 8, 10),
    hash.toString('hex', 10, 16),
  ].join('-');
}

const ROOT_TYPE_MAP: Record<string, string> = {
  Asset: 'asset',
  Liability: 'liability',
  Equity: 'equity',
  Income: 'revenue',
  Expense: 'expense',
};

const GST_TYPE_MAP: Record<string, string> = {
  gst_applies: 'tax_applies',
};

// Generic seed utility that takes any drizzle DB (postgres or pglite)
export async function runCoreSeeds(db: SeedDB, dryRun = false) {
  if (dryRun) {
    console.log('Dry run mode -- no data will be written.');
  }

  await seedCasbinPolicies(db, dryRun);
  await seedUsers(db, dryRun);
  await seedBaseGlSettings(db, dryRun);
  await seedSystemEntities(db, dryRun);
  await seedOrganization(db, dryRun);

  await seedAppSettings(db, dryRun);
  await seedFinancialDimensions(db, dryRun);
  await seedReports(db, dryRun);

  cleanupSetupCurrency();

  console.log('\nDone.');
}

async function seedCasbinPolicies(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed standard casbin policies');
    return;
  }

  const { casbinRule } = await import('@herobm/db-schema');

  const existingSet = new Set();

  if (!dryRun) {
    console.log(
      '  Wiping all existing Casbin rules for Deny-Override migration...',
    );
    await db.delete(casbinRule);
  }

  const policies = [
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.CUSTOMERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.CRM,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PRODUCTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.INVENTORY,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SALES_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SALES_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.WORK_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PROJECTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SUPPLIERS,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.DASHBOARD,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SETTINGS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.REPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.BUSINESS_REPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.PAYMENTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.CREDIT_CONTROL,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.FISCAL_PERIODS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.DASHBOARD,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.DASHBOARD,
      v2: 'write',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.REPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.REPORT,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.REPORT,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.BUSINESS_REPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.BUSINESS_REPORT,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.BUSINESS_REPORT,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CUSTOMERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CUSTOMERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CUSTOMERS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CRM,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CRM,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CRM,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CRM,
      v2: 'delete',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PRODUCTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PRODUCTS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PRODUCTS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_ORDERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_ORDERS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_ORDERS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_RETURNS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_RETURNS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_RETURNS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WORK_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WORK_ORDERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WORK_ORDERS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WORK_ORDERS,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PROJECTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PROJECTS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PROJECTS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PROJECTS,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SUPPLIERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SUPPLIERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SUPPLIERS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.INVENTORY,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.INVENTORY,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.INVENTORY,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.INVENTORY,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.USERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.USERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.USERS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.ROLES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.ROLES,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.ROLES,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SETTINGS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SETTINGS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SETTINGS,
      v2: 'archive',
      v3: 'allow',
    },

    { ptype: 'p', v0: 'admin', v1: SystemResource.GL, v2: 'read', v3: 'allow' },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.GL,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.FISCAL_PERIODS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.FISCAL_PERIODS,
      v2: 'write',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PAYMENTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PAYMENTS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PAYMENTS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.PAYMENTS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SYSTEM_LOGS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SYSTEM_LOGS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SYSTEM_LOGS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.IMPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.IMPORT,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.IMPORT,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.API_KEYS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.API_KEYS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.API_KEYS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WEBHOOKS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WEBHOOKS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.WEBHOOKS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.EVENTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.EVENTS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.EVENTS,
      v2: 'archive',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.DATA_EXPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.DATA_EXPORT,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.BULK_WRITE,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.BULK_WRITE,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CREDIT_CONTROL,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.CREDIT_CONTROL,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.CREDIT_CONTROL,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.CREDIT_CONTROL,
      v2: 'write',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.GL,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.GL,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.FISCAL_PERIODS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.FISCAL_PERIODS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PAYMENTS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PAYMENTS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.SALES_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.SALES_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'invoice',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.CUSTOMERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.SALES_ORDERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.SALES_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.SALES_RETURNS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.SALES_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'sales',
      v1: SystemResource.PAYMENTS,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.SALES_ORDERS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.SALES_RETURNS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'handle',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.INVENTORY,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'warehouse',
      v1: SystemResource.INVENTORY,
      v2: 'handle',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.SUPPLIERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'procurement',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'invoice',
      v3: 'allow',
    },

    { ptype: 'g', v0: 'admin', v1: 'viewer' },
    { ptype: 'g', v0: 'finance', v1: 'viewer' },
    { ptype: 'g', v0: 'sales', v1: 'viewer' },
    { ptype: 'g', v0: 'warehouse', v1: 'viewer' },
    { ptype: 'g', v0: 'procurement', v1: 'viewer' },
    { ptype: 'g', v0: 'agent', v1: 'viewer' },

    // Agent read-only access globally
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.CUSTOMERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.PRODUCTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.INVENTORY,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SALES_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SALES_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.PURCHASE_ORDERS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.PURCHASE_RETURNS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SUPPLIERS,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.GOODS_RECEIVED,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.DASHBOARD,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SETTINGS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.REPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.BUSINESS_REPORT,
      v2: 'read',
      v3: 'allow',
    },

    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.PAYMENTS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.SYSTEM_LOGS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.IMPORT,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.API_KEYS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.WEBHOOKS,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.ROLES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'agent',
      v1: SystemResource.USERS,
      v2: 'read',
      v3: 'allow',
    },
    { ptype: 'p', v0: 'agent', v1: SystemResource.GL, v2: 'read', v3: 'allow' },
  ];

  policies.push(
    // sales-credit-notes: viewer=read, admin=read+invoice, finance=read+invoice
    // Creating/posting credit notes is a financial action (GL reversal) → invoice only
    {
      ptype: 'p',
      v0: 'viewer',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'write',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'archive',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'admin',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'invoice',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.SALES_CREDIT_NOTES,
      v2: 'invoice',
      v3: 'allow',
    },
    // purchase-debit-notes: finance read+write
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'read',
      v3: 'allow',
    },
    {
      ptype: 'p',
      v0: 'finance',
      v1: SystemResource.PURCHASE_DEBIT_NOTES,
      v2: 'write',
      v3: 'allow',
    },
  );
  const toInsert = policies.filter(
    (p: {
      ptype?: string;
      v0?: string | null;
      v1?: string | null;
      v2?: string | null;
      v3?: string | null;
      v4?: string | null;
      v5?: string | null;
    }) => {
      const key = [
        p.ptype || '',
        p.v0 || '',
        p.v1 || '',
        p.v2 || '',
        p.v3 || '',
        p.v4 || '',
        p.v5 || '',
      ].join('|');
      return !existingSet.has(key);
    },
  );

  if (toInsert.length > 0) {
    await db.insert(casbinRule).values(toInsert);
    console.log(`  Seeded ${toInsert.length} new Casbin policies`);
  } else {
    console.log('  All standard Casbin policies already seeded.');
  }
}

async function seedUsers(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed user: admin');
    return;
  }

  let adminPass = process.env.ADMIN_PASSWORD || process.env.DEV_ADMIN_PASSWORD;
  if (adminPass) {
    adminPass = adminPass.trim();
  }
  let generated = false;

  if (!adminPass) {
    adminPass = crypto.randomBytes(16).toString('hex');
    generated = true;
  }

  const hash = await bcrypt.hash(adminPass, 10);
  await db
    .insert(users)
    .values({
      username: 'admin',
      passwordHash: hash,
      role: 'admin',
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.username,
      set: { passwordHash: hash, role: 'admin', isActive: true },
    });

  console.log('  Seeded users: admin');

  if (generated) {
    console.log(
      '\n=============================================================',
    );
    console.log('  [SECURE] Generated Admin Password:');
    console.log(`  ${adminPass}`);
    console.log('  Please save this password, it will not be shown again.');
    console.log(
      '=============================================================\n',
    );
  }
}

async function seedSystemEntities(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log(
      "  [DRY RUN] Would seed UOM 'EA', SYSTEM-CUSTOM-LINE product, and WALK-IN customer",
    );
    return;
  }

  const [existingGl] = await db
    .select({ baseCurrency: glSettings.baseCurrency })
    .from(glSettings)
    .limit(1);
  const baseCurrency =
    existingGl?.baseCurrency || (await resolveInitialCurrency());
  const standardUoms = [
    { uomCode: 'EA', description: 'Each', category: 'goods' },
    { uomCode: 'BOX', description: 'Box', category: 'goods' },
    { uomCode: 'KG', description: 'Kilograms', category: 'goods' },
    { uomCode: 'SET', description: 'Complete Set', category: 'goods' },
    { uomCode: 'KIT', description: 'Manufactured Kit', category: 'goods' },
    { uomCode: 'PALLET', description: 'Shipping Pallet', category: 'goods' },
    { uomCode: 'HR', description: 'Hourly Rate', category: 'service' },
    { uomCode: 'HOUR', description: 'Labor Hours', category: 'service' },
    { uomCode: 'DAY', description: 'Daily Rate', category: 'service' },
    {
      uomCode: 'JOB',
      description: 'Fixed Job / Deliverable',
      category: 'service',
    },
  ];

  for (const uom of standardUoms) {
    await db
      .insert(uomDictionary)
      .values(uom)
      .onConflictDoUpdate({
        target: uomDictionary.uomCode,
        set: { description: uom.description, category: uom.category },
      });
  }

  await db
    .insert(products)
    .values({
      productId: '00000000-0000-4000-8000-000000000000',
      productNumber: 'SYSTEM-CUSTOM-LINE',
      name: 'Custom Line Product',
      productType: 'non-stock',
      baseUom: 'EA',
      stateCode: PRODUCT_STATE.ACTIVE,
      source: 'app',
      structureType: 'standard',
      createdBy: 'system',
    })
    .onConflictDoUpdate({
      target: products.productNumber,
      set: {
        name: 'Custom Line Product',
        productType: 'non-stock',
        baseUom: 'EA',
      },
    });

  const walkInOrganizationId = '00000000-0000-4000-8000-000000000002';
  const walkInCustomerId = '00000000-0000-4000-8000-000000000001';

  await db
    .insert(organizations)
    .values({
      organizationId: walkInOrganizationId,
      name: 'Walk-In Customer',
      headquartersAddressLine1: 'Over-the-counter collection',
      isTaxRegistered: false,
      stateCode: ORGANIZATION_STATE.ACTIVE,
    })
    .onConflictDoUpdate({
      target: organizations.organizationId,
      set: {
        name: 'Walk-In Customer',
        stateCode: ORGANIZATION_STATE.ACTIVE,
      },
    });

  await db
    .insert(customers)
    .values({
      customerId: walkInCustomerId,
      organizationId: walkInOrganizationId,
      customerNumber: 'WALK-IN',
      currencyCode: sql<string>`COALESCE((SELECT base_currency FROM herobm_core.gl_settings LIMIT 1), ${baseCurrency})`,
      creditLimit: '0',
      stateCode: CUSTOMER_STATE.ACTIVE,
      source: 'app',
      createdBy: 'system',
    })
    .onConflictDoUpdate({
      target: customers.customerId,
      set: {
        customerNumber: 'WALK-IN',
        stateCode: CUSTOMER_STATE.ACTIVE,
      },
    });

  console.log(
    "  Seeded UOM 'EA', SYSTEM-CUSTOM-LINE product, and WALK-IN customer",
  );
}

async function seedFinancialDimensions(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log("  [DRY RUN] Would seed default '00' Cost Center and Activity");
    return;
  }

  const ccId = uuidv5('DIM_CC_00', NAMESPACE_COA);
  const actId = uuidv5('DIM_ACT_00', NAMESPACE_COA);

  await db
    .insert(costCenters)
    .values({
      costCenterId: ccId,
      code: '00',
      name: 'Default',
      isSystem: true,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: costCenters.code,
      set: { name: 'Default', isSystem: true, isActive: true },
    });

  await db
    .insert(activities)
    .values({
      activityId: actId,
      code: '00',
      name: 'Default',
      isSystem: true,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: activities.code,
      set: { name: 'Default', isSystem: true, isActive: true },
    });

  console.log("  Seeded default '00' dimensions (Cost Center, Activity)");

  await db.update(glSettings).set({
    defaultCostCenterId: ccId,
    defaultActivityId: actId,
  });
}

async function seedOrganization(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log(
      '  [DRY RUN] Would seed fallback tenant settings if none exists',
    );
    return;
  }

  const existing = await db.select().from(tenantSettings).limit(1);
  if (existing.length > 0) {
    console.log('  SKIP: Tenant settings record already exists.');
    return;
  }

  await db
    .insert(tenantSettings)
    .values({
      tenantSettingsId: '00000000-0000-4000-8000-000000000000',
      name: 'My Company',
    })
    .onConflictDoNothing();

  console.log('  Seeded default tenant settings (fallback)');
}

async function seedAppSettings(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed default app_settings');
    return;
  }

  const existing = await db.select().from(appSettings).limit(1);
  if (existing.length > 0) {
    const row = existing[0];
    const currentRoles =
      (row.organizationContactRoles as Array<{
        value: string;
        order: number;
        isSystem?: boolean;
      }>) || [];
    if (currentRoles.length === 0) {
      await db.update(appSettings).set({
        organizationContactRoles: DEFAULT_ORGANIZATION_CONTACT_ROLES,
      });
      console.log(
        '  Updated existing app_settings with default organizationContactRoles.',
      );
    } else {
      // Ensure all canonical organization contact roles exist and have isSystem: true
      let rolesModified = false;
      const updatedRoles = currentRoles.map((r) => {
        const canonical = DEFAULT_ORGANIZATION_CONTACT_ROLES.find(
          (def) => def.value.toLowerCase() === r.value.toLowerCase(),
        );
        if (canonical?.isSystem && !r.isSystem) {
          rolesModified = true;
          return { ...r, isSystem: true };
        }
        return r;
      });

      const missingRoles = DEFAULT_ORGANIZATION_CONTACT_ROLES.filter(
        (def) =>
          !updatedRoles.some(
            (r) => r.value.toLowerCase() === def.value.toLowerCase(),
          ),
      );
      if (missingRoles.length > 0) {
        rolesModified = true;
        let maxOrder = updatedRoles.reduce(
          (max, r) => Math.max(max, Number(r.order) || 0),
          0,
        );
        for (const missing of missingRoles) {
          maxOrder += 1;
          updatedRoles.push({
            value: missing.value,
            order: maxOrder,
            isSystem: missing.isSystem,
          });
        }
      }

      if (rolesModified) {
        await db
          .update(appSettings)
          .set({ organizationContactRoles: updatedRoles });
        console.log(
          `  Updated canonical roles in app_settings.organizationContactRoles.`,
        );
      }
    }
    if (!row.salesAnalysisCodes || row.salesAnalysisCodes.length === 0) {
      await db.update(appSettings).set({
        salesAnalysisCodes: [
          { value: 'DEFAULT', order: 1 },
          { value: 'PROMO', order: 2 },
          { value: 'WHOLESALE', order: 3 },
          { value: 'RETAIL', order: 4 },
        ],
      });
      console.log(
        '  Updated existing app_settings with default salesAnalysisCodes.',
      );
    }
    if (!row.opportunityStages || row.opportunityStages.length === 0) {
      await db.update(appSettings).set({
        opportunityStages: DEFAULT_OPPORTUNITY_STAGES,
      });
      console.log(
        '  Updated existing app_settings with default opportunityStages.',
      );
    }
    if (!row.opportunityTypes || row.opportunityTypes.length === 0) {
      await db.update(appSettings).set({
        opportunityTypes: DEFAULT_OPPORTUNITY_TYPES,
      });
      console.log(
        '  Updated existing app_settings with default opportunityTypes.',
      );
    }
    if (
      !row.opportunityContactRoles ||
      row.opportunityContactRoles.length === 0
    ) {
      await db.update(appSettings).set({
        opportunityContactRoles: DEFAULT_OPPORTUNITY_CONTACT_ROLES,
      });
      console.log(
        '  Updated existing app_settings with default opportunityContactRoles.',
      );
    }
    if (
      !row.opportunityOrganizationRoles ||
      row.opportunityOrganizationRoles.length === 0
    ) {
      await db.update(appSettings).set({
        opportunityOrganizationRoles: DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES,
      });
      console.log(
        '  Updated existing app_settings with default opportunityOrganizationRoles.',
      );
    } else {
      let orgRolesModified = false;
      const currentOrgRoles = (
        row.opportunityOrganizationRoles as Array<{
          value: string;
          order: number;
          isSystem?: boolean;
        }>
      ).map((r) => {
        // Migrate 'Client' -> 'Customer'
        if (r.value.toLowerCase() === 'client') {
          orgRolesModified = true;
          return { ...r, value: 'Customer', isSystem: true };
        }
        return r;
      });

      const updatedOrgRoles = currentOrgRoles.map((r) => {
        const canonical = DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES.find(
          (def) => def.value.toLowerCase() === r.value.toLowerCase(),
        );
        if (canonical?.isSystem && !r.isSystem) {
          orgRolesModified = true;
          return { ...r, isSystem: true };
        }
        return r;
      });

      const missingOrgRoles = DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES.filter(
        (def) =>
          !updatedOrgRoles.some(
            (r) => r.value.toLowerCase() === def.value.toLowerCase(),
          ),
      );
      if (missingOrgRoles.length > 0) {
        orgRolesModified = true;
        let maxOrder = updatedOrgRoles.reduce(
          (max, r) => Math.max(max, Number(r.order) || 0),
          0,
        );
        for (const missing of missingOrgRoles) {
          maxOrder += 1;
          updatedOrgRoles.push({
            value: missing.value,
            order: maxOrder,
            isSystem: missing.isSystem,
          });
        }
      }

      if (orgRolesModified) {
        await db
          .update(appSettings)
          .set({ opportunityOrganizationRoles: updatedOrgRoles });
        console.log(
          `  Updated canonical roles in app_settings.opportunityOrganizationRoles.`,
        );
      }
    }
    if (!row.organizationTags || row.organizationTags.length === 0) {
      await db.update(appSettings).set({
        organizationTags: DEFAULT_ORGANIZATION_TAGS,
      });
      console.log(
        '  Updated existing app_settings with default organizationTags.',
      );
    }
    if (!row.referralModes || row.referralModes.length === 0) {
      await db.update(appSettings).set({
        referralModes: DEFAULT_REFERRAL_MODES,
      });
      console.log(
        '  Updated existing app_settings with default referralModes.',
      );
    }
    if (!row.projectStages || row.projectStages.length === 0) {
      await db.update(appSettings).set({
        projectStages: DEFAULT_PROJECT_STAGES,
      });
      console.log(
        '  Updated existing app_settings with default projectStages.',
      );
    }
    return;
  }

  const now = new Date();
  const timeHex = now.getTime().toString(16).padStart(12, '0');
  const sid = `${crypto.randomUUID()}-${timeHex}`;

  await db
    .insert(appSettings)
    .values({
      inventoryValuationMethod: 'weighted_average',
      inventoryAccountingMode: 'perpetual',
      allowNegativeInventory: false,
      creditLimitBehavior: 'soft',
      setupCompletedAt: now,
      systemIdentifier: sid,
      organizationContactRoles: DEFAULT_ORGANIZATION_CONTACT_ROLES,
      opportunityStages: DEFAULT_OPPORTUNITY_STAGES,
      opportunityTypes: DEFAULT_OPPORTUNITY_TYPES,
      projectStages: DEFAULT_PROJECT_STAGES,
      opportunityContactRoles: DEFAULT_OPPORTUNITY_CONTACT_ROLES,
      opportunityOrganizationRoles: DEFAULT_OPPORTUNITY_ORGANIZATION_ROLES,
      organizationTags: DEFAULT_ORGANIZATION_TAGS,
      referralModes: DEFAULT_REFERRAL_MODES,
      salesAnalysisCodes: [
        { value: 'DEFAULT', order: 1 },
        { value: 'PROMO', order: 2 },
        { value: 'WHOLESALE', order: 3 },
        { value: 'RETAIL', order: 4 },
      ],
      apiRateLimit: '100',
    })
    .onConflictDoNothing();

  console.log('  Seeded default app_settings');
}

interface CoaNode {
  account_number?: string;
  root_type?: string;
  report_category?: string;
  is_group?: number;
  children?: Record<string, CoaNode>;
}

interface CoaInsertRow {
  code: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  reportCategory: GLReportCategory | null;
  parentCode: string | null;
  isGroup: boolean;
}

export interface TaxCategoriesAndTermsSettings {
  gst_categories?: Array<{
    code: string;
    title: string;
    type: string;
    rate: number;
    is_default?: boolean;
  }>;
  trading_terms?: Array<{
    code: string;
    description: string;
    days: number;
    type: string;
  }>;
  base_currency?: string;
  fiscal_year_start_month?: number;
  defaults?: Record<string, string>;
}

function loadCoaSettings(
  prefix = 'au_standard',
): TaxCategoriesAndTermsSettings | null {
  const p = path.join(
    __dirname,
    '..',
    '..',
    'gl',
    'charts',
    `${prefix}_settings.json`,
  );
  if (!fs.existsSync(p)) return null;
  return JSON.parse(
    fs.readFileSync(p, 'utf-8'),
  ) as TaxCategoriesAndTermsSettings;
}

export function getInitialCurrency(): string {
  if (process.env.HOME_CURRENCY) {
    return process.env.HOME_CURRENCY.trim().toUpperCase();
  }
  let cur = __dirname;
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(cur, '.setup_currency');
    if (fs.existsSync(candidate)) {
      try {
        const val = fs.readFileSync(candidate, 'utf-8').trim().toUpperCase();
        if (val) return val;
      } catch {
        // Fallback
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  throw new Error(
    'Initial currency is not configured. A home currency must be specified via HOME_CURRENCY environment variable or .setup_currency during installation.',
  );
}

export function cleanupSetupCurrency(): void {
  try {
    let cur = __dirname;
    for (let i = 0; i < 8; i++) {
      const candidate = path.join(cur, '.setup_currency');
      if (fs.existsSync(candidate)) {
        fs.unlinkSync(candidate);
        break;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {
    // Ignore cleanup error
  }
}

function persistSetupCurrencyFile(currency: string): void {
  try {
    let cur = __dirname;
    for (let i = 0; i < 8; i++) {
      if (
        fs.existsSync(path.join(cur, 'package.json')) &&
        fs.existsSync(path.join(cur, 'Makefile'))
      ) {
        fs.writeFileSync(
          path.join(cur, '.setup_currency'),
          `${currency}\n`,
          'utf-8',
        );
        break;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {
    // Ignore error writing setup currency file
  }
}

export async function promptUserForCurrency(): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const ask = (promptText: string): Promise<string> =>
    new Promise((resolve) => rl.question(promptText, resolve));

  try {
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      const answer = await ask(
        attempts === 1
          ? '\nInitial home currency is not configured. Please enter home currency (ISO Code, e.g. AUD, USD, EUR, GBP): '
          : 'Please enter a valid 3-letter currency code (e.g. AUD, USD, EUR, GBP): ',
      );
      const code = (answer || '').trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(code)) {
        persistSetupCurrencyFile(code);
        console.log(`  Configured initial currency: ${code}`);
        return code;
      }
      console.log(
        `\x1b[31mError: "${answer}" is not a valid 3-letter currency code.\x1b[0m`,
      );
    }
    throw new Error('Failed to obtain a valid currency code after 3 attempts.');
  } finally {
    rl.close();
  }
}

export async function resolveInitialCurrency(
  prompter?: () => Promise<string>,
): Promise<string> {
  if (process.env.HOME_CURRENCY) {
    return process.env.HOME_CURRENCY.trim().toUpperCase();
  }

  // 1. Check .setup_currency on disk
  let cur = __dirname;
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(cur, '.setup_currency');
    if (fs.existsSync(candidate)) {
      try {
        const val = fs.readFileSync(candidate, 'utf-8').trim().toUpperCase();
        if (val && val.length === 3) return val;
      } catch {
        // Fallback
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }

  // 2. Ask user interactively if prompter provided or in an interactive terminal
  if (prompter) {
    return await prompter();
  }

  const isInteractive =
    Boolean(process.stdin.isTTY) &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID &&
    !process.env.CI;

  if (isInteractive) {
    return await promptUserForCurrency();
  }

  throw new Error(
    'Initial currency is not configured. A home currency must be specified via .setup_currency during installation or interactive prompt.',
  );
}

async function seedBaseGlSettings(db: SeedDB, dryRun: boolean) {
  const [existingGl] = await db
    .select({ baseCurrency: glSettings.baseCurrency })
    .from(glSettings)
    .limit(1);
  const baseCurrency =
    existingGl?.baseCurrency || (await resolveInitialCurrency());
  if (dryRun) {
    console.log('  [DRY RUN] Would seed base gl_settings');
    return;
  }

  const existing = await db.select().from(glSettings).limit(1);
  if (existing.length > 0) {
    console.log('  SKIP: gl_settings record already exists.');
    return;
  }

  await db
    .insert(glSettings)
    .values({
      settingsId: '4e185bce-d31a-4caa-8462-73c261864eff', // Use same constant ID
      fiscalYearStartMonth: 7, // default
      baseCurrency,
      bankMatchDateToleranceDays: 3,
      revenueRoutingPrecedence: 'product_first',
      expenseRoutingPrecedence: 'product_first',
    })
    .onConflictDoNothing();

  console.log(
    `  Seeded base gl_settings (without accounts, baseCurrency: ${baseCurrency})`,
  );
}

export async function seedCoaAccounts(
  db: SeedDB,
  dryRun: boolean,
  prefix = 'au_standard',
) {
  const coaPath = path.join(
    __dirname,
    '..',
    '..',
    'gl',
    'charts',
    `${prefix}.json`,
  );
  if (!fs.existsSync(coaPath)) {
    console.log(`  SKIP: COA file not found at ${coaPath}`);
    return;
  }

  const coa = JSON.parse(fs.readFileSync(coaPath, 'utf-8'));

  if (dryRun) {
    console.log(
      `  [DRY RUN] Would seed Chart of Customers from ${prefix}.json`,
    );
    return;
  }

  const existing = await db.select().from(glAccounts).limit(1);
  if (existing.length > 0) {
    console.log('  SKIP: GL customers already exist');
    return;
  }

  let autoCode = 100;
  const insertRows: CoaInsertRow[] = [];

  function walk(
    nodes: Record<string, CoaNode>,
    parentCode: string | null,
    inheritedType: string | null,
  ) {
    for (const [name, node] of Object.entries(nodes)) {
      const accountType = (ROOT_TYPE_MAP[node.root_type || ''] ||
        inheritedType ||
        'asset') as CoaInsertRow['accountType'];
      const code = node.account_number || String(autoCode++);
      const isGroup = node.is_group === 1 || !!node.children;

      const reportCategory = (node.report_category ||
        null) as CoaInsertRow['reportCategory'];

      insertRows.push({
        code,
        name,
        accountType,
        reportCategory,
        parentCode,
        isGroup,
      });

      if (node.children) {
        walk(node.children, code, accountType);
      }
    }
  }

  walk(coa.tree || {}, null, null);

  for (const row of insertRows) {
    const detId = uuidv5(row.code, NAMESPACE_COA);
    await db
      .insert(glAccounts)
      .values({
        glAccountId: detId,
        accountCode: row.code,
        name: row.name,
        accountType: row.accountType,
        reportCategory: row.reportCategory,
        isGroup: row.isGroup,
        isSystem: true,
        currencyCode: prefix === 'us_standard' ? 'USD' : 'AUD', // testData
        isBankAccount: false,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: glAccounts.accountCode,
        set: {
          name: row.name,
          accountType: row.accountType,
          reportCategory: row.reportCategory,
          isGroup: row.isGroup,
        },
      });
  }

  for (const row of insertRows) {
    if (row.parentCode) {
      const parentId = uuidv5(row.parentCode, NAMESPACE_COA);
      await db
        .update(glAccounts)
        .set({ parentAccountId: parentId })
        .where(eq(glAccounts.accountCode, row.code));
    }
  }

  console.log(
    `  Seeded ${insertRows.length} GL customers from au_standard.json`,
  );
}

export async function seedTaxCategoriesAndTerms(
  db: SeedDB,
  settings: TaxCategoriesAndTermsSettings,
  dryRun = false,
) {
  const categories = settings.gst_categories || [];
  const terms = settings.trading_terms || [];

  if (dryRun) {
    console.log(
      `  [DRY RUN] Would seed ${categories.length} tax categories and ${terms.length} trading terms`,
    );
    return;
  }

  for (const cat of categories) {
    const detId = uuidv5('GST_CAT_' + cat.code, NAMESPACE_COA);
    const type = GST_TYPE_MAP[cat.type] || cat.type;
    await db
      .insert(taxCategories)
      .values({
        taxCategoryId: detId,
        code: cat.code,
        title: cat.title,
        type: type,
        rate: cat.rate.toString(),
      })
      .onConflictDoUpdate({
        target: taxCategories.code,
        set: {
          title: cat.title,
          type: type,
          rate: cat.rate.toString(),
        },
      });
  }
  console.log(`  Seeded ${categories.length} tax categories`);

  for (const term of terms) {
    const detId = uuidv5('TERM_' + term.code, NAMESPACE_COA);
    await db
      .insert(tradingTerms)
      .values({
        tradingTermsId: detId,
        code: term.code,
        description: term.description,
        days: term.days,
        type: term.type,
        source: 'app',
        isActive: true,
      })
      .onConflictDoUpdate({
        target: tradingTerms.code,
        set: {
          description: term.description,
          days: term.days,
          type: term.type,
        },
      });
  }
  console.log(`  Seeded ${terms.length} trading terms`);
}

export async function seedCoaSettings(
  db: SeedDB,
  dryRun: boolean,
  prefix = 'au_standard',
) {
  const settings = loadCoaSettings(prefix);
  if (!settings) {
    console.log('  SKIP: No COA settings file found.');
    return;
  }

  await seedTaxCategoriesAndTerms(db, settings, dryRun);

  interface CoaCategory {
    code: string;
    title: string;
    type: string;
    rate: number;
    is_default?: boolean;
  }

  interface CoaTerm {
    code: string;
    description: string;
    days: number;
    type: string;
  }

  const categories: CoaCategory[] = settings.gst_categories || [];
  const terms: CoaTerm[] = settings.trading_terms || [];
  const defaultTaxCat = categories.find((c) => c.is_default) || categories[0];
  const defaultTaxCatId = defaultTaxCat
    ? uuidv5('GST_CAT_' + defaultTaxCat.code, NAMESPACE_COA)
    : null;
  const defaultTerm = terms.find((t) => t.code === 'NET30') || terms[0];
  const defaultTermId = defaultTerm
    ? uuidv5('TERM_' + defaultTerm.code, NAMESPACE_COA)
    : null;

  if (defaultTaxCatId && defaultTermId) {
    await db.update(appSettings).set({
      defaultSalesTaxCategoryId: defaultTaxCatId,
      defaultPurchaseTaxCategoryId: defaultTaxCatId,
      defaultCustomerTermsId: defaultTermId,
      defaultSupplierTermsId: defaultTermId,
    });
  }

  console.log('  Seeded COA defaults to app_settings');

  const baseCurrency = settings.base_currency || 'AUD';
  const fiscalMonth = settings.fiscal_year_start_month || 7;
  const defaults = settings.defaults || {};

  const glData: typeof glSettings.$inferInsert = {
    settingsId: '4e185bce-d31a-4caa-8462-73c261864eff',
    baseCurrency,
    fiscalYearStartMonth: fiscalMonth,
    revenueRoutingPrecedence: 'product_first',
    expenseRoutingPrecedence: 'product_first',
    bankMatchDateToleranceDays: 3,
  };

  const mappings = [
    { json: 'ar_account_code', col: 'defaultArAccountId' },
    { json: 'ap_account_code', col: 'defaultApAccountId' },
    { json: 'revenue_account_code', col: 'defaultRevenueAccountId' },
    { json: 'cogs_account_code', col: 'defaultCogsAccountId' },
    { json: 'tax_account_code', col: 'defaultSalesTaxAccountId' },
    { json: 'tax_account_code', col: 'defaultPurchaseTaxAccountId' },
    { json: 'expense_account_code', col: 'defaultExpenseAccountId' },
    { json: 'inventory_account_code', col: 'defaultInventoryAccountId' },
    { json: 'grni_account_code', col: 'defaultGrniAccountId' },
    { json: 'shrinkage_account_code', col: 'defaultShrinkageAccountId' },
    { json: 'ppv_account_code', col: 'defaultPpvAccountId' },
    { json: 'bank_account_code', col: 'defaultBankAccountId' },
    { json: 'otc_cash_account_code', col: 'defaultOtcCashAccountId' },
    { json: 'otc_card_account_code', col: 'defaultOtcCardAccountId' },
  ];

  const existingAccounts = await db
    .select({
      glAccountId: glAccounts.glAccountId,
      accountCode: glAccounts.accountCode,
      accountType: glAccounts.accountType,
      name: glAccounts.name,
      isGroup: glAccounts.isGroup,
    })
    .from(glAccounts);

  const codeToId = new Map(
    existingAccounts.map((a) => [a.accountCode, a.glAccountId]),
  );

  for (const map of mappings) {
    const desiredCode = defaults[map.json];
    if (desiredCode) {
      let matchedId = codeToId.get(desiredCode);
      if (!matchedId) {
        const id = uuidv5(desiredCode, NAMESPACE_COA);
        if (existingAccounts.some((a) => a.glAccountId === id)) {
          matchedId = id;
        }
      }
      if (!matchedId && existingAccounts.length > 0) {
        const nonGroup = existingAccounts.filter((a) => !a.isGroup);
        if (map.col.includes('Ar')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('receivable') ||
              a.accountType === 'asset',
          )?.glAccountId;
        } else if (map.col.includes('Ap')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('payable') ||
              a.accountType === 'liability',
          )?.glAccountId;
        } else if (map.col.includes('Revenue')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('sales') ||
              a.accountType === 'revenue',
          )?.glAccountId;
        } else if (map.col.includes('Cogs')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('cost of goods') ||
              a.name?.toLowerCase().includes('cogs') ||
              a.accountType === 'expense',
          )?.glAccountId;
        } else if (map.col.includes('Tax')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('gst') ||
              a.name?.toLowerCase().includes('tax') ||
              a.accountType === 'liability',
          )?.glAccountId;
        } else if (map.col.includes('Inventory')) {
          matchedId = nonGroup.find(
            (a) =>
              a.name?.toLowerCase().includes('inventory') ||
              a.accountType === 'asset',
          )?.glAccountId;
        }
      }
      if (matchedId) {
        (glData as Record<string, unknown>)[map.col] = matchedId;
      }
    }
  }

  await db.insert(glSettings).values(glData).onConflictDoUpdate({
    target: glSettings.settingsId,
    set: glData,
  });

  console.log('  Seeded COA defaults to gl_settings');
}

function loadReportConfig() {
  // Shared package is at root/packages/shared
  // __dirname is root/apps/api/src/seeds/prod
  const p = path.join(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    'packages',
    'shared',
    'reports-config.json',
  );
  if (!fs.existsSync(p)) return [];
  return JSON.parse(fs.readFileSync(p, 'utf-8')).reports || [];
}

async function seedReports(db: SeedDB, dryRun: boolean) {
  const reportList = loadReportConfig();

  if (dryRun) {
    console.log(
      `  [DRY RUN] Would seed ${reportList.length} report templates and hooks`,
    );
    return;
  }

  function readTemplate(filename: string) {
    // Template files are in root/tools/seeds/reports
    const p = path.join(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      '..',
      'tools',
      'seeds',
      'reports',
      filename,
    );
    if (!fs.existsSync(p)) {
      throw new Error(`Template file not found: ${p}`);
    }
    return fs.readFileSync(p, 'utf-8');
  }

  let seededCount = 0;
  let hookCount = 0;

  for (const r of reportList) {
    const templateContent = readTemplate(r.filename);
    if (!templateContent) continue;

    const [upsertedTemplate] = await db
      .insert(pdfTemplates)
      .values({
        id: r.id,
        slug: r.slug,
        name: r.name,
        template: templateContent,
        outputNamePattern: r.output_name_pattern,
      })
      .onConflictDoUpdate({
        target: pdfTemplates.slug,
        set: {
          name: r.name,
          slug: r.slug,
          template: templateContent,
          outputNamePattern: r.output_name_pattern,
        },
      })
      .returning({ id: pdfTemplates.id });
    seededCount++;

    if (r.hook) {
      const ctx = r.context || 'default';
      await db
        .insert(pdfTemplateHooks)
        .values({
          hookSlug: r.hook,
          reportId: upsertedTemplate.id,
          contextSlug: ctx,
        })
        .onConflictDoUpdate({
          target: pdfTemplateHooks.hookSlug,
          set: { reportId: upsertedTemplate.id, contextSlug: ctx },
        });
      hookCount++;
    }

    if (r.context) {
      await db
        .insert(pdfTemplateContexts)
        .values({
          templateId: upsertedTemplate.id,
          context: r.context,
        })
        .onConflictDoNothing();
    }
  }

  console.log(
    `  Seeded ${seededCount} reports and ${hookCount} hook assignments.`,
  );
}

export async function seedAccounts(db: SeedDB, dryRun: boolean) {
  if (dryRun) {
    console.log('  [DRY RUN] Would seed default customer and vendor');
    return;
  }

  // Seed customer
  const custOrgId = '20000000-0000-4000-8000-000000000000';
  await db
    .insert(organizations)
    .values({
      organizationId: custOrgId,
      name: 'E2E Default Customer',
      headquartersAddressLine1: 'AU',
      isTaxRegistered: false,
      stateCode: ORGANIZATION_STATE.ACTIVE,
    })
    .onConflictDoUpdate({
      target: organizations.organizationId,
      set: {
        name: 'E2E Default Customer',
        headquartersAddressLine1: 'AU',
        stateCode: ORGANIZATION_STATE.ACTIVE,
      },
    });

  await db
    .insert(customers)
    .values({
      customerId: '20000000-0000-4000-8000-000000000001',
      organizationId: custOrgId,
      customerNumber: 'CUST-E2E-001',
      currencyCode: sql<string>`COALESCE((SELECT base_currency FROM herobm_core.gl_settings LIMIT 1), 'EUR')`,
      creditLimit: '1000000000',
      stateCode: CUSTOMER_STATE.ACTIVE,
      source: 'app',
      createdBy: 'system',
    })
    .onConflictDoUpdate({
      target: customers.customerId,
      set: {
        creditLimit: '1000000000',
      },
    });

  // Seed vendor
  const vendOrgId = '20000000-0000-4000-8000-000000000003';
  await db
    .insert(organizations)
    .values({
      organizationId: vendOrgId,
      name: 'E2E Default Vendor',
      headquartersAddressLine1: 'AU',
      isTaxRegistered: false,
      stateCode: ORGANIZATION_STATE.ACTIVE,
    })
    .onConflictDoUpdate({
      target: organizations.organizationId,
      set: { name: 'Seed Vendor', headquartersAddressLine1: 'AU' },
    });

  await db
    .insert(suppliers)
    .values({
      vendorId: '20000000-0000-4000-8000-000000000002',
      organizationId: vendOrgId,
      vendorNumber: 'VEND-E2E-001',
      currencyCode: sql<string>`COALESCE((SELECT base_currency FROM herobm_core.gl_settings LIMIT 1), 'EUR')`,
      stateCode: SUPPLIER_STATE.ACTIVE,
      source: 'app',
      isPurchasingBlocked: false,
      createdBy: 'system',
    })
    .onConflictDoUpdate({
      target: suppliers.vendorId,
      set: {
        currencyCode: sql<string>`COALESCE((SELECT base_currency FROM herobm_core.gl_settings LIMIT 1), 'EUR')`,
      },
    });

  console.log('  Seeded default customer and vendor');
}
