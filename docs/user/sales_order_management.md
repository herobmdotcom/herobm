---
id: sales-orders
title: "Sales Orders"
description: "Manage customer sales orders, stock reservations, order confirmations, picking triggers, document emailing, and analysis codes."
category: "Sales"
order: 7
resource: "sales-orders"
action: "read"
routes:
  - "/sales-orders"
  - "/sales-orders/new"
  - "/sales-orders/:id"
tags: ["sales", "orders", "fulfillment", "pricing", "reservations", "credit-limit", "email", "analysis-codes", "customer-hold", "rules", "keyboard-shortcuts"]
fields:
  customer_id:
    title: "Customer Account"
    summary: "Debtor account. Automatically populates currency, credit limits, price scale, and default tax position."
  order_number:
    title: "Order Number"
    summary: "Unique sales order identifier (e.g. ORD-2026-00124)."
  required_date:
    title: "Required Delivery Date"
    summary: "Target customer receipt date used for fulfillment priority."
  fulfillment_location_id:
    title: "Fulfillment Warehouse"
    summary: "Warehouse facility from which items will be allocated, picked, and dispatched."
  opportunity_id:
    title: "Sales Opportunity"
    summary: "Associated CRM sales deal tracking commercial revenue rollups."
  state_code:
    title: "Order Status"
    summary: "Order state (Draft, Quoted, Confirmed, Picking, Shipped, Invoiced, Cancelled, Archived)."
related:
  - "sales-quotes"
  - "customers"
  - "crm"
  - "picking"
  - "inventory-shipping"
  - "sales-invoices"
  - "purchase-demands"
---

# Sales Orders

The **Sales Orders** module orchestrates customer order fulfillment, from initial draft creation to automated inventory reservation, warehouse picking triggers, document emailing, and final invoice generation.

---

## Sales Order Lifecycle & Automated Rules

```mermaid
stateDiagram-v2
    [*] --> Draft : Create Order
    Draft --> Quoted : Send as Quote
    Draft --> Confirmed : Confirm Order (Stock Allocated)
    Draft --> Cancelled : Cancel

    Quoted --> Confirmed : Customer Accepts
    Quoted --> Cancelled : Quote Expired / Declined

    Confirmed --> Picking : Warehouse Starts Picking (Auto)
    Confirmed --> Cancelled : Cancel (Release Allocation)

    Picking --> Shipped : Carrier Dispatches All Goods (Auto)
    Picking --> Confirmed : Pick Cancelled

    Shipped --> Invoiced : Generate & Post Invoice (Auto)

    Invoiced --> Archived : Archive
    Cancelled --> Archived : Archive
```

### Automated State Transition Rules Engine

The order engine continuously monitors warehouse events to advance order states without manual intervention:

| Rule Name | Event Trigger | Evaluation Condition | Target State |
| :--- | :--- | :--- | :--- |
| **`auto-advance-to-picking-on-first-pick`** | First Pick Recorded | Order is in `Confirmed` state and at least one item is picked | **`Picking`** |
| **`auto-ship-when-all-lines-dispatched`** | Outbound Shipment Dispatched | All order lines have `Quantity Shipped >= Ordered Quantity` | **`Shipped`** |
| **`auto-invoice-when-fully-invoiced`** | Sales Invoice Posted | All order lines are fully invoiced against posted AR invoices | **`Invoiced`** |

---

## Business Logic & Sourcing Controls

### 1. Stock Allocation vs. Backorders
* When an order is **Confirmed**, available stock in the designated fulfillment warehouse is immediately allocated, preventing other orders from claiming those units.
* If available stock is insufficient to fulfill the entire order, the system prompts the operator to **Generate Backorders**, routing the shortage quantity directly to the [Purchase Demands](./purchase_demands.md) queue.

### 2. Credit Limits & Customer Holds
* If the customer's total exposure exceeds their credit limit, or if the customer account is marked **On Credit Hold**, the system warns operators during order entry and blocks confirmation until approved by a credit manager.

### 3. Multi-Currency Order Pricing
* Orders lock in the customer's trading currency and the active exchange rate to the system base currency upon creation.
* Invoices, line totals, and taxes are calculated in the customer's currency, with base currency equivalents tracked for financial reporting.

### 4. CRM Opportunity Linkage & Deal Conversion
* Sales orders can be linked directly to a CRM **Opportunity** (`opportunityId`).
* When converting a winning deal directly from the CRM Opportunity pipeline, the link is established automatically.
* The order details card features a direct navigation link to the associated opportunity, and the order's booked value feeds the live deal revenue metric in the CRM module.

---

## Step-by-Step Workflows

### 1. Creating and Confirming an Order
1. Go to **Sales** → **Orders** (`/sales-orders`).
2. Click **New Sales Order** (`/sales-orders/new`).
3. Select the **Customer**. Price scale, currency, and tax positions load automatically.
4. Set the **Required Delivery Date** and **Fulfillment Warehouse**.
5. (Optional) Select or link an active **CRM Opportunity** to attribute booked revenue to a sales deal.
6. Add items, quantities, and line discounts. Discounts are enforced against the configured **Discount Matrix** maximums (see **Groups & System Settings**); users with `settings:write` permission may enter a reason to override a cap on a specific order.
7. Click **Confirm Order**. The system allocates inventory and queues the order for picking.
8. Click **Email Order Confirmation** to send the branded Typst PDF confirmation.

### 2. Rapid Keyboard Line Entry (No Mouse Required)
On any editable order's **Line Items** tab, you can add items continuously using only the keyboard:

| Key / Step | Action |
| :--- | :--- |
| **`/`** | Focus the **Add product** search box from anywhere on the page. |
| **Type + `↑` / `↓`** | Search by SKU or name and move the highlight (top match is highlighted automatically). |
| **`Enter`** | Stage the highlighted product and focus the **Qty** box with `1` pre-selected. |
| **Type qty + `Enter`** | Add the line item and return focus to the product search box for the next item. *(Press `Enter` twice for qty `1`.)* |
| **`Esc`** | Cancel a staged product (or close search results) and return to the search box. |

*Tip: Focusing any existing **Qty**, **Unit Price**, **Unit Cost**, or **Disc %** cell auto-selects its value — type the new number and press **`Enter`** to save. On draft orders, click **`+`** next to any line number to insert a new line directly above it, or drag the **`⋮⋮`** handle to reorder existing lines.*

### 3. Pricing Tab, Price History & Maximum Discount Overrides
- Open the **Pricing** tab on any sales order to inspect line-by-line gross margin, centralized cost resolution, and customer pricing tiers.
- Click the **Price History** action on a line item to open the **Price History** slide-over showing previous unit prices quoted or invoiced to that customer for the same SKU.
- If a line discount exceeds the customer/product **Discount Matrix** cap, an inline validation prompt appears; users with `settings:write` permission can authorize the exception via the **Override Discount Limit** modal (recording the approver, timestamp, and reason on the order).

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **Customer** | Debtor account purchasing goods. |
| **Order Number** | Unique order reference (`ORD-...`). |
| **Required Date** | Promised delivery date. |
| **Fulfillment Location** | Dispatch warehouse facility. |
| **Opportunity** | CRM sales deal associated with the order. |
| **Order Status** | Stage (`Draft`, `Quoted`, `Confirmed`, `Picking`, `Shipped`, `Invoiced`, `Cancelled`, `Archived`). |
| **Gross Margin %** | Calculated margin based on current WAC. |
| **Credit Hold** | Indicator showing if customer has an active credit block. |

---

## Notes & Tracking Reference Guide

The system clearly distinguishes between **internal** notes (private operational memos) and **external** instructions (printed on customer or carrier documents):

| Field Name | Origin / Scope | Classification | Target Audience | Where to Enter / Edit | Printed on Documents / PDFs |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Delivery Instructions** (`shippingNotes`) | Sales Order / Transfer Order / Outbound Shipment | **External** | Carrier drivers, dispatchers | Sales Order &rarr; **Delivery** card; Shipping workbench; individual Shipment override | **Printed on Shipping Labels** (`DELIVERY INSTRUCTIONS:` box). Included in Shipping Docket data payload (shipment-level `shippingNotes` overrides order-level instructions when set). |
| **Shipment Notes** (`notes`) | Outbound Shipment | **Internal** | Warehouse team, logistics history | **Create Shipment** dialog, **Pick & Ship** panel, Shipment details | Kept off customer documents; saved in shipment audit record and inventory dispatch memo (`DSP-DIR-...`). |
| **Order Notes** (`notes`) | Sales Order | **Internal** | Sales team, customer service, operations | Sales Order &rarr; **Notes** card; Counter Sales checkout | **Not printed** on any customer PDFs (Quotes, Confirmations, Invoices, Dockets) to prevent private sales remarks leaking. |
| **Tracking Number** (`trackingNumber`) | Outbound Shipment | **External** | Customer, carrier, warehouse | **Create Shipment** dialog, **Pick & Ship** panel, Shipping Workbench | **Printed on Shipping Dockets** and encoded as barcode/QR code on **Shipping Labels**. |
| **Line Item Comments** (`productDescription`) | Order Line (`lineType = 'Comment'`) | **External** | Customer, pickers, receiving dock | Sales Order lines table | **Printed directly in line item tables** on Quotes, Confirmations, Invoices, and Shipping Dockets. |
| **Document Cover / Intro Text** (`customPdfText` / `quoteIntroText`) | Dynamic PDF generation | **External** | Customer | Email / Print document modal dialog | **Printed in header banner** on Quotes, Order Confirmations, Invoices, and Shipping Dockets. |

