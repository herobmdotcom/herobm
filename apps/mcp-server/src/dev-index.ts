#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '../../../');

export const MAX_DOC_CHARS = 65_536;
const EXCLUDED_DOC_DIRS = new Set(['continuous_improvement', 'archive', 'node_modules']);

function loadEnvFiles(rootDir: string): void {
  let activeProfile = '';
  const profileCandidates = [
    path.resolve(process.cwd(), '.active_profile'),
    path.resolve(rootDir, '.active_profile'),
  ];
  for (const p of profileCandidates) {
    if (fs.existsSync(p)) {
      activeProfile = fs.readFileSync(p, 'utf8').trim();
      if (activeProfile) break;
    }
  }

  const envPaths = [
    ...(process.env.ENV_FILE ? [process.env.ENV_FILE] : []),
    ...(activeProfile
      ? [
          path.resolve(process.cwd(), `.env.${activeProfile}`),
          path.resolve(rootDir, `.env.${activeProfile}`),
        ]
      : []),
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '.env'),
    path.resolve(rootDir, '.env'),
  ];

  for (const p of envPaths) {
    if (p && fs.existsSync(p)) {
      dotenv.config({ path: p });
    }
  }
}

function getDbClient() {
  return postgres({
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    user: process.env.POSTGRES_USER || 'postgres',
    password: process.env.POSTGRES_PASSWORD || '',
    database: process.env.POSTGRES_DB || 'postgres',
  });
}

export function collectDocumentationTopics(docsDir: string): string[] {
  if (!fs.existsSync(docsDir)) {
    return [];
  }
  const realDocsDir = fs.realpathSync(docsDir);
  const results: string[] = [];

  const walk = (currentDir: string) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (EXCLUDED_DOC_DIRS.has(entry.name)) continue;

      const fullPath = path.join(currentDir, entry.name);
      let realPath: string;
      try {
        realPath = fs.realpathSync(fullPath);
      } catch {
        continue;
      }

      if (
        realPath !== realDocsDir &&
        !realPath.startsWith(realDocsDir + path.sep)
      ) {
        continue;
      }

      const stat = fs.statSync(realPath);
      if (stat.isDirectory()) {
        walk(realPath);
      } else if (
        stat.isFile() &&
        (entry.name.endsWith('.md') || entry.name.endsWith('.mdx'))
      ) {
        const rel = path.relative(realDocsDir, realPath).replace(/\\/g, '/');
        results.push(rel);
      }
    }
  };

  walk(realDocsDir);
  return results.sort();
}

export function readDocumentationFile(
  docsDir: string,
  rawFilePath: string,
): { ok: true; content: string; truncated: boolean } | { ok: false; error: string } {
  const cleaned = rawFilePath.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) {
    return { ok: false, error: 'file_path is required' };
  }

  const normalizedRel = cleaned.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalizedRel.split('/');
  if (
    segments.some(
      (seg) =>
        seg === '..' ||
        seg === '.' ||
        seg === '' ||
        seg.startsWith('.') ||
        EXCLUDED_DOC_DIRS.has(seg),
    )
  ) {
    return { ok: false, error: `Access denied for documentation path: ${rawFilePath}` };
  }

  if (!normalizedRel.endsWith('.md') && !normalizedRel.endsWith('.mdx')) {
    return {
      ok: false,
      error: `Only .md and .mdx documentation files may be read: ${rawFilePath}`,
    };
  }

  if (!fs.existsSync(docsDir)) {
    return { ok: false, error: `Documentation directory not found: ${docsDir}` };
  }

  const realDocsDir = fs.realpathSync(docsDir);
  const candidatePath = path.resolve(realDocsDir, normalizedRel);
  if (!fs.existsSync(candidatePath)) {
    return { ok: false, error: `File not found: ${rawFilePath}` };
  }

  let realTargetPath: string;
  try {
    realTargetPath = fs.realpathSync(candidatePath);
  } catch {
    return { ok: false, error: `Unable to resolve documentation path: ${rawFilePath}` };
  }

  if (!realTargetPath.startsWith(realDocsDir + path.sep)) {
    return { ok: false, error: `Access denied (symlink escapes docs root): ${rawFilePath}` };
  }

  const stat = fs.statSync(realTargetPath);
  if (!stat.isFile()) {
    return { ok: false, error: `Path is not a file: ${rawFilePath}` };
  }

  const rawContent = fs.readFileSync(realTargetPath, 'utf8');
  if (rawContent.length <= MAX_DOC_CHARS) {
    return { ok: true, content: rawContent, truncated: false };
  }

  const notice =
    `\n\n--- [DOCUMENTATION TRUNCATED] ---\n` +
    `Returned first ${MAX_DOC_CHARS} of ${rawContent.length} characters (cap: ${MAX_DOC_CHARS}).`;
  const budget = Math.max(0, MAX_DOC_CHARS - notice.length);
  return {
    ok: true,
    content: rawContent.slice(0, budget) + notice,
    truncated: true,
  };
}

export const DEV_MCP_TOOLS: Tool[] = [
  {
    name: 'list_database_tables',
    description: 'Lists all available database tables in herobm_core (or public fallback).',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      title: 'List Database Tables',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'get_table_schema',
    description:
      'Returns the columns, types, and foreign key relationships for a PostgreSQL table.',
    inputSchema: {
      type: 'object',
      properties: {
        table_name: {
          type: 'string',
          description: 'Table name (optionally schema-qualified, e.g. herobm_core.sales_orders)',
        },
      },
      required: ['table_name'],
    },
    annotations: {
      title: 'Get Table Schema',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'list_build_targets',
    description: 'Lists all available Makefile build targets and their descriptions.',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      title: 'List Build Targets',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'list_documentation_topics',
    description:
      'Lists available markdown documentation topics under docs/ (excluding archive, continuous_improvement, node_modules, dotfiles).',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      title: 'List Documentation Topics',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'read_documentation',
    description:
      'Reads a markdown documentation file from docs/ (capped at 65,536 characters, symlink-safe).',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Relative path inside docs/ (e.g., developers/webhooks.md)',
        },
      },
      required: ['file_path'],
    },
    annotations: {
      title: 'Read Documentation',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export function createDevServer(rootDir: string = DEFAULT_ROOT_DIR): Server {
  const docsDir = path.resolve(rootDir, 'docs');

  const server = new Server(
    { name: 'herobm-dev-mcp-server', version: '1.2.7' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: DEV_MCP_TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const toolName = request.params.name;
    const args = (request.params.arguments || {}) as Record<string, unknown>;

    if (toolName === 'list_database_tables') {
      const sql = getDbClient();
      try {
        const coreTables = await sql`
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = 'herobm_core'
            AND table_type = 'BASE TABLE'
          ORDER BY table_name;
        `;
        let result = coreTables.map((t) => String(t.table_name));
        if (result.length === 0) {
          const publicTables = await sql`
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_type = 'BASE TABLE'
            ORDER BY table_name;
          `;
          result = publicTables.map((t) => String(t.table_name));
        }
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Database error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      } finally {
        await sql.end();
      }
    }

    if (toolName === 'get_table_schema') {
      const rawTableName = typeof args.table_name === 'string' ? args.table_name.trim() : '';
      if (!rawTableName) {
        return { isError: true, content: [{ type: 'text', text: 'table_name is required' }] };
      }

      let schemaName = '';
      let tableName = rawTableName;
      if (rawTableName.includes('.')) {
        const parts = rawTableName.split('.');
        schemaName = parts[0];
        tableName = parts[1];
      }

      const sql = getDbClient();
      try {
        let columns: Record<string, unknown>[] = [];
        let resolvedSchema = schemaName;

        if (resolvedSchema) {
          columns = await sql`
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = ${resolvedSchema} AND table_name = ${tableName}
            ORDER BY ordinal_position;
          `;
        } else {
          columns = await sql`
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = 'herobm_core' AND table_name = ${tableName}
            ORDER BY ordinal_position;
          `;
          if (columns.length > 0) {
            resolvedSchema = 'herobm_core';
          } else {
            columns = await sql`
              SELECT column_name, data_type, is_nullable, column_default
              FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = ${tableName}
              ORDER BY ordinal_position;
            `;
            if (columns.length > 0) {
              resolvedSchema = 'public';
            }
          }
        }

        const foreignKeys = await sql`
          SELECT
            kcu.column_name,
            ccu.table_schema AS foreign_table_schema,
            ccu.table_name AS foreign_table_name,
            ccu.column_name AS foreign_column_name
          FROM information_schema.table_constraints AS tc
          JOIN information_schema.key_column_usage AS kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          JOIN information_schema.constraint_column_usage AS ccu
            ON ccu.constraint_name = tc.constraint_name
            AND ccu.table_schema = tc.table_schema
          WHERE tc.constraint_type = 'FOREIGN KEY'
            AND tc.table_schema = ${resolvedSchema || 'herobm_core'}
            AND tc.table_name = ${tableName};
        `;

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  schema: resolvedSchema || 'unknown',
                  table: tableName,
                  columns,
                  foreign_keys: foreignKeys,
                },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Database error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      } finally {
        await sql.end();
      }
    }

    if (toolName === 'list_build_targets') {
      try {
        const makeBin = process.env.MAKE_BIN || 'make';
        const output = execFileSync(makeBin, ['help'], {
          cwd: rootDir,
          encoding: 'utf8',
        });
        return {
          content: [{ type: 'text', text: output }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Failed to run make help: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    }

    if (toolName === 'list_documentation_topics') {
      try {
        const topics = collectDocumentationTopics(docsDir);
        return {
          content: [{ type: 'text', text: JSON.stringify(topics, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    }

    if (toolName === 'read_documentation') {
      const filePath = typeof args.file_path === 'string' ? args.file_path : '';
      const result = readDocumentationFile(docsDir, filePath);
      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: result.error }],
        };
      }
      return {
        content: [{ type: 'text', text: result.content }],
      };
    }

    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown dev tool name: ${toolName}` }],
    };
  });

  return server;
}

export async function main(): Promise<void> {
  loadEnvFiles(DEFAULT_ROOT_DIR);
  const server = createDevServer(DEFAULT_ROOT_DIR);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('HeroBM Dev MCP Server running on stdio');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
    process.exit(1);
  });
}
