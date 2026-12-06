import { OpenApiSpec, buildToolRegistry, listDomains } from './registry.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function runAudit(): void {
  const candidates = [
    path.resolve(__dirname, '../../../docs/developers/openapi.json'),
    path.resolve(__dirname, '../../ops-portal/public/openapi.json'),
  ];
  const specPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!specPath) {
    throw new Error(`OpenAPI spec not found in any expected path: ${candidates.join(', ')}`);
  }

  const apiSpec = JSON.parse(fs.readFileSync(specPath, 'utf8')) as OpenApiSpec;
  const registry = buildToolRegistry(apiSpec);
  const toolNames = Array.from(registry.tools.keys()).sort();
  const domains = listDomains(registry);

  const outPath = path.resolve(__dirname, '../audit-tools.txt');
  fs.writeFileSync(outPath, toolNames.join('\n') + '\n', 'utf8');
  console.log(
    `Wrote ${toolNames.length} validated tools across ${domains.length} domains to ${outPath}`,
  );
}

runAudit();
