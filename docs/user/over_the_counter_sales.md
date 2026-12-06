---
id: over-the-counter-sales
title: "Over-the-Counter Sales & POS"
description: "Process walk-in counter sales, cash and card register settlements, instant inventory fulfillment, and receipt printing."
category: "Sales"
order: 11
resource: "sales-orders"
action: "read"
routes:
  - "/sales-orders/counter"
tags: ["pos", "counter-sales", "retail", "cash", "card", "receipts", "otc"]
fields:
  customer_id:
    title: "Customer (Optional)"
    summary: "Walk-in Cash Customer or assigned account debtor."
  payment_method:
    title: "Tender Type"
    summary: "Payment tender: Cash, EFTPOS / Card, Direct Deposit, Cheque (saved as Draft until cleared), or Customer Account."
  amount_tendered:
    title: "Amount Tendered"
    summary: "Physical cash handed over (calculates exact change required)."
related:
  - "sales-orders"
  - "sales-invoices"
  - "payments"
  - "inventory-management"
---

# Over-the-Counter Sales & POS

The **Over-the-Counter (OTC) Sales** module provides a streamlined Point-of-Sale (POS) interface for trade counters and physical branches, combining order creation, payment collection, stock decrement, and receipt printing into an atomic transaction.

---

## Counter Sales Transaction Architecture

```mermaid
flowchart TD
    A[Operator Scans Items at Trade Counter] --> B[Enter Cash / Card Payment]
    B --> C[Click Complete Sale]
    C --> D[1. Sales Order Auto-Completed & Invoiced]
    C --> E[2. Stock Decremented from Counter Bin]
    C --> F[3. Cash/Card GL Entry & Revenue Journal Posted Atomically]
    C --> G[4. Branded Thermal Receipt PDF Printed]
```

### 1. Atomic POS Execution
When the cashier completes an OTC sale, HeroBM executes in a single database transaction:
1. Creates a Sales Order in `Shipped` / `Invoiced` status.
2. Decrements inventory from the branch's counter bin.
3. Generates a fully paid Sales Invoice and records the payment entry into the Cash Drawer or EFTPOS clearing GL account.
4. Generates a compact thermal receipt formatted for counter printers.

### 2. General Ledger Prerequisites & Permissions
- **GL Accounts:** To process counter sales with cash, card, direct-deposit, or cheque settlement, configure a **Default Bank Account** in **Administration** → **Settings** → **Financial Settings** (`/admin/settings/financial`). **Default OTC Cash** and **Default OTC Card / EFTPOS** accounts automatically inherit from the Default Bank Account unless overridden with separate till or card-clearing accounts. Bank accounts are resolved automatically on the server, so counter staff do **not** need `gl:read` permission.
- **Permissions:** Counter staff need `payments:handle` (included by default in the `sales` role) to accept and apply customer receipts — they do **not** need `payments:write` or access to **Finance → Payments**.
- **Cheque Payments:** Cheques accepted at the counter are always saved as **Draft** receipts with the invoice allocation attached and do not post to the GL or reduce the invoice balance until Finance confirms bank clearance and submits the payment.

---

## Step-by-Step Workflows

### 1. Processing a Walk-In Sale
1. Go to **Sales** → **Counter Sales** (`/sales-orders/counter`).
2. Search or scan product SKUs to add items to the cart.
3. Select the customer (defaults to `Cash Sale / Walk-In`).
4. Select the **Payment Method** (`Cash` or `Card`).
5. For cash sales, enter the **Amount Tendered** to view change due.
6. Click **Complete Sale**. The receipt prints instantly, and stock decrements from the counter bin.

### 2. Rapid Keyboard Line Entry (No Mouse Required)
In the **Lines** section, you can add items continuously from the keyboard (in addition to hardware barcode scanning):

| Key / Step | Action |
| :--- | :--- |
| **`/`** | Focus the **Add product** search box from anywhere on the page. |
| **Type + `↑` / `↓`** | Search by SKU or name and move the highlight (top match is highlighted automatically). |
| **`Enter`** | Stage the highlighted product and focus the **Qty** box with `1` pre-selected. |
| **Type qty + `Enter`** | Add the line item with its catalog price and return focus to the search box for the next item. |
| **`Esc`** | Cancel a staged product (or close search results) and return to the search box. |

*Tip: Click **`+`** next to any line number to insert a new line above it, or drag the **`⋮⋮`** handle to reorder lines. Focusing any existing **Qty**, **Unit Price**, or **Disc %** cell auto-selects its value.*

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **Customer** | Account receiving the receipt (Cash Walk-In by default). |
| **Payment Method** | Cash, Card/EFTPOS, Direct Deposit, Cheque (Draft until cleared), or Trade Account. |
| **Tendered Amount** | Cash received from customer. |
| **Change Due** | Difference returned to walk-in customer. |
