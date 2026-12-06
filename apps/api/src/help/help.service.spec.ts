import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { SystemResource } from '@herobm/shared';
import { parseHelpMarkdown } from './help-parser';
import {
  extractSearchSections,
  slugifyHeading,
  stripMarkdownForSearch,
} from './help-search-index';
import { HelpService } from './help.service';

describe('HelpService & HelpParser', () => {
  describe('parseHelpMarkdown', () => {
    it('should correctly parse full frontmatter and body', () => {
      const markdown = `---
id: test-topic
title: "Test Topic Title"
category: "Sales"
description: "A test topic for testing."
order: 2
routes:
  - "/test/route"
  - "/test/:id/edit"
resource: "orders"
action: "read"
tags: ["testing", "sales", "demo"]
fields:
  test_field:
    title: "Test Field"
    summary: "This is a field definition."
  simple_field: "A simple string description"
related:
  - "other-topic"
---

# Test Topic Title

This is the body content of the test documentation.
`;

      const result = parseHelpMarkdown(markdown, '/path/to/test-topic.md');

      expect(result.id).toBe('test-topic');
      expect(result.title).toBe('Test Topic Title');
      expect(result.category).toBe('Sales');
      expect(result.description).toBe('A test topic for testing.');
      expect(result.order).toBe(2);
      expect(result.routes).toEqual(['/test/route', '/test/:id/edit']);
      expect(result.resource).toBe('orders');
      expect(result.action).toBe('read');
      expect(result.tags).toEqual(['testing', 'sales', 'demo']);
      expect(result.fields).toBeDefined();
      expect((result.fields?.test_field as any).title).toBe('Test Field');
      expect((result.fields?.test_field as any).summary).toBe(
        'This is a field definition.',
      );
      expect(result.fields?.simple_field).toBe('A simple string description');
      expect(result.related).toEqual(['other-topic']);
      expect(result.content).toContain(
        'This is the body content of the test documentation.',
      );
    });

    it('should handle markdown without frontmatter gracefully and infer category from path', () => {
      const raw = `# Plain Document\n\nThis is plain text without frontmatter.`;
      const result = parseHelpMarkdown(
        raw,
        '/path/to/docs/technical/plain_doc.md',
      );

      expect(result.id).toBe('plain-doc');
      expect(result.title).toBe('Plain Document');
      expect(result.category).toBe('Architecture & Engineering');
      expect(result.resource).toBe('system_logs');
      expect(result.description).toBe(
        'This is plain text without frontmatter.',
      );
      expect(result.routes).toEqual([]);
      expect(result.tags).toEqual([]);
      expect(result.content).toBe(raw);

      const devResult = parseHelpMarkdown(
        raw,
        '/path/to/docs/developers/api_helper.md',
      );
      expect(devResult.category).toBe('Developer');
      expect(devResult.resource).toBe('api_keys');
    });
  });

  describe('HelpService', () => {
    let service: HelpService;
    let tempDir: string;

    const mockEnforcer = {
      enforce: jest
        .fn()
        .mockImplementation((role: string, resource: string) => {
          if (resource === 'restricted_res' && role !== 'admin') {
            return Promise.resolve(false);
          }
          return Promise.resolve(true);
        }),
    };

    beforeAll(() => {
      tempDir = path.join(__dirname, '__temp_test_docs__');
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      // Create test doc 1: Sales Orders
      fs.writeFileSync(
        path.join(tempDir, 'sales.md'),
        `---
id: sales-orders
title: "Sales Orders"
category: "Sales"
order: 1
routes:
  - "/sales-orders"
  - "/sales-orders/new"
  - "/sales-orders/:id"
tags: ["sales", "orders", "commercial"]
fields:
  customer_id:
    title: "Customer"
    summary: "Select customer account"
related:
  - "invoices"
---

# Sales Orders
Guide on managing customer sales orders.
`,
      );

      // Create test doc 2: Invoices
      fs.writeFileSync(
        path.join(tempDir, 'invoices.md'),
        `---
id: invoices
title: "Invoices"
category: "Sales"
order: 2
routes:
  - "/invoices"
  - "/invoices/:id"
tags: ["billing", "finance"]
---

# Invoices
Guide on invoicing.
`,
      );

      // Create test doc 3: Restricted Doc
      fs.writeFileSync(
        path.join(tempDir, 'restricted.md'),
        `---
id: restricted-doc
title: "Restricted GL Setup"
category: "Finance"
resource: "restricted_res"
action: "read"
routes:
  - "/admin/secret"
tags: ["confidential"]
---

# Secret
Admin only doc.
`,
      );
    });

    afterAll(() => {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    beforeEach(async () => {
      service = new HelpService(mockEnforcer as any);
      await service.reloadDocs(tempDir);
    });

    it('should load topics from directory', async () => {
      const topics = await service.getTopics('admin');
      expect(topics.length).toBe(3);
    });

    it('should filter restricted topics for unauthorized users', async () => {
      const topics = await service.getTopics('viewer');
      expect(topics.some((t) => t.id === 'restricted-doc')).toBe(false);
      expect(topics.some((t) => t.id === 'sales-orders')).toBe(true);
    });

    it('should match exact route context', async () => {
      const context = await service.getContextHelp(
        '/sales-orders/new',
        'admin',
      );
      expect(context.topic).toBeDefined();
      expect(context.topic?.id).toBe('sales-orders');
      expect(context.matchedRoute).toBe('/sales-orders/new');
      expect(context.relatedTopics.length).toBe(1);
      expect(context.relatedTopics[0].id).toBe('invoices');
    });

    it('should match parameterized route context', async () => {
      const context = await service.getContextHelp(
        '/sales-orders/550e8400-e29b-41d4-a716-446655440000',
        'admin',
      );
      expect(context.topic).toBeDefined();
      expect(context.topic?.id).toBe('sales-orders');
      expect(context.matchedRoute).toBe('/sales-orders/:id');
    });

    it('should return null topic for unmatched route', async () => {
      const context = await service.getContextHelp(
        '/unmatched-nonexistent-path',
        'admin',
      );
      expect(context.topic).toBeNull();
    });

    it('should search topics by title, tag, field, and content', async () => {
      const resultsByTag = await service.search('commercial', 'admin');
      expect(resultsByTag.length).toBeGreaterThan(0);
      expect(resultsByTag[0].id).toBe('sales-orders');

      const resultsByField = await service.search('customer_id', 'admin');
      expect(resultsByField.length).toBeGreaterThan(0);
      expect(resultsByField[0].id).toBe('sales-orders');

      const resultsByContent = await service.search('invoicing', 'admin');
      expect(resultsByContent.length).toBeGreaterThan(0);
      expect(resultsByContent[0].id).toBe('invoices');
    });

    it('should successfully load real user docs and match scan-to-dispatch route', async () => {
      const realDocsDir = path.resolve(__dirname, '../../../../docs/user');
      if (fs.existsSync(realDocsDir)) {
        await service.reloadDocs(realDocsDir);
        const allTopics = await service.getTopics('admin');
        expect(allTopics.length).toBeGreaterThan(20);

        const scanContext = await service.getContextHelp(
          '/inventory/shipping/scan-to-dispatch',
          'admin',
        );
        expect(scanContext.topic).toBeDefined();
        expect(scanContext.topic?.id).toBe('inventory-shipping');
        expect(scanContext.matchedRoute).toBe(
          '/inventory/shipping/scan-to-dispatch',
        );

        const searchResults = await service.search('scan to dispatch', 'admin');
        expect(searchResults.length).toBeGreaterThan(0);
        expect(searchResults.some((r) => r.id === 'inventory-shipping')).toBe(
          true,
        );

        const stocktakeContext = await service.getContextHelp(
          '/inventory/stocktakes',
          'admin',
        );
        expect(stocktakeContext.topic).toBeDefined();
        expect(stocktakeContext.topic?.id).toBe('stocktakes');
        expect(stocktakeContext.topic?.category).toBe('Inventory');
        expect(stocktakeContext.matchedRoute).toBe('/inventory/stocktakes');

        const stocktakeParamContext = await service.getContextHelp(
          '/inventory/stocktakes/550e8400-e29b-41d4-a716-446655440000',
          'admin',
        );
        expect(stocktakeParamContext.topic?.id).toBe('stocktakes');

        const stocktakeCountContext = await service.getContextHelp(
          '/inventory/stocktakes/550e8400-e29b-41d4-a716-446655440000/count',
          'admin',
        );
        expect(stocktakeCountContext.topic?.id).toBe('stocktakes');

        const stocktakeSearch = await service.search('blind count', 'admin');
        expect(stocktakeSearch.length).toBeGreaterThan(0);
        expect(stocktakeSearch.some((r) => r.id === 'stocktakes')).toBe(true);

        const restockContext = await service.getContextHelp(
          '/demand/restock',
          'admin',
        );
        expect(restockContext.topic).toBeDefined();
        expect(restockContext.topic?.id).toBe('demand-restock');
        expect(restockContext.topic?.category).toBe('Purchasing');
        expect(restockContext.matchedRoute).toBe('/demand/restock');

        const movementContext = await service.getContextHelp(
          '/demand/movement',
          'admin',
        );
        expect(movementContext.topic).toBeDefined();
        expect(movementContext.topic?.id).toBe('demand-movement');
        expect(movementContext.topic?.category).toBe('Purchasing');
        expect(movementContext.matchedRoute).toBe('/demand/movement');

        const balanceSheetContext = await service.getContextHelp(
          '/general-ledger/balance-sheet',
          'admin',
        );
        expect(balanceSheetContext.topic).toBeDefined();
        expect(balanceSheetContext.topic?.id).toBe('balance-sheet');
        expect(balanceSheetContext.topic?.title).toBe(
          'Balance Sheet & Financial Position',
        );
        expect(balanceSheetContext.topic?.category).toBe('Finance');
        expect(balanceSheetContext.matchedRoute).toBe(
          '/general-ledger/balance-sheet',
        );
      }
    });

    it('should successfully load from all doc domains (user, developers, technical)', async () => {
      const userDir = path.resolve(__dirname, '../../../../docs/user');
      const devDir = path.resolve(__dirname, '../../../../docs/developers');
      const techDir = path.resolve(__dirname, '../../../../docs/technical');

      const existingDirs = [userDir, devDir, techDir].filter((d) =>
        fs.existsSync(d),
      );

      if (existingDirs.length > 0) {
        await service.reloadDocs(existingDirs);
        const allTopics = await service.getTopics('admin');
        expect(allTopics.length).toBeGreaterThan(30);

        const categories = new Set(allTopics.map((t) => t.category));
        expect(categories.has('Developer')).toBe(true);
        expect(categories.has('Architecture & Engineering')).toBe(true);

        // Context route matching for developer docs
        const devContext = await service.getContextHelp(
          '/admin/developers',
          'admin',
        );
        expect(devContext.topic).toBeDefined();
        expect(devContext.topic?.category).toBe('Developer');

        // Search in technical documentation
        const techSearch = await service.search('Double-Entry', 'admin');
        expect(techSearch.length).toBeGreaterThan(0);
      }
    });

    it('should ensure all user documentation files are free of raw LaTeX/KaTeX math noise', () => {
      const realDocsDir =
        [
          path.resolve(__dirname, '../../../docs/user'),
          path.resolve(__dirname, '../../../../docs/user'),
          path.resolve(process.cwd(), 'docs/user'),
          path.resolve(process.cwd(), '../../docs/user'),
        ].find((d) => fs.existsSync(d)) ||
        path.resolve(process.cwd(), 'docs/user');
      if (!fs.existsSync(realDocsDir)) return;

      const files = fs
        .readdirSync(realDocsDir)
        .filter((f) => f.endsWith('.md'));

      const violations: string[] = [];

      for (const file of files) {
        const filePath = path.join(realDocsDir, file);
        const rawContent = fs.readFileSync(filePath, 'utf-8');

        // Remove fenced code blocks (```...```) to avoid false positives on programming code
        const strippedContent = rawContent.replace(/```[\s\S]*?```/g, '');

        const lines = strippedContent.split('\n');
        lines.forEach((line, index) => {
          // Check for LaTeX tokens like $$, \text, \frac, \times, \sum, \ge, \le, \pm, etc.
          // or math expressions enclosed in $...$
          const mathDelimMatch = line.match(/\$\$|\$[^$\n]+\$/);
          const latexCmdMatch = line.match(
            /\\(text|frac|times|sum|ge|le|pm|cdot|sqrt|approx|ne|alpha|beta|sigma|infty|left|right|begin|end)\b/,
          );

          if (mathDelimMatch || latexCmdMatch) {
            violations.push(`${file}:${index + 1}: "${line.trim()}"`);
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('should validate Casbin resources, unique topic IDs, related links, and /shipments/returns resolution across all active docs (ADV-302)', async () => {
      const docsRoot = [
        path.resolve(__dirname, '../../../../docs'),
        path.resolve(__dirname, '../../../docs'),
        path.resolve(process.cwd(), 'docs'),
        path.resolve(process.cwd(), '../../docs'),
      ].find((d) => fs.existsSync(d));
      if (!docsRoot) return;

      const activeDirs = ['user', 'developers', 'technical']
        .map((sub) => path.join(docsRoot, sub))
        .filter((d) => fs.existsSync(d));

      const validResources = new Set<string>(Object.values(SystemResource));
      const seenIds = new Map<string, string>();
      const parsedTopics: ReturnType<typeof parseHelpMarkdown>[] = [];
      const duplicateIds: string[] = [];
      const invalidResources: string[] = [];

      for (const dir of activeDirs) {
        const files = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.md') || f.endsWith('.mdx'));
        for (const file of files) {
          const fullPath = path.join(dir, file);
          const relPath = path.relative(docsRoot, fullPath);
          const topic = parseHelpMarkdown(
            fs.readFileSync(fullPath, 'utf-8'),
            fullPath,
          );
          parsedTopics.push(topic);

          if (seenIds.has(topic.id)) {
            duplicateIds.push(
              `${topic.id}: ${seenIds.get(topic.id)} vs ${relPath}`,
            );
          } else {
            seenIds.set(topic.id, relPath);
          }

          if (topic.resource && !validResources.has(topic.resource)) {
            invalidResources.push(`${relPath}: resource="${topic.resource}"`);
          }
        }
      }

      const brokenRelated: string[] = [];
      for (const topic of parsedTopics) {
        for (const relId of topic.related ?? []) {
          if (!seenIds.has(relId)) {
            brokenRelated.push(`${topic.id} -> "${relId}"`);
          }
        }
      }

      expect(duplicateIds).toEqual([]);
      expect(invalidResources).toEqual([]);
      expect(brokenRelated).toEqual([]);

      await service.reloadDocs(activeDirs);
      const supplierReturnsCtx = await service.getContextHelp(
        '/shipments/returns',
        'admin',
      );
      expect(supplierReturnsCtx.topic?.id).toBe('purchase-returns');
    });

    it('should build Casbin-filtered search index with sections, fields, and exclude CHANGELOG.md', async () => {
      fs.writeFileSync(
        path.join(tempDir, 'CHANGELOG.md'),
        `# Changelog\n\n## v1.0.0\nInitial release.\n`,
      );
      await service.reloadDocs(tempDir);

      const adminIndex = await service.getSearchIndex('admin');
      const viewerIndex = await service.getSearchIndex('viewer');

      // Excludes CHANGELOG.md
      expect(adminIndex.some((e) => e.slug.toLowerCase() === 'changelog')).toBe(
        false,
      );
      // Includes restricted doc for admin, filters it out for viewer
      expect(adminIndex.some((e) => e.slug === 'restricted-doc')).toBe(true);
      expect(viewerIndex.some((e) => e.slug === 'restricted-doc')).toBe(false);

      const salesEntry = adminIndex.find((e) => e.slug === 'sales-orders');
      expect(salesEntry).toBeDefined();
      expect(salesEntry?.fields).toEqual([
        {
          k: 'customer_id',
          t: 'Customer',
          s: 'Select customer account',
        },
      ]);
      expect(salesEntry?.routes).toContain('/sales-orders');
      expect(salesEntry?.sections.length).toBeGreaterThan(0);

      fs.rmSync(path.join(tempDir, 'CHANGELOG.md'), { force: true });
    });

    it('should index all real docs/user/*.md cleanly within lightweight gzipped budget', async () => {
      const realDocsDir = path.resolve(__dirname, '../../../../docs/user');
      if (!fs.existsSync(realDocsDir)) return;

      await service.reloadDocs(realDocsDir);
      const index = await service.getSearchIndex('admin');

      expect(index.length).toBeGreaterThan(30);
      expect(index.some((e) => e.slug.toLowerCase() === 'changelog')).toBe(
        false,
      );

      const invoices = index.find((e) => e.slug === 'sales-invoices');
      expect(invoices).toBeDefined();
      expect(
        invoices?.sections.some((s) => s.c.includes('sales_invoice_lines')),
      ).toBe(true);
      expect(invoices?.fields.some((f) => f.k === 'invoice_number')).toBe(true);

      const rawJson = JSON.stringify(index);
      const gzippedBytes = zlib.gzipSync(Buffer.from(rawJson, 'utf-8')).length;
      // Lightweight budget: under 300 KB gzipped
      expect(gzippedBytes).toBeLessThan(300 * 1024);
    });
  });

  describe('help-search-index markdown parsing', () => {
    it('preserves snake_case identifiers, strips mermaid blocks, and unwraps italic words', () => {
      const md = `
# Ignored H1

Intro with _italic_ text and \`sales_invoice_lines\` plus tax_amount.

\`\`\`mermaid
stateDiagram-v2
  [*] --> Draft
\`\`\`

\`\`\`sql
SELECT sales_invoice_lines.tax_amount FROM sales_invoice_lines;
\`\`\`
`;
      const stripped = stripMarkdownForSearch(md);
      expect(stripped).toContain('italic');
      expect(stripped).not.toContain('_italic_');
      expect(stripped).toContain('sales_invoice_lines');
      expect(stripped).toContain('tax_amount');
      expect(stripped).not.toContain('stateDiagram-v2');
      expect(stripped).toContain('SELECT sales_invoice_lines.tax_amount');
    });

    it('extracts H2/H3 sections, custom heading IDs, span anchors, and deduplicates slugs', () => {
      const md = `
# Doc Title

Lead paragraph before headings.

## Overview {#custom-overview}

First section body.

<span id="span-anchor"></span>
### Details

Details body.

### Details

Second details body.

\`\`\`md
## Not A Real Heading
\`\`\`
`;
      const sections = extractSearchSections(md);
      expect(sections[0]).toEqual({
        h: '',
        a: '',
        c: 'Lead paragraph before headings.',
      });
      expect(sections[1]).toEqual({
        h: 'Overview',
        a: 'custom-overview',
        c: 'First section body.',
      });
      expect(sections[2]).toEqual({
        h: 'Details',
        a: 'span-anchor',
        c: 'Details body.',
      });
      expect(sections[3].h).toBe('Details');
      expect(sections[3].a).toBe('details');
      expect(sections[3].c).toContain('Second details body.');
      expect(sections[3].c).toContain('Not A Real Heading');
      expect(slugifyHeading('Pricing & Tax {#pricing-tax}')).toBe(
        'pricing-tax',
      );
    });
  });
});
