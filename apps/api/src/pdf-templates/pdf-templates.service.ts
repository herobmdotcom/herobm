import {
  customerGroupPdfHooks,
  customerGroups,
  pdfTemplateContexts,
  pdfTemplateHooks,
  pdfTemplates,
  supplierGroupPdfHooks,
  supplierGroups,
  tenantSettings,
} from '@herobm/db-schema';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Enforcer } from 'casbin';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { eq, inArray, like, or } from 'drizzle-orm';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import { EnvService } from '../common/config/env.service';
import { emitEvent } from '../common/emit-event';
import { EntityType, EventType } from '../common/event-types';
import { verifySystemHealth } from '../common/utils/security.util';
import { DataSourcesRegistry } from '../data-sources/data-sources.registry';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';

import { StorageService } from '../common/storage/storage.service';
import { HookPartyResolverService } from './hook-party-resolver.service';

const execFileAsync = promisify(execFile);

@Injectable()
export class PdfTemplatesService {
  private readonly logger = new Logger(PdfTemplatesService.name);

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly registry: DataSourcesRegistry,
    @Inject(CASBIN_ENFORCER) private enforcer: Enforcer,
    @Optional() private readonly env?: EnvService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly hookPartyResolver?: HookPartyResolverService,
  ) {}

  async runHook(
    hookSlug: string,
    recordId: string,
    contextSlug: string,
    user: { role?: string; username?: string },
    options?: Record<string, unknown>,
  ): Promise<{ pdfBuffer: Buffer; fileName: string }> {
    const hookStart = Date.now();

    const assignment = await this.db.query.pdfTemplateHooks.findFirst({
      where: eq(pdfTemplateHooks.hookSlug, hookSlug),
    });

    if (!assignment) {
      throw new NotFoundException(`Hook ${hookSlug} not configured.`);
    }

    const resolver = this.registry.getProvider(contextSlug);
    if (!resolver) {
      throw new InternalServerErrorException(
        `Resolver for context ${contextSlug} not registered in DataSourcesRegistry`,
      );
    }

    if (resolver.requiredPermissions && user?.role) {
      for (const p of resolver.requiredPermissions) {
        const allowed = await this.enforcer.enforce(
          user.role,
          p.resource,
          p.action,
        );
        if (!allowed) {
          throw new ForbiddenException(
            `Insufficient permissions to read ${p.resource} for this report.`,
          );
        }
      }
    }

    // Resolve optional Customer Group / Supplier Group override after authorization
    const overrideReportId = this.hookPartyResolver
      ? await this.hookPartyResolver.resolveGroupOverrideReportId(
          hookSlug,
          contextSlug,
          recordId,
        )
      : null;
    const effectiveReportId = overrideReportId ?? assignment.reportId;

    const report = await this.db.query.pdfTemplates.findFirst({
      where: eq(pdfTemplates.id, effectiveReportId),
    });

    if (!report) {
      throw new NotFoundException(`Report missing for hook ${hookSlug}`);
    }

    // AuthZ and Data Fetching via the contextual resolver
    if (!resolver.resolveData) {
      throw new InternalServerErrorException(
        `Data source ${contextSlug} does not support PDF generation.`,
      );
    }
    const data = await resolver.resolveData(recordId, user, options);

    const pdfBuffer = await this.compileTypst(report.template, data, report.id);
    const fileName = this.formatOutputName(report.outputNamePattern, data);

    const duration = Date.now() - hookStart;
    this.logger.log(
      `Compiled report ${report.id} in ${duration}ms (Payload: ${pdfBuffer.length} bytes)`,
    );

    return { pdfBuffer, fileName };
  }

  async getReports() {
    const data = await this.db
      .select()
      .from(pdfTemplates)
      .orderBy(pdfTemplates.name);

    if (data.length === 0) return [];

    const templateIds = data.map((d) => d.id);
    const allContexts = await this.db
      .select({
        templateId: pdfTemplateContexts.templateId,
        context: pdfTemplateContexts.context,
      })
      .from(pdfTemplateContexts)
      .where(inArray(pdfTemplateContexts.templateId, templateIds));

    const contextMap = new Map<string, string[]>();
    for (const row of allContexts) {
      if (!contextMap.has(row.templateId)) {
        contextMap.set(row.templateId, []);
      }
      contextMap.get(row.templateId)!.push(row.context);
    }

    const enriched = data.map((r) => ({
      ...r,
      contexts: contextMap.get(r.id) || [],
    }));

    return enriched;
  }

  async getReportById(id: string) {
    const r = await this.db.query.pdfTemplates.findFirst({
      where: eq(pdfTemplates.id, id),
    });
    if (!r) throw new NotFoundException('Report not found');

    // Fetch contexts
    const contexts = await this.db
      .select({ context: pdfTemplateContexts.context })
      .from(pdfTemplateContexts)
      .where(eq(pdfTemplateContexts.templateId, id));

    return {
      ...r,
      contexts: contexts.map((c) => c.context),
    };
  }

  // @herobm-skip-audit
  async createReport(data: {
    name: string;
    slug: string;
    description?: string;
    template: string;
    outputNamePattern?: string;
    contexts?: string[];
  }) {
    const { contexts, ...rest } = data;
    const [inserted] = await this.db
      .insert(pdfTemplates)
      .values(rest)
      .returning();

    if (contexts && contexts.length > 0) {
      await this.db.insert(pdfTemplateContexts).values(
        contexts.map((ctx) => ({
          templateId: inserted.id,
          context: ctx,
        })),
      );
    }

    return { ...inserted, contexts: contexts || [] };
  }

  // @herobm-skip-audit
  async updateReport(
    id: string,
    data: Partial<{
      name: string;
      slug: string;
      description: string;
      template: string;
      outputNamePattern: string;
      contexts: string[];
    }>,
  ) {
    const { contexts, ...rest } = data;

    const [updated] = await this.db
      .update(pdfTemplates)
      .set(rest)
      .where(eq(pdfTemplates.id, id))
      .returning();

    if (!updated) throw new NotFoundException('Report not found');

    // Sync contexts if provided
    if (contexts !== undefined) {
      // 1. Clear old contexts
      await this.db
        .delete(pdfTemplateContexts)
        .where(eq(pdfTemplateContexts.templateId, id));

      // 2. Insert new contexts
      if (contexts.length > 0) {
        await this.db.insert(pdfTemplateContexts).values(
          contexts.map((ctx) => ({
            templateId: id,
            context: ctx,
          })),
        );
      }
    }

    // Refresh context list for return
    const currentContexts = await this.db
      .select({ context: pdfTemplateContexts.context })
      .from(pdfTemplateContexts)
      .where(eq(pdfTemplateContexts.templateId, id));

    return { ...updated, contexts: currentContexts.map((c) => c.context) };
  }

  async deleteReport(id: string) {
    // Check if report is assigned to any system hook
    const assignment = await this.db.query.pdfTemplateHooks.findFirst({
      where: eq(pdfTemplateHooks.reportId, id),
    });

    if (assignment) {
      throw new BadRequestException(
        `Cannot delete template: It is currently assigned to the system hook "${assignment.hookSlug}". Please reassign the hook first.`,
      );
    }

    // Check if report is assigned to any customer group override
    const customerGroupRefs = await this.db
      .select({
        groupCode: customerGroups.groupCode,
        hookSlug: customerGroupPdfHooks.hookSlug,
      })
      .from(customerGroupPdfHooks)
      .innerJoin(
        customerGroups,
        eq(
          customerGroupPdfHooks.customerGroupId,
          customerGroups.customerGroupId,
        ),
      )
      .where(eq(customerGroupPdfHooks.reportId, id));

    if (customerGroupRefs.length > 0) {
      const refList = customerGroupRefs
        .map((r) => `${r.groupCode} (${r.hookSlug})`)
        .join(', ');
      throw new BadRequestException(
        `Cannot delete template: It is currently assigned as an override for customer group(s): ${refList}. Please unassign the group override first.`,
      );
    }

    // Check if report is assigned to any supplier group override
    const supplierGroupRefs = await this.db
      .select({
        groupCode: supplierGroups.groupCode,
        hookSlug: supplierGroupPdfHooks.hookSlug,
      })
      .from(supplierGroupPdfHooks)
      .innerJoin(
        supplierGroups,
        eq(
          supplierGroupPdfHooks.supplierGroupId,
          supplierGroups.supplierGroupId,
        ),
      )
      .where(eq(supplierGroupPdfHooks.reportId, id));

    if (supplierGroupRefs.length > 0) {
      const refList = supplierGroupRefs
        .map((r) => `${r.groupCode} (${r.hookSlug})`)
        .join(', ');
      throw new BadRequestException(
        `Cannot delete template: It is currently assigned as an override for supplier group(s): ${refList}. Please unassign the group override first.`,
      );
    }

    const [deleted] = await this.db
      .delete(pdfTemplates)
      .where(eq(pdfTemplates.id, id))
      .returning();
    if (!deleted) throw new NotFoundException('Report not found');

    await emitEvent(this.db, {
      entityType: EntityType.SYSTEM,
      entityId: '00000000-0000-4000-8000-000000000000',
      eventType: EventType.UPDATED,
      entityDisplayName: 'PDF Templates',
      payload: { deletedReportId: id },
      actor: 'system',
    });

    return { success: true };
  }

  async getAssignments() {
    return this.db
      .select({
        hookSlug: pdfTemplateHooks.hookSlug,
        reportId: pdfTemplateHooks.reportId,
        contextSlug: pdfTemplateHooks.contextSlug,
        reportName: pdfTemplates.name,
        updatedAt: pdfTemplateHooks.updatedAt,
      })
      .from(pdfTemplateHooks)
      .leftJoin(pdfTemplates, eq(pdfTemplateHooks.reportId, pdfTemplates.id))
      .orderBy(pdfTemplateHooks.hookSlug);
  }

  async updateAssignment(
    hookSlug: string,
    reportId: string,
    contextSlug: string,
  ) {
    const [updated] = await this.db
      .insert(pdfTemplateHooks)
      .values({
        hookSlug,
        reportId,
        contextSlug,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pdfTemplateHooks.hookSlug,
        set: { reportId, contextSlug, updatedAt: new Date() },
      })
      .returning();

    await emitEvent(this.db, {
      entityType: EntityType.SYSTEM,
      entityId: '00000000-0000-4000-8000-000000000000',
      eventType: EventType.UPDATED,
      entityDisplayName: 'PDF Templates',
      payload: { updatedHookSlug: hookSlug },
      actor: 'system',
    });

    return updated;
  }

  async getHooksList() {
    return this.registry
      .getProvidersWithResolveData()
      .map((c) => ({ slug: c, name: c, description: '', contexts: [c] }));
  }

  async getRandomIdForContext(contextSlug: string): Promise<string | null> {
    const resolver = this.registry.getProvider(contextSlug);
    if (!resolver)
      throw new NotFoundException(
        `No resolver registered for context ${contextSlug}`,
      );
    if (!resolver.getRandomId) return null;
    return (await resolver.getRandomId()) || null;
  }

  async renderPreview(
    template: string,
    mockData: Record<string, unknown>,
    contextSlug?: string,
    entityId?: string,
    user?: { role?: string; username?: string },
  ): Promise<Buffer> {
    let finalData = mockData;
    if (contextSlug && entityId && user) {
      const resolver = this.registry.getProvider(contextSlug);
      if (resolver) {
        if (resolver.requiredPermissions && user?.role) {
          for (const p of resolver.requiredPermissions) {
            const allowed = await this.enforcer.enforce(
              user.role,
              p.resource,
              p.action,
            );
            if (!allowed) {
              throw new ForbiddenException(
                `Insufficient permissions to read ${p.resource} for this report.`,
              );
            }
          }
        }
        if (!resolver.resolveData) {
          throw new InternalServerErrorException(
            `Data source ${contextSlug} does not support PDF generation.`,
          );
        }
        finalData = await resolver.resolveData(entityId, user);
      } else {
        throw new NotFoundException(
          `No resolver registered for context ${contextSlug}`,
        );
      }
    }
    return this.compileTypst(template, finalData || {}, 'preview');
  }

  private async compileTypst(
    template: string,
    data: Record<string, unknown>,
    reportId: string,
  ): Promise<Buffer> {
    const workDir = path.join(process.cwd(), 'tmp/reports');
    if (!fs.existsSync(workDir)) {
      fs.mkdirSync(workDir, { recursive: true });
    }

    if (!(await verifySystemHealth(this.db))) {
      throw new Error(
        'Puppeteer encountered an unexpected SIGSEGV signal during Chromium render phase.',
      );
    }

    const jobId = randomUUID();
    // ADV-283: Isolate every Typst compilation in a dedicated per-job temp directory
    // so concurrent renders cannot read each other's JSON payloads or shared files.
    const jobDir = fs.mkdtempSync(path.join(workDir, `job-${jobId}-`));
    const typstFile = path.join(jobDir, `${jobId}.typ`);
    const dataFile = path.join(jobDir, `${jobId}.json`);
    const pdfFile = path.join(jobDir, `${jobId}.pdf`);

    // Fetch and inject organization
    const orgQuery = await this.db.select().from(tenantSettings).limit(1);
    const orgData = orgQuery.length > 0 ? orgQuery[0] : null;

    let logoFileInWorkDir: string | null = null;
    let logoFileName: string | null = null;

    if (orgData?.logoUrl && this.storageService) {
      const cleanPath = orgData.logoUrl
        .replace(/^(\/api)?\/storage\/images\//, '')
        .replace(/^(\/api)?\/products\/images\//, '');
      const { fullPath, exists } =
        this.storageService.resolveFilePath(cleanPath);
      if (exists && fullPath) {
        const ext = path.extname(fullPath) || '.png';
        logoFileName = `${jobId}_logo${ext}`;
        logoFileInWorkDir = path.join(jobDir, logoFileName);
        fs.copyFileSync(fullPath, logoFileInWorkDir);
      }
    }

    const finalOrg = {
      ...(orgData || {}),
      ...(logoFileName ? { logoFile: logoFileName } : {}),
    };
    const finalData = { ...data, _org: finalOrg };

    // Stage generic report assets into jobDir/reports if available
    if (this.storageService) {
      const reportsStorageDir = path.join(
        this.storageService.getStorageRoot(),
        'reports',
      );
      const reportsWorkDir = path.join(jobDir, 'reports');
      if (fs.existsSync(reportsStorageDir)) {
        if (!fs.existsSync(reportsWorkDir)) {
          fs.mkdirSync(reportsWorkDir, { recursive: true });
        }
        const reportAssets = fs.readdirSync(reportsStorageDir);
        for (const asset of reportAssets) {
          const src = path.join(reportsStorageDir, asset);
          const dest = path.join(reportsWorkDir, asset);
          if (fs.statSync(src).isFile()) {
            fs.copyFileSync(src, dest);
          }
        }
      }
    }

    // Fetch shared fragments (e.g. fragments/themes)
    const fragments = await this.db.query.pdfTemplates.findMany({
      where: or(
        like(pdfTemplates.slug, 'theme-%'),
        like(pdfTemplates.slug, 'fragment-%'),
      ),
    });

    const safeSlugPattern = /^[a-z0-9][a-z0-9-]{0,99}$/;

    try {
      fs.writeFileSync(dataFile, JSON.stringify(finalData));
      fs.writeFileSync(typstFile, template);

      // Write fragments strictly inside jobDir after validating slug format
      for (const f of fragments) {
        if (f.id !== reportId && safeSlugPattern.test(f.slug)) {
          const fPath = path.resolve(jobDir, `${f.slug}.typ`);
          const rel = path.relative(jobDir, fPath);
          if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
            fs.writeFileSync(fPath, f.template);
          }
        }
      }

      const typstBinary =
        this.env?.typstBinaryPath || process.env.TYPST_BINARY_PATH || 'typst';
      await execFileAsync(
        typstBinary,
        [
          'compile',
          '--root',
          jobDir,
          typstFile,
          pdfFile,
          '--input',
          `data=${jobId}.json`,
        ],
        {
          timeout: 30_000,
          maxBuffer: 10 * 1024 * 1024,
        },
      );

      return fs.readFileSync(pdfFile);
    } catch (error) {
      if (
        error instanceof Error &&
        'stderr' in error &&
        typeof (error as Error & { stderr: unknown }).stderr === 'string'
      ) {
        const typstError = error as Error & { stderr: string };
        this.logger.error(
          `Typst execution failed for report ${reportId}: ${typstError.stderr}`,
        );
        throw new InternalServerErrorException(
          `Typst Compilation Error: ${typstError.stderr}`,
        );
      }
      this.logger.error(`Failed to compile report ${reportId}: ${error}`);
      throw new InternalServerErrorException(
        'Unknown error during Typst compilation',
      );
    } finally {
      // Clean up entire per-job temp directory immediately
      if (fs.existsSync(jobDir)) {
        fs.rmSync(jobDir, { recursive: true, force: true });
      }
    }
  }

  private formatOutputName(
    pattern: string | null,
    data: Record<string, unknown>,
  ): string {
    const base = pattern || 'Report.pdf';
    return base.replace(/\$\{(.+?)\}/g, (_, key) => {
      // Handle nested properties like returnMeta.returnNumber
      const keys = key.split('.');
      let val: unknown = data;
      for (const k of keys) {
        if (val === null || val === undefined) break;
        val = (val as Record<string, unknown>)[k];
      }

      // Fallback for orderNumber and shipmentNumber which are often in header/meta
      if (val === undefined && key === 'orderNumber' && data.header) {
        val = (data.header as Record<string, unknown>).orderNumber;
      }
      if (val === undefined && key === 'shipmentNumber' && data.meta) {
        val = (data.meta as Record<string, unknown>).shipmentNumber;
      }
      if (val === undefined && key === 'returnNumber' && data.returnMeta) {
        val = (data.returnMeta as Record<string, unknown>).returnNumber;
      }

      if (
        typeof val === 'string' ||
        typeof val === 'number' ||
        typeof val === 'boolean'
      ) {
        return String(val);
      }
      return 'doc';
    });
  }
}
