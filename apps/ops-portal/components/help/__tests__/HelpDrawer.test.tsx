import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { HelpDrawer } from '../HelpDrawer';
import { HelpProvider, useHelp } from '../HelpContext';
import { resetHelpSearchIndexCache } from '../help-search';
import { Button } from '@/components/shared/Button';
import { customFetch } from '@herobm/sdk';

// Mock next/navigation
jest.mock('next/navigation', () => ({
  usePathname: () => '/sales-orders',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// Mock next-intl translations
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

// Mock @herobm/sdk
jest.mock('@herobm/sdk', () => {
  const original = jest.requireActual('@herobm/sdk');
  return {
    ...original,
    customFetch: jest.fn(),
  };
});

const mockTopic = {
  id: 'sales-orders',
  title: 'Sales Order Management',
  category: 'Sales',
  description: 'Manage sales orders and pricing.',
  routes: ['/sales-orders'],
  tags: ['sales', 'orders'],
  fields: {
    customer_id: {
      title: 'Customer',
      summary: 'Target customer account',
    },
  },
  content: '# Sales Orders\n\n> [!NOTE]\n> Test note alert.\n\nParagraph text here.',
  related: ['invoices'],
};

describe('MarkdownRenderer', () => {
  it('renders markdown headers, paragraphs, and custom alerts', () => {
    const markdown = `# Main Title\n\n> [!NOTE]\n> Important context\n\nRegular paragraph content.`;
    render(<MarkdownRenderer content={markdown} />);

    expect(screen.getByText('Main Title')).toBeInTheDocument();
    expect(screen.getByText('Regular paragraph content.')).toBeInTheDocument();
    expect(screen.getByText('Important context')).toBeInTheDocument();
    expect(screen.getByText('NOTE')).toBeInTheDocument();
  });

  it('renders markdown headers with deterministic id anchors and strips custom id syntax', () => {
    const markdown = `## Section One\n\n### Custom Heading {#custom-anchor}\n\n## Section One`;
    const { container } = render(<MarkdownRenderer content={markdown} />);

    expect(container.querySelector('#section-one')).toBeInTheDocument();
    expect(container.querySelector('#custom-anchor')).toHaveTextContent('Custom Heading');
    expect(container.querySelector('#section-one-1')).toBeInTheDocument();
  });

  it('escapes raw HTML tags and disables XSS injection in markdown and alerts (BL-059)', () => {
    const maliciousMarkdown = `
# Safe Heading
<script>window.pwned = true;</script>
<img src="x" onerror="alert(1)" alt="exploit" />
<iframe src="https://evil.com"></iframe>

> [!WARNING]
> <script>alert("nested xss");</script>
> <a href="javascript:alert(2)">malicious link</a>
`;
    const { container } = render(<MarkdownRenderer content={maliciousMarkdown} />);

    // Assert that no dangerous DOM elements are injected
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('img[onerror]')).toBeNull();

    // Verify the raw text content is escaped as text instead of parsed as HTML
    expect(container.textContent).toContain('<script>');
    expect(container.textContent).toContain('<iframe');
  });

  it('renders external links with target="_blank" and rewrites relative .md doc links', () => {
    const markdown = `Check [External Resource](https://github.com/frappe/erpnext) and [Fiscal Periods](./fiscal_periods.md).`;
    render(<MarkdownRenderer content={markdown} />);

    const externalLink = screen.getByRole('link', { name: 'External Resource' });
    expect(externalLink).toBeInTheDocument();
    expect(externalLink).toHaveAttribute('href', 'https://github.com/frappe/erpnext');
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');

    const internalLink = screen.getByRole('link', { name: 'Fiscal Periods' });
    expect(internalLink).toBeInTheDocument();
    expect(internalLink).toHaveAttribute('href', '/help?topic=fiscal-periods');
  });

  it('renders mermaid diagram container when mermaid code block is present', async () => {
    const markdown = `# Workflow\n\n\`\`\`mermaid\nstateDiagram-v2\n[*] --> Draft\n\`\`\`\n\nDetails below.`;
    render(<MarkdownRenderer content={markdown} />);

    expect(screen.getByText('Workflow')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Details below.')).toBeInTheDocument();
      expect(screen.getByTestId('mermaid-test-output')).toBeInTheDocument();
    });
  });

  it('opens enlarged modal on click and supports zoom in, zoom out, reset, and close', async () => {
    const markdown = `\`\`\`mermaid\nstateDiagram-v2\n[*] --> Draft\n\`\`\``;
    render(<MarkdownRenderer content={markdown} />);

    const diagramButton = screen.getByRole('button', { name: /enlargeDiagram/i });
    expect(diagramButton).toBeInTheDocument();

    // Click to enlarge
    fireEvent.click(diagramButton);

    expect(screen.getByRole('dialog', { name: /diagramView/i })).toBeInTheDocument();
    expect(screen.getByTestId('zoom-level-badge')).toHaveTextContent('100%');

    // Zoom In
    const zoomInBtn = screen.getByRole('button', { name: /zoomIn/i });
    fireEvent.click(zoomInBtn);
    expect(screen.getByTestId('zoom-level-badge')).toHaveTextContent('125%');

    // Zoom Out
    const zoomOutBtn = screen.getByRole('button', { name: /zoomOut/i });
    fireEvent.click(zoomOutBtn);
    expect(screen.getByTestId('zoom-level-badge')).toHaveTextContent('100%');

    // Zoom In and Reset Zoom
    fireEvent.click(zoomInBtn);
    expect(screen.getByTestId('zoom-level-badge')).toHaveTextContent('125%');
    const resetZoomBtn = screen.getByRole('button', { name: /resetZoom/i });
    fireEvent.click(resetZoomBtn);
    expect(screen.getByTestId('zoom-level-badge')).toHaveTextContent('100%');

    // Test Fit to Screen button
    const fitBtn = screen.getByRole('button', { name: /fitToScreen/i });
    expect(fitBtn).toBeInTheDocument();

    // Close Modal via close button
    const closeBtn = screen.getByRole('button', { name: /closeDiagram/i });
    fireEvent.click(closeBtn);
    expect(screen.queryByRole('dialog', { name: /diagramView/i })).not.toBeInTheDocument();

    // Reopen and test Escape key to close
    fireEvent.click(diagramButton);
    expect(screen.getByRole('dialog', { name: /diagramView/i })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /diagramView/i })).not.toBeInTheDocument();
  });
});

describe('HelpDrawer & HelpContext', () => {
  const mockCustomFetch = customFetch as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    resetHelpSearchIndexCache();
    mockCustomFetch.mockImplementation((url: string) => {
      if (url.startsWith('/help/context')) {
        return Promise.resolve({
          data: {
            topic: mockTopic,
            matchedRoute: '/sales-orders',
            relatedTopics: [{ id: 'invoices', title: 'Invoices', category: 'Sales' }],
          },
        });
      }
      if (url === '/help/topics') {
        return Promise.resolve({
          data: [
            {
              id: 'sales-orders',
              title: 'Sales Order Management',
              category: 'Sales',
              description: 'Manage sales orders.',
              order: 1,
              routes: ['/sales-orders'],
              tags: ['sales'],
            },
          ],
        });
      }
      if (url === '/help/topics/sales-orders') {
        return Promise.resolve({ data: mockTopic });
      }
      if (url === '/help/search-index') {
        return Promise.resolve({
          data: [
            {
              slug: 'sales-orders',
              title: 'Sales Order Management',
              category: 'Sales',
              description: 'Manage sales orders and pricing.',
              routes: ['/sales-orders'],
              tags: ['sales', 'orders'],
              fields: [
                {
                  k: 'customer_id',
                  t: 'Customer',
                  s: 'Target customer account',
                },
              ],
              sections: [
                {
                  h: 'Order Workflow',
                  a: 'order-workflow',
                  c: 'Manage sales orders with 28 decimal pricing and sales_invoice_lines.',
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({ data: null });
    });
  });

  function TestWrapper() {
    const { openHelp } = useHelp();
    return (
      <div>
        <Button onClick={() => openHelp()}>Open Help</Button>
        <HelpDrawer />
      </div>
    );
  }

  it('opens help drawer and displays contextual topic and field reference', async () => {
    render(
      <HelpProvider>
        <TestWrapper />
      </HelpProvider>,
    );

    // Click open button
    fireEvent.click(screen.getByText('Open Help'));

    await waitFor(() => {
      expect(screen.getByText('Sales Order Management')).toBeInTheDocument();
      expect(screen.getByText('Customer')).toBeInTheDocument();
      expect(screen.getByText('Target customer account')).toBeInTheDocument();
    });
  });

  it('allows switching to Table of Contents tab', async () => {
    render(
      <HelpProvider>
        <TestWrapper />
      </HelpProvider>,
    );

    fireEvent.click(screen.getByText('Open Help'));

    await waitFor(() => {
      expect(screen.getByText('tocTab')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('tocTab'));

    await waitFor(() => {
      expect(screen.getByText('categories')).toBeInTheDocument();
    });
  });

  it('lazy-loads search index only when Search tab is opened and searches client-side with keyboard support', async () => {
    render(
      <HelpProvider>
        <TestWrapper />
      </HelpProvider>,
    );

    // ZERO help requests on initial app load before Help is opened
    expect(mockCustomFetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Open Help'));

    await waitFor(() => {
      expect(screen.getByText('searchTab')).toBeInTheDocument();
    });

    // Still not fetched while on Context tab
    expect(mockCustomFetch).not.toHaveBeenCalledWith('/help/search-index', expect.anything());

    fireEvent.click(screen.getByText('searchTab'));

    await waitFor(() => {
      expect(mockCustomFetch).toHaveBeenCalledWith('/help/search-index', { method: 'GET' });
    });

    const searchInput = screen.getByLabelText('searchInputLabel');
    await userEvent.type(searchInput, 'sales_invoice_lines');

    await waitFor(() => {
      expect(screen.getByText('Order Workflow')).toBeInTheDocument();
      expect(screen.getByText('thisScreen')).toBeInTheDocument();
    });

    // Never calls legacy per-keystroke /help/search endpoint
    expect(mockCustomFetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/help/search?'),
      expect.anything(),
    );

    // Pressing Enter opens the active result (served from session cache since mockTopic was loaded via context)
    const callsBeforeEnter = mockCustomFetch.mock.calls.length;
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByText('Sales Order Management')).toBeInTheDocument();
    });
    expect(mockCustomFetch.mock.calls.length).toBe(callsBeforeEnter);

    // Closing and reopening Help does not re-fetch topics, context, or search index
    fireEvent.click(screen.getByLabelText('back'));
    fireEvent.click(screen.getByText('Open Help'));
    await waitFor(() => {
      expect(screen.getByText('Sales Order Management')).toBeInTheDocument();
    });
    expect(
      mockCustomFetch.mock.calls.filter(([url]) => url === '/help/topics'),
    ).toHaveLength(1);
    expect(
      mockCustomFetch.mock.calls.filter(([url]) => url === '/help/search-index'),
    ).toHaveLength(1);
    expect(
      mockCustomFetch.mock.calls.filter(([url]) =>
        String(url).startsWith('/help/context'),
      ),
    ).toHaveLength(1);
  });
});
