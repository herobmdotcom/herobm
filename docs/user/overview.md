---
id: overview
title: "System Overview"
description: "Core concepts, navigation structure, and interface conventions across HeroBM."
category: "Overview"
order: 0
routes:
  - "/"
  - "/help"
tags: ["overview", "navigation", "shortcuts", "help", "basics"]
fields:
  sidebar_nav:
    title: "Sidebar Navigation"
    summary: "Main menu organized by business function: Sales, Inventory, Purchasing, Manufacturing, Projects, CRM, Finance, Reporting, Admin, and Technical."
  help_drawer:
    title: "Contextual Help & Help Center"
    summary: "Slide-over drawer for immediate screen instructions plus the full-page Help Center (/help) for browsing and searching the full manual."
  keyboard_shortcuts:
    title: "Keyboard Shortcuts"
    summary: "Press '?' anywhere to toggle Help, '/' on Order pages to jump to product search, and 'Esc' to close drawers or cancel entry."
related:
  - "install-guide"
  - "tech-system-architecture"
  - "dashboard"
  - "sales-orders"
  - "inventory-management"
  - "purchase-orders"
  - "projects"
  - "general-ledger"
---

# System Overview

HeroBM is an integrated business management platform connecting sales, warehouse operations, purchasing, manufacturing, CRM, and accounting into a single real-time system.

---

## Navigation & Layout

```mermaid
flowchart LR
    A[Sidebar Navigation] --> B[Sales & Orders]
    A --> C[Inventory & Warehouse]
    A --> D[Purchasing & Suppliers]
    A --> E[Manufacturing & BOM]
    A --> F[Projects & Job Costing]
    A --> G[CRM & Contacts]
    A --> H[Finance & General Ledger]
    A --> I[Reports & Admin]
    A --> J[Technical]
```

### Main Interface Areas

1. **Sidebar Navigation (Left)**: Access all modules grouped by workflow. Sub-menus expand automatically based on your active page.
2. **Top Header**: Shows the current page title, search, notifications, and active filters.
3. **Workspace (Center)**: Main data tables, forms, dashboards, and analytical cards.
4. **User & Help Footer (Bottom Left)**:
   - **User Menu**: Click your name to open personal preferences or sign out.
   - **Help Button (`?`)**: Click to open contextual documentation for your current screen.

---

## Core System Concepts

### 1. Unified Organizations
Companies, customers, suppliers, and business contacts share a unified **Organization** foundation. An organization can be both a supplier and a customer without duplicating contact details.

### 2. Perpetual Real-Time Inventory
Every stock movement (receipt, transfer, pick, shipment, or adjustment) immediately updates on-hand and available balances. The single source of truth is the immutable stock ledger.

### 3. Integrated Accounting (General Ledger)
Operational actions post directly to the General Ledger:
- Invoicing a sales order debits Accounts Receivable and credits Revenue and Tax.
- Receiving goods updates Inventory Asset balances.
- Settling invoices posts cash and bank movements.

---

## Getting Help

- **Contextual Help Drawer**: Press `?` on your keyboard or click the **?** button at the bottom of the sidebar to view instructions and field definitions for the page you are on.
- **Full-Page Help Center (`/help`)**: Open `/help` (or click the expand icon from the Help Drawer) for a full-screen documentation browser with sidebar table of contents, topic search, and interactive Mermaid diagrams.
- **Search Topics**: Use the **Search** tab in either the Help Drawer or `/help` to find topics across User, Developer, and Technical manuals (filtered automatically by your Casbin role permissions).
- **Table of Contents**: Use the **Contents** tab to browse the manual organized by domain.
