import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { SystemResource } from '@herobm/shared';

const projectRoot = path.resolve(__dirname, '..');
const docsRootDir = path.join(projectRoot, 'docs');
const docsUserDir = path.join(docsRootDir, 'user');
const activeDocDirs = ['user', 'developers', 'technical']
  .map((sub) => path.join(docsRootDir, sub))
  .filter((d) => fs.existsSync(d));
const checkpointFile = path.join(docsUserDir, '.sync_checkpoint.json');
const routesFile = path.join(projectRoot, 'apps/ops-portal/lib/routes.ts');

interface CheckpointData {
  last_synced_commit: string;
  last_synced_at: string;
  synced_by?: string;
}

function getGitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: projectRoot, encoding: 'utf-8' }).trim();
  } catch {
    return 'UNKNOWN';
  }
}

function getGitCommitsSince(baseCommit: string): string[] {
  try {
    const out = execSync(`git log ${baseCommit}..HEAD --oneline`, {
      cwd: projectRoot,
      encoding: 'utf-8',
    }).trim();
    return out ? out.split('\n') : [];
  } catch {
    return [];
  }
}

function extractFrontmatterMeta(filePath: string): {
  id?: string;
  resource?: string;
  routes: string[];
  related: string[];
} {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const content = raw.replace(/\r\n/g, '\n');
    const match = content.match(/^---\n([\s\S]*?)\n---/);
    if (!match) return { routes: [], related: [] };
    const yaml = match[1];
    const lines = yaml.split('\n');
    let id: string | undefined;
    let resource: string | undefined;
    const routes: string[] = [];
    const related: string[] = [];
    let currentList: 'routes' | 'related' | null = null;

    for (const line of lines) {
      const trimmed = line.trim();
      const idMatch = trimmed.match(/^id:\s*["']?([^"'\s]+)["']?\s*$/);
      if (idMatch) {
        id = idMatch[1];
        currentList = null;
        continue;
      }
      const resMatch = trimmed.match(/^resource:\s*["']?([^"'\s]+)["']?\s*$/);
      if (resMatch) {
        resource = resMatch[1];
        currentList = null;
        continue;
      }
      if (/^routes:\s*$/.test(trimmed)) {
        currentList = 'routes';
        continue;
      }
      if (/^related:\s*$/.test(trimmed)) {
        currentList = 'related';
        continue;
      }
      if (currentList) {
        if (/^\s*-\s*/.test(line)) {
          const val = line.replace(/^\s*-\s*["']?/, '').replace(/["']?\s*$/, '').trim();
          if (val) {
            if (currentList === 'routes') routes.push(val);
            else related.push(val);
          }
        } else if (/^[a-zA-Z0-9_-]+:/.test(trimmed)) {
          currentList = null;
        }
      }
    }
    return { id, resource, routes, related };
  } catch {
    return { routes: [], related: [] };
  }
}

function extractPortalRoutes(): string[] {
  if (!fs.existsSync(routesFile)) return [];
  const content = fs.readFileSync(routesFile, 'utf-8');
  const routeRegex = /['"`](\/[a-zA-Z0-9_\-/:?]+)['"`]/g;
  const routes = new Set<string>();
  let m;
  while ((m = routeRegex.exec(content)) !== null) {
    const r = m[1].split('?')[0];
    if (r.startsWith('/')) {
      routes.add(r);
    }
  }
  return Array.from(routes).sort();
}

function routeMatches(portalRoute: string, docRoute: string): boolean {
  if (portalRoute === docRoute) return true;
  // Handle wildcard e.g. /inventory/*
  if (docRoute.endsWith('/*')) {
    const prefix = docRoute.slice(0, -2);
    return portalRoute === prefix || portalRoute.startsWith(prefix + '/');
  }
  // Handle params e.g. /sales-orders/:id vs /sales-orders/:id or /sales-orders/${id}
  const pParts = portalRoute.split('/').filter(Boolean);
  const dParts = docRoute.split('/').filter(Boolean);
  if (pParts.length !== dParts.length) return false;
  for (let i = 0; i < pParts.length; i++) {
    if (dParts[i].startsWith(':') || dParts[i].startsWith('$') || dParts[i] === '*') continue;
    if (pParts[i].startsWith(':') || pParts[i].startsWith('$') || pParts[i] === '*') continue;
    if (pParts[i] !== dParts[i]) return false;
  }
  return true;
}

export function runAudit(options: { updateCheckpoint?: boolean } = {}) {
  console.log('=====================================================');
  console.log('   HeroBM Documentation Sync Audit');
  console.log('=====================================================\n');

  const currentHead = getGitHead();

  let checkpoint: CheckpointData;
  if (fs.existsSync(checkpointFile)) {
    checkpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf-8'));
    console.log(`📌 Baseline Checkpoint Commit : ${checkpoint.last_synced_commit}`);
    console.log(`📅 Last Synced Date           : ${checkpoint.last_synced_at}`);
  } else {
    checkpoint = {
      last_synced_commit: '66706a03',
      last_synced_at: '2026-08-20T09:01:31Z',
    };
    console.log(`⚠️ No .sync_checkpoint.json found. Defaulting baseline to: ${checkpoint.last_synced_commit}`);
  }

  console.log(`🏷️ Current HEAD Commit         : ${currentHead.slice(0, 8)}\n`);

  // 1. Commits since last checkpoint
  const pendingCommits = getGitCommitsSince(checkpoint.last_synced_commit);
  if (pendingCommits.length === 0) {
    console.log('✅ Documentation is in sync with latest Git commits.');
  } else {
    console.log(`⚠️ ${pendingCommits.length} commits since last documentation sync:`);
    pendingCommits.slice(0, 15).forEach((c) => console.log(`   • ${c}`));
    if (pendingCommits.length > 15) {
      console.log(`   ... and ${pendingCommits.length - 15} more commits.`);
    }
  }

  console.log('\n-----------------------------------------------------');
  console.log('   Route Coverage Analysis');
  console.log('-----------------------------------------------------');

  // 2. Scan all active HelpService docs (docs/user, docs/developers, docs/technical)
  const validResources = new Set<string>(Object.values(SystemResource));
  const coveredDocRoutes = new Set<string>();
  const seenIds = new Map<string, string>();
  const duplicateIds: string[] = [];
  const invalidResources: string[] = [];
  const allTopicMeta: Array<{ relPath: string; id: string; related: string[] }> = [];
  let totalDocFiles = 0;

  for (const dir of activeDocDirs) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const relPath = path.relative(projectRoot, fullPath).replace(/\\/g, '/');
      const meta = extractFrontmatterMeta(fullPath);
      const topicId = meta.id || path.basename(file, '.md').replace(/_/g, '-');
      totalDocFiles++;

      if (seenIds.has(topicId)) {
        duplicateIds.push(`${topicId} (${seenIds.get(topicId)} vs ${relPath})`);
      } else {
        seenIds.set(topicId, relPath);
      }

      if (meta.resource && !validResources.has(meta.resource)) {
        invalidResources.push(`${relPath}: invalid resource "${meta.resource}"`);
      }

      if (file !== 'CHANGELOG.md') {
        meta.routes.forEach((r) => coveredDocRoutes.add(r));
      }
      allTopicMeta.push({ relPath, id: topicId, related: meta.related });
    }
  }

  const brokenRelated: string[] = [];
  for (const t of allTopicMeta) {
    for (const relId of t.related) {
      if (!seenIds.has(relId)) {
        brokenRelated.push(`${t.relPath}: related "${relId}" not found`);
      }
    }
  }

  console.log(`📖 Loaded ${totalDocFiles} active documentation topics across docs/{user,developers,technical}`);

  if (duplicateIds.length > 0 || invalidResources.length > 0 || brokenRelated.length > 0) {
    if (duplicateIds.length > 0) {
      console.log(`❌ Duplicate topic IDs:`);
      duplicateIds.forEach((d) => console.log(`   • ${d}`));
    }
    if (invalidResources.length > 0) {
      console.log(`❌ Invalid Casbin resource frontmatter values:`);
      invalidResources.forEach((r) => console.log(`   • ${r}`));
    }
    if (brokenRelated.length > 0) {
      console.log(`❌ Broken related topic IDs:`);
      brokenRelated.forEach((b) => console.log(`   • ${b}`));
    }
    if (!options.updateCheckpoint) {
      throw new Error(
        `Documentation metadata audit failed: ${duplicateIds.length} duplicate IDs, ${invalidResources.length} invalid resources, ${brokenRelated.length} broken related links.`,
      );
    }
  } else {
    console.log('✅ All topic IDs unique, Casbin resources valid, and related links intact.');
  }

  // 3. Scan portal routes
  const portalRoutes = extractPortalRoutes();
  const unmappedPortalRoutes: string[] = [];

  for (const pr of portalRoutes) {
    const isCovered = Array.from(coveredDocRoutes).some((dr) => routeMatches(pr, dr));
    if (!isCovered) {
      unmappedPortalRoutes.push(pr);
    }
  }

  if (unmappedPortalRoutes.length === 0) {
    console.log(`✅ All ${portalRoutes.length} portal routes mapped to user documentation topics.`);
  } else {
    console.log(`⚠️ ${unmappedPortalRoutes.length} portal routes have no matching user doc topic:`);
    unmappedPortalRoutes.forEach((r) => console.log(`   ❌ ${r}`));
  }

  // 4. Content Quality & Math Noise Scan
  console.log('\n-----------------------------------------------------');
  console.log('   Content Quality & Special Characters Audit');
  console.log('-----------------------------------------------------');

  const mathNoiseViolations: string[] = [];
  for (const file of fs.readdirSync(docsUserDir).filter((f) => f.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(docsUserDir, file), 'utf-8');
    const stripped = raw.replace(/```[\s\S]*?```/g, '');
    const lines = stripped.split('\n');
    lines.forEach((line, idx) => {
      const mathDelimMatch = line.match(/\$\$|\$[^$\n]+\$/);
      const latexCmdMatch = line.match(
        /\\(text|frac|times|sum|ge|le|pm|cdot|sqrt|approx|ne|alpha|beta|sigma|infty|left|right|begin|end)\b/,
      );
      if (mathDelimMatch || latexCmdMatch) {
        mathNoiseViolations.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  if (mathNoiseViolations.length === 0) {
    console.log('✅ All documentation files are clean of raw LaTeX/math noise.');
  } else {
    console.log(`❌ Found ${mathNoiseViolations.length} instances of raw LaTeX/math noise:`);
    mathNoiseViolations.forEach((v) => console.log(`   • ${v}`));
    if (!options.updateCheckpoint) {
      throw new Error(`Documentation quality audit failed: ${mathNoiseViolations.length} LaTeX/math noise violations found.`);
    }
  }

  // 5. Update checkpoint if requested
  if (options.updateCheckpoint) {
    const newCheckpoint: CheckpointData = {
      last_synced_commit: currentHead.slice(0, 8),
      last_synced_at: new Date().toISOString(),
      synced_by: process.env.USERNAME || process.env.USER || 'agent',
    };
    fs.writeFileSync(checkpointFile, JSON.stringify(newCheckpoint, null, 2) + '\n', 'utf-8');
    console.log(`\n🎉 Updated checkpoint to HEAD (${newCheckpoint.last_synced_commit}) in ${checkpointFile}`);
  }

  console.log('\n=====================================================');
}

if (process.argv[1] && (process.argv[1].endsWith('audit_docs_sync.ts') || process.argv[1].endsWith('audit_docs_sync.js'))) {
  const isUpdate = process.argv.includes('--update-checkpoint');
  runAudit({ updateCheckpoint: isUpdate });
}
