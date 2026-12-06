---
id: profit-and-loss
title: "Profit & Loss Statement"
description: "Analyze revenue, cost of goods sold (COGS), gross profit, operating expenses, and net income across fiscal periods or custom date ranges."
category: "Finance"
order: 24
resource: "gl"
action: "read"
routes:
  - "/general-ledger/profit-and-loss"
tags: ["profit-and-loss", "pnl", "income-statement", "revenue", "expenses", "cogs", "net-profit", "finance", "gl"]
fields:
  period_mode:
    title: "Period Selection"
    summary: "Filter by an existing Fiscal Period (with automatic Year-to-Date comparison) or a Custom Date Range."
  period_amount:
    title: "Period Amount"
    summary: "Net posted General Ledger activity for each income or expense account within the selected reporting window."
  ytd_amount:
    title: "Year-to-Date (YTD)"
    summary: "Cumulative posted balance from the start of the configured Fiscal Year through the period end date."
  net_profit:
    title: "Net Profit / (Loss)"
    summary: "Gross Profit (Revenue - Cost of Sales) minus Operating Expenses and Other Income/Expenses."
related:
  - "general-ledger"
  - "balance-sheet"
  - "cash-flow"
  - "fiscal-periods"
  - "balances"
---

# Profit & Loss Statement

The **Profit & Loss Statement** (Income Statement) summarizes operational revenue, direct costs, operating expenses, and bottom-line net profit derived directly from posted General Ledger journal entries (`GET /api/gl/profit-and-loss`).

---

## Core Financial Structure

```mermaid
flowchart TD
    REV[Operating Revenue] --> GP[Gross Profit]
    COGS[Less: Cost of Sales / COGS] --> GP
    GP --> OP[Operating Profit]
    OPEX[Less: Operating Expenses] --> OP
    OP --> NET[Net Profit / Loss]
    OTHER[Plus/Minus: Other Income & Expenses] --> NET
```

- **Revenue**: Posted credit activity across Income accounts (Sales Invoices, Project Billing, OTC Counter Sales, net of Sales Credit Notes).
- **Cost of Sales (COGS)**: Direct inventory cost postings from customer shipments, work order completions, and stock adjustments.
- **Gross Profit**: `Revenue - Cost of Sales`.
- **Operating Expenses**: Posted debit activity across Expense accounts (Supplier Invoices, overhead journals, freight, and operational costs).
- **Net Profit / (Loss)**: `Gross Profit - Operating Expenses + Other Income - Other Expenses`. Negative values are displayed in parentheses, e.g. `(1,250.00)`.

---

## Generating & Exporting the Statement

1. Go to **Finance** → **Profit & Loss** (`/general-ledger/profit-and-loss`).
2. Choose a reporting window:
   - **Fiscal Period**: Select a configured fiscal period to view both **Period Amount** and cumulative **Year-to-Date (YTD)** columns aligned with your configured **Fiscal Year Start Month** (under **Admin** → **Settings** → **Financial**).
   - **Custom Range**: Specify explicit **Start Date** and **End Date** bounds for ad-hoc operational analysis.
3. Review account-level rows grouped by financial statement section, with summary subtotals for Gross Profit, Operating Profit, and Net Profit.
4. Use the **Export** menu to export the statement (CSV / Excel / Print-formatted table) for management review or external accountants.

> [!NOTE]
> Only posted `gl_journal_entries` lines are included in the Profit & Loss statement. Draft invoices or unposted journal batches do not impact reported figures until posted.
