---
id: sales-invoices
title: "Sales Invoices"
description: "Generate customer tax invoices from dispatched orders, post double-entry GL revenue journals, and track payment settlements."
category: "Sales"
order: 8
resource: "sales-orders"
action: "read"
routes:
  - "/sales-invoices"
  - "/sales-invoices/:id"
tags: ["invoices", "sales", "billing", "ar", "revenue", "tax", "payments", "email", "pdf"]
fields:
  invoice_number:
    title: "Invoice Number"
    summary: "Unique legal tax invoice number (e.g. INV-2026-00089)."
  sales_order_id:
    title: "Sales Order / Project Source"
    summary: "Originating sales order (nullable for Project-originated invoices, which link via project_id and project_ledger_entry_id)."
  due_date:
    title: "Payment Due Date"
    summary: "Commercial settlement date computed from customer trading terms."
  total_amount:
    title: "Total Gross Amount"
    summary: "Total invoice balance including line items, freight, and statutory taxes."
  outstanding_amount:
    title: "Outstanding Balance"
    summary: "Remaining unpaid balance after allocated payments and credit notes."
  state_code:
    title: "Invoice Status"
    summary: "Invoice state (Draft, Posted, Partially Paid, Paid, Cancelled, Archived)."
related:
  - "sales-orders"
  - "sales-credit-notes"
  - "payments"
  - "general-ledger"
  - "currency-and-precision"
  - "balances"
---

# Sales Invoices

The **Sales Invoices** module manages legal tax invoice billing, posting automated double-entry revenue journals to the General Ledger, emailing PDF invoices, and tracking payment settlements.

---

## Invoice Lifecycle & General Ledger Posting

```mermaid
stateDiagram-v2
    [*] --> Draft : Create Invoice from Dispatched Order
    Draft --> Posted : Post Invoice (GL Revenue & AR Debited)
    Draft --> Cancelled : Cancel Draft

    Posted --> PartiallyPaid : Partial Customer Payment Allocated
    Posted --> Paid : 100% Payment Settled
    Posted --> Archived : Archive (Fully Settled)

    PartiallyPaid --> Paid : Remaining Balance Settled
    Paid --> Archived : Archive
```

### 1. General Ledger Revenue Postings
Clicking **Post Invoice** writes an immutable transaction to the General Ledger:

```
Debit:  Accounts Receivable Control Account  (Total Gross Amount including tax)
Credit: Sales Revenue Account               (Net Line Items Total)
Credit: Output Tax / GST Payable            (Statutory Sales Tax Total)
```

### 2. Pricing, Compound Discounts & Tax Rounding
Invoice calculations strictly follow the platform's **[5-Tier Precision Architecture](currency-and-precision)** and snapshot `discount_percentage`, `tax_amount`, and `tax_category_id` on every `sales_invoice_lines` row at posting time so subsequent catalog/tax changes never alter historical invoices:
- **Line Pricing**: Evaluated with 28-decimal intermediate precision using strict Half-Up rounding (`Decimal.ROUND_HALF_UP`) to the currency's native minor unit (2 decimals for USD/EUR/AUD, 0 decimals for JPY/KRW).
- **Compound Discounts**: Multi-tier percentage discounts are evaluated multiplicatively and clamped strictly between 0% and 100% (`0 <= discount <= 100`).
- **Tax Extraction**: Handled cleanly for both tax-inclusive and tax-exclusive pricing without fractional penny leakage.
- **Project-Originated Invoices**: Invoices generated from the **Projects** module link directly via `project_id` and `project_ledger_entry_id` (with `sales_order_id` and `sales_order_line_id` left `null`), supporting both product lines and service/expense lines (`gl_account_id`, `description`).

### 3. Payment Due Date & Trading Terms Computation
Upon invoice creation, the system automatically resolves the customer's effective trading terms (`Customer Record` → `Customer Group` → `System Default`) to calculate the legal **Payment Due Date**:

* **`Net (Days from Invoice)` (`net`)**:
  * `Due Date = Invoice Date + Days`
  * Example: An invoice issued on June 5 with `NET30` (30 days) is assigned a due date of July 5.
* **`End of Month (EOM)` (`end_of_month`)**:
  * `Due Date = Last Day of Invoice Month + Days`
  * Example: An invoice issued on June 5 with `EOM30` (30 days EOM) takes the end of June (June 30) plus 30 days -> Due Date is July 30.
* **`Cash on Delivery (COD)` (`cash_on_delivery`)**:
  * `Due Date = Invoice Date` (zero days credit; payment due immediately upon receipt).

Payment terms and early settlement discount windows (e.g. 2% within 10 days) are rendered automatically on official customer Typst PDF invoices.

### 4. Database Immutability & Reversals
* Once posted, a sales invoice cannot be edited or deleted due to database immutability triggers (`herobm_core.prevent_financial_deletion`, `herobm_core.prevent_sales_invoice_modification`, and `herobm_core.prevent_sales_invoice_line_modification`).
* To correct or void a posted invoice, operators must issue a formal [Sales Credit Note](./sales_credit_notes.md).

---

## Step-by-Step Workflows

### 1. Invoicing Dispatched Sales Orders
1. Open the dispatched order in **Sales** → **Orders** (`/sales-orders/:id`).
2. Click **Create Invoice**. Dispatched quantities, customer pricing, and tax categories populate automatically.
3. Review lines, billing contact, and payment due date.
4. Click **Post Invoice** to commit to the General Ledger and Accounts Receivable.
5. In **Sales** → **Invoices** (`/sales-invoices`), locate the invoice and click **Email Invoice** to transmit the official branded Typst PDF invoice to the customer.

### 2. Recording a Customer Payment Against an Invoice
1. Open an unpaid or partially paid invoice (`/sales-invoices/:id`).
2. In the **Payment Allocations** card, click **Record Payment** (available to users with `payments:handle` or `payments:write`).
3. Choose the **Mode** (`Cash`, `Credit Card`, `EFT`, or `Cheque`), confirm the amount and allocation, and click **Record Payment**.
   - Cash, Credit Card, and EFT receipts post immediately and update the invoice's outstanding balance.
   - Cheque payments are saved as **Draft** until Finance confirms bank clearance.

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **Invoice Number** | Legal tax invoice identifier (`INV-...`). |
| **Customer** | Debtor account billed for the goods. |
| **Invoice Date** | Statutory tax point date. |
| **Due Date** | Settlement deadline based on customer trading terms. |
| **Gross Total** | Full payable amount including GST/VAT. |
| **Outstanding Amount** | Unpaid balance remaining on debtor ledger. |
| **Invoice Status** | Stage (`Draft`, `Posted`, `Partially Paid`, `Paid`, `Cancelled`, `Archived`). |
