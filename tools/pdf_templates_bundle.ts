import * as fs from 'fs';
import * as path from 'path';

interface ExportedTemplate {
  slug: string;
  name: string;
  description?: string | null;
  template: string;
  outputNamePattern?: string | null;
  contexts: string[];
}

interface ExportedHookAssignment {
  hookSlug: string;
  templateSlug: string;
  contextSlug: string;
}

interface PdfTemplatesBundle {
  schemaVersion: number;
  exportedAt: string;
  branding: {
    pdfThemeConfig: Record<string, unknown> | null;
  };
  templates: ExportedTemplate[];
  hookAssignments: ExportedHookAssignment[];
}

interface ApiReport {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  template: string;
  outputNamePattern?: string | null;
  contexts?: string[];
}

interface ApiHookAssignment {
  hookSlug: string;
  reportId: string;
  contextSlug: string;
}

function loadEnvFile(): void {
  const envFile = process.env.ENV_FILE || '.env';
  const envPath = path.resolve(process.cwd(), envFile);
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function getApiBaseUrl(): string {
  const explicit = process.env.API_URL?.trim();
  if (explicit) {
    const cleaned = explicit.replace(/\/+$/, '');
    return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  }
  const port = process.env.API_PORT || process.env.PORT || '3001';
  return `http://127.0.0.1:${port}/api`;
}

async function apiRequest<T>(
  baseUrl: string,
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `${options.method || 'GET'} ${endpoint} failed (${res.status}): ${text}`,
    );
  }

  return (text ? JSON.parse(text) : undefined) as T;
}

async function authenticate(baseUrl: string): Promise<string> {
  if (process.env.API_TOKEN) {
    return process.env.API_TOKEN;
  }

  const username = process.env.API_USERNAME || 'admin';
  const password = process.env.API_PASSWORD || process.env.ADMIN_PASSWORD;
  if (!password) {
    throw new Error(
      'Missing credentials. Set ADMIN_PASSWORD in your .env file, or pass API_PASSWORD / API_TOKEN.',
    );
  }

  const res = await apiRequest<{
    access_token?: string;
    accessToken?: string;
    requiresTwoFactor?: boolean;
  }>(baseUrl, '/auth/login', {
    method: 'POST',
    body: { username, password },
  });

  if (res.requiresTwoFactor) {
    throw new Error(
      'Admin account has 2FA enabled. Please pass a valid Bearer token via API_TOKEN=<jwt>.',
    );
  }

  const token = res.access_token || res.accessToken;
  if (!token) {
    throw new Error('Authentication succeeded but no access token was returned.');
  }
  return token;
}

function defaultExportFilePath(): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return path.resolve(process.cwd(), 'backups', `pdf-templates-${stamp}.json`);
}

async function runExport(fileArg?: string): Promise<void> {
  const baseUrl = getApiBaseUrl();
  console.log(`[pdf-templates] Connecting to ${baseUrl}...`);
  const token = await authenticate(baseUrl);

  const [reports, assignments, orgSettings] = await Promise.all([
    apiRequest<ApiReport[]>(baseUrl, '/pdf-templates', { token }),
    apiRequest<ApiHookAssignment[]>(baseUrl, '/pdf-templates/hook-assignments', {
      token,
    }),
    apiRequest<{ pdfThemeConfig?: Record<string, unknown> | null }>(
      baseUrl,
      '/settings/organization',
      { token },
    ),
  ]);

  const idToSlug = new Map(reports.map((r) => [r.id, r.slug]));

  const exportedTemplates: ExportedTemplate[] = [...reports]
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((r) => ({
      slug: r.slug,
      name: r.name,
      description: r.description ?? null,
      template: r.template,
      outputNamePattern: r.outputNamePattern ?? null,
      contexts: [...(r.contexts || [])].sort(),
    }));

  const exportedHooks: ExportedHookAssignment[] = assignments
    .map((a) => {
      const templateSlug = idToSlug.get(a.reportId);
      if (!templateSlug) {
        console.warn(
          `[pdf-templates] Skipping hook '${a.hookSlug}': reportId '${a.reportId}' not found.`,
        );
        return null;
      }
      return {
        hookSlug: a.hookSlug,
        templateSlug,
        contextSlug: a.contextSlug,
      };
    })
    .filter((x): x is ExportedHookAssignment => x !== null)
    .sort((a, b) => a.hookSlug.localeCompare(b.hookSlug));

  const bundle: PdfTemplatesBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    branding: {
      pdfThemeConfig: orgSettings?.pdfThemeConfig ?? null,
    },
    templates: exportedTemplates,
    hookAssignments: exportedHooks,
  };

  const outPath = fileArg
    ? path.resolve(process.cwd(), fileArg)
    : defaultExportFilePath();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2) + '\n', 'utf-8');

  console.log(
    `[pdf-templates] Exported ${exportedTemplates.length} templates, ${exportedHooks.length} hook assignments, and PDF branding to:`,
  );
  console.log(`  ${outPath}`);
}

async function runImport(fileArg?: string): Promise<void> {
  if (!fileArg) {
    throw new Error('Missing --file <path> argument.');
  }

  const inPath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(inPath)) {
    throw new Error(`Bundle file not found: ${inPath}`);
  }

  const bundle = JSON.parse(
    fs.readFileSync(inPath, 'utf-8'),
  ) as PdfTemplatesBundle;

  if (
    !bundle ||
    bundle.schemaVersion !== 1 ||
    !Array.isArray(bundle.templates) ||
    !Array.isArray(bundle.hookAssignments)
  ) {
    throw new Error(
      'Invalid PDF templates bundle format (expected schemaVersion: 1 with templates and hookAssignments arrays).',
    );
  }

  const baseUrl = getApiBaseUrl();
  console.log(`[pdf-templates] Connecting to ${baseUrl}...`);
  const token = await authenticate(baseUrl);

  const existingReports = await apiRequest<ApiReport[]>(
    baseUrl,
    '/pdf-templates',
    { token },
  );
  const slugToId = new Map(existingReports.map((r) => [r.slug, r.id]));

  let created = 0;
  let updated = 0;

  for (const tpl of bundle.templates) {
    const existingId = slugToId.get(tpl.slug);
    const payload = {
      name: tpl.name,
      slug: tpl.slug,
      description: tpl.description ?? undefined,
      template: tpl.template,
      outputNamePattern: tpl.outputNamePattern ?? undefined,
      contexts: tpl.contexts || [],
    };

    if (existingId) {
      await apiRequest<ApiReport>(baseUrl, `/pdf-templates/${existingId}`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      updated++;
    } else {
      const inserted = await apiRequest<ApiReport>(baseUrl, '/pdf-templates', {
        method: 'POST',
        token,
        body: payload,
      });
      slugToId.set(inserted.slug, inserted.id);
      created++;
    }
  }

  let hooksApplied = 0;
  let hooksSkipped = 0;

  for (const hook of bundle.hookAssignments) {
    const reportId = slugToId.get(hook.templateSlug);
    if (!reportId) {
      console.warn(
        `[pdf-templates] Skipping hook '${hook.hookSlug}': template slug '${hook.templateSlug}' not found.`,
      );
      hooksSkipped++;
      continue;
    }

    await apiRequest(
      baseUrl,
      `/pdf-templates/hook-assignments/${encodeURIComponent(hook.hookSlug)}`,
      {
        method: 'PATCH',
        token,
        body: {
          reportId,
          contextSlug: hook.contextSlug,
        },
      },
    );
    hooksApplied++;
  }

  let brandingUpdated = false;
  if (bundle.branding?.pdfThemeConfig) {
    await apiRequest(baseUrl, '/settings/organization', {
      method: 'PATCH',
      token,
      body: {
        pdfThemeConfig: bundle.branding.pdfThemeConfig,
      },
    });
    brandingUpdated = true;
  }

  console.log(
    `[pdf-templates] Import complete: ${created} created, ${updated} updated, ${hooksApplied} hook assignments applied${hooksSkipped > 0 ? ` (${hooksSkipped} skipped)` : ''}, PDF branding ${brandingUpdated ? 'updated' : 'unchanged'}.`,
  );
}

async function main(): Promise<void> {
  loadEnvFile();
  const args = process.argv.slice(2);
  const command = args[0];

  let fileArg: string | undefined;
  const fileFlagIdx = args.indexOf('--file');
  if (fileFlagIdx !== -1 && args[fileFlagIdx + 1]) {
    fileArg = args[fileFlagIdx + 1];
  }

  if (command === 'export') {
    await runExport(fileArg);
  } else if (command === 'import') {
    await runImport(fileArg);
  } else {
    console.error(
      'Usage: tsx tools/pdf_templates_bundle.ts <export|import> [--file <path>]',
    );
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(
    `[pdf-templates] Error: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
});
