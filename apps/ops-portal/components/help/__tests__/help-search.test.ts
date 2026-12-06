import {
  buildSnippet,
  matchesDocRoute,
  searchHelpIndex,
  slugifyHeading,
  splitHighlightParts,
  tokenizeQuery,
} from '../help-search';
import { HelpSearchIndexEntry } from '../HelpTypes';

const sampleIndex: HelpSearchIndexEntry[] = [
  {
    slug: 'sales-invoices',
    title: 'Sales Invoices',
    category: 'Sales',
    description: 'Generate customer tax invoices and post GL revenue journals.',
    tags: ['invoices', 'billing', 'tax'],
    routes: ['/sales-invoices', '/sales-invoices/:id'],
    fields: [
      {
        k: 'invoice_number',
        t: 'Invoice Number',
        s: 'Unique legal tax invoice number.',
      },
    ],
    sections: [
      {
        h: 'Pricing, Compound Discounts & Tax Rounding',
        a: 'pricing-compound-discounts-tax-rounding',
        c: 'Invoice calculations snapshot discount_percentage and tax_amount on every sales_invoice_lines row with 28 decimal intermediate precision.',
      },
    ],
  },
  {
    slug: 'admin-settings',
    title: 'Organization & Financial Settings',
    category: 'Administration',
    description: 'Configure organization base currency and custom fields.',
    tags: ['settings', 'currency', 'custom-fields'],
    routes: ['/admin/settings', '/admin/settings/custom-fields'],
    fields: [
      {
        k: 'baseCurrency',
        t: 'Base Currency',
        s: 'Primary functional reporting currency for the General Ledger.',
      },
    ],
    sections: [
      {
        h: 'Currency Precision',
        a: 'currency-precision',
        c: 'Uses 28 decimal precision for intermediate tax and FX math.',
      },
    ],
  },
];

describe('help-search engine', () => {
  it('tokenizes queries while preserving routes and snake_case identifiers', () => {
    expect(tokenizeQuery('/admin/settings/custom-fields')).toEqual([
      '/admin/settings/custom-fields',
    ]);
    expect(tokenizeQuery('  sales_invoice_lines, "28 decimal"! ')).toEqual([
      'sales_invoice_lines',
      '28',
      'decimal',
    ]);
  });

  it('matches frontmatter field keys directly with field anchor', () => {
    const results = searchHelpIndex(sampleIndex, 'baseCurrency');
    expect(results).toHaveLength(1);
    expect(results[0].slug).toBe('admin-settings');
    expect(results[0].matchKind).toBe('field');
    expect(results[0].matchLabel).toBe('Field: baseCurrency (Base Currency)');
    expect(results[0].anchor).toBe('field-baseCurrency');
  });

  it('matches snake_case SQL identifiers inside section bodies with section anchor', () => {
    const results = searchHelpIndex(sampleIndex, 'sales_invoice_lines');
    expect(results).toHaveLength(1);
    expect(results[0].slug).toBe('sales-invoices');
    expect(results[0].matchKind).toBe('section');
    expect(results[0].anchor).toBe('pricing-compound-discounts-tax-rounding');
    expect(results[0].snippet).toContain('sales_invoice_lines');
  });

  it('matches app routes directly', () => {
    const results = searchHelpIndex(sampleIndex, '/admin/settings/custom-fields');
    expect(results).toHaveLength(1);
    expect(results[0].slug).toBe('admin-settings');
    expect(results[0].matchKind).toBe('route');
    expect(results[0].matchLabel).toBe('/admin/settings/custom-fields');
  });

  it('boosts documents matching the current active route', () => {
    const withoutRoute = searchHelpIndex(sampleIndex, '28 decimal');
    expect(withoutRoute).toHaveLength(2);

    const onAdminRoute = searchHelpIndex(sampleIndex, '28 decimal', {
      currentRoute: '/admin/settings/custom-fields',
    });
    expect(onAdminRoute[0].slug).toBe('admin-settings');
    expect(onAdminRoute[0].isCurrentRoute).toBe(true);

    const onInvoiceDetail = searchHelpIndex(sampleIndex, '28 decimal', {
      currentRoute: '/sales-invoices/550e8400-e29b-41d4-a716-446655440000',
    });
    expect(onInvoiceDetail[0].slug).toBe('sales-invoices');
    expect(onInvoiceDetail[0].isCurrentRoute).toBe(true);
  });

  it('enforces multi-token threshold (all for <=3 tokens, 75% for >3 tokens)', () => {
    expect(searchHelpIndex(sampleIndex, '28 decimal nonexistent')).toHaveLength(0);
    // 4 tokens -> requires ceil(4 * 0.75) = 3 matches
    const fourToken = searchHelpIndex(
      sampleIndex,
      '28 decimal sales_invoice_lines nonexistent',
    );
    expect(fourToken).toHaveLength(1);
    expect(fourToken[0].slug).toBe('sales-invoices');
  });

  it('highlights tokens >= 2 chars longest-first without raw HTML', () => {
    const parts = splitHighlightParts('Use sales_invoice_lines for tax', [
      'a',
      'tax',
      'sales_invoice_lines',
    ]);
    expect(parts).toEqual([
      { text: 'Use ', highlight: false },
      { text: 'sales_invoice_lines', highlight: true },
      { text: ' for ', highlight: false },
      { text: 'tax', highlight: true },
    ]);
  });

  it('slugifies headings and supports custom IDs identically to backend', () => {
    expect(slugifyHeading('Pricing, Compound Discounts & Tax Rounding')).toBe(
      'pricing-compound-discounts-tax-rounding',
    );
    expect(slugifyHeading('Custom Heading {#my-anchor}')).toBe('my-anchor');
  });

  it('matches exact, parameterized, and prefix routes', () => {
    expect(matchesDocRoute('/sales-invoices/123', ['/sales-invoices/:id'])).toBe(true);
    expect(matchesDocRoute('/inventory/bins', ['/inventory/*'])).toBe(true);
    expect(matchesDocRoute('/customers', ['/sales-invoices'])).toBe(false);
  });

  it('builds word-boundary snippets around matched terms', () => {
    const longText =
      'Prefix words '.repeat(15) +
      'important_identifier appears right here in the middle ' +
      'trailing words '.repeat(15);
    const snippet = buildSnippet(longText, ['important_identifier'], 120);
    expect(snippet).toContain('important_identifier');
    expect(snippet.startsWith('...')).toBe(true);
    expect(snippet.endsWith('...')).toBe(true);
  });
});
