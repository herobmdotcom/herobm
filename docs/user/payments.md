---
id: payments
title: "Payments & Settlements"
description: "Record customer receipts, allocate payments against invoices, execute supplier payment runs, and print remittance advice."
category: "Finance"
order: 25
resource: "payments"
action: "read"
routes:
  - "/payments"
tags: ["payments", "receipts", "settlements", "ap", "ar", "remittance", "finance"]
fields:
  payment_number:
    title: "Payment / Receipt Number"
    summary: "Unique transaction identifier (e.g. PMT-2026-00088)."
  payment_type:
    title: "Payment Direction"
    summary: "Customer Receipt (Inbound) or Supplier Payment (Outbound)."
  payment_method:
    title: "Payment Method"
    summary: "Method used: Bank Transfer / EFT, Credit Card, Cash, Cheque."
  bank_account_id:
    title: "Bank Account"
    summary: "Company GL bank account credited or debited."
  total_paid:
    title: "Total Amount"
    summary: "Total monetary settlement value."
related:
  - "balances"
  - "sales-invoices"
  - "supplier-invoices"
  - "currency-and-precision"
  - "reconciliations"
---

# Payments & Settlements

The **Payments** module processes inbound cash receipts from customers and executes outbound payment runs to suppliers, allocating funds against specific invoices.

---

## Payment Lifecycle & Matching

```mermaid
flowchart LR
    A[Receive Bank Transfer / EFT] --> B[Record Payment]
    B --> C{Allocate to Invoices}
    C -- Full Match --> D[Close Invoices & Post Cash Receipt]
    C -- Partial Match --> E[Reduce Invoice Balance & Mark Partially Paid]
    C -- Unallocated --> F[Hold as Credit on Customer Account]
```

### 1. Allocation Rules & Exact-Cent Proration
- When recording a payment, you can allocate funds across one or more open invoices.
- **Lump-Sum Proration (Hare-Niemeyer Algorithm)**: When distributing a lump-sum deposit, settlement discount, or prepayment proportionally across multiple open invoices, HeroBM utilizes the **Hare-Niemeyer (Largest Remainder) algorithm**. This guarantees that sub-penny fractions are distributed deterministically so that the sum of all line allocations exactly equals 100.00% of the total payment amount without leaving orphaned fractional pennies.
- Any unallocated funds remain on the customer's account as unapplied credit, ready to be applied against future invoices.
- See the [Currency, Pricing & Rounding Rules](currency-and-precision) guide for complete mathematical invariants.

---

## Step-by-Step Workflows

### 1. Recording a Customer Payment
1. Go to **Finance** → **Payments** (`/payments`).
2. Click **New Payment**.
3. Choose the **Type** (`Customer Receipt`) and **Mode** (`EFT`, `Cash`, `Credit Card`, or `Cheque`). The **GL Bank Account** is automatically pre-filled from **Financial Settings** based on the selected mode (and can be overridden manually if needed).
4. Select the **Customer**, enter the **Total Amount** and **Date**, and click **Create Entry**.
5. The slide-over transitions directly into the **Allocate** view with that customer's open invoices loaded.
6. Toggle individual invoices, use **Partial** for partial settlements, or click **Auto-Allocate (Oldest First)** to apply funds chronologically.
7. Click **Save Allocations** to keep the payment in draft, or **Save & Submit** to allocate and post to the General Ledger in one step.

> **Default Bank Account Inheritance:** In **Administration** → **Settings** → **Financial**, configure a **Default Bank Account**. **EFT** and **Cheque** entries pre-fill this account directly, while **Cash** and **Credit Card** use their respective OTC Cash / OTC Card accounts — automatically inheriting the **Default Bank Account** when no separate override is configured.
>
> **Front-Line Customer Receipts (`payments:handle`):** Sales and OTC staff with `payments:handle` (without `payments:write`) do not see **Finance → Payments**, and instead accept and apply customer receipts directly from **Counter Sales**, **Customer** profiles, and **Sales Invoices**. Cash, Card, and EFT receipts post immediately; **Cheque** receipts are saved as **Draft** for Finance to review and submit here once cleared in the bank.

### 2. Creating a Supplier Payment Run
1. In the payments desk, select **Supplier Payment Run**.
2. Filter open vendor bills due for payment.
3. Select the invoices to pay and click **Generate Batch EFT / ABA File**.
4. Upload the file to your bank portal and click **Mark as Paid**.

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **Payment Number** | Unique payment reference. |
| **Payer / Payee** | Customer or Supplier account. |
| **Bank Account** | Company bank account involved. |
| **Payment Method** | EFT, Wire, Credit Card, Cheque. |
| **Allocated Amount** | Total applied to open bills. |
