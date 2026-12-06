---
id: admin-users
title: "Users, Roles & Permissions"
description: "Manage operator accounts, role assignments, and granular Casbin RBAC access control policies."
category: "Administration"
order: 29
resource: "users"
action: "read"
routes:
  - "/admin/users"
  - "/admin/users/roles"
tags: ["users", "roles", "rbac", "permissions", "security", "access-control", "admin"]
fields:
  username:
    title: "Username"
    summary: "Unique login handle for the operator."
  email:
    title: "Email Address"
    summary: "Contact email for notifications and password recovery."
  role:
    title: "Assigned Role"
    summary: "System role (e.g. Administrator, Sales Manager, Warehouse Staff, Accountant, Read-Only)."
  is_active:
    title: "Account Status"
    summary: "Active or Suspended status preventing login."
related:
  - "admin-settings"
  - "technical-operations"
---

# Users, Roles & Permissions

The **Users & Roles** module manages operator accounts, authentication security, and granular Role-Based Access Control (RBAC) powered by Casbin.

---

## Access Control Model (RBAC)

```mermaid
flowchart LR
    User[User Account] -->|Assigned To| Role[Role e.g. Warehouse]
    Role -->|Enforces| Policy[Casbin Policy Matrix in PostgreSQL]
    Policy -->|Grants Permissions| Res[Resource & Action e.g. sales-orders:read, inventory:write]
```

### 1. Casbin 4-Tuple Model
HeroBM utilizes a 4-tuple Casbin policy model (`sub, obj, act, eft`) with **Deny-Override** resolution:
- **`sub` (Subject / Role)**: User identifier or assigned role.
- **`obj` (Object / Resource)**: Target system resource from `SystemResource` (e.g. `sales-orders`, `purchase-orders`, `inventory`, `gl`, `report`, `business_report`, `bulk_write`).
- **`act` (Action)**: Standardized authorization action: `read`, `write`, `archive`, `handle`, `invoice`, or `delete`.
- **`eft` (Effect)**: Explicit authorization effect (`allow` or `deny`).

### 2. Standard Predefined Roles
- **Administrator (`admin`)**: Full administrative access across all modules, configurations, and developer tools.
- **Sales Representative (`sales`)**: Quotes, Sales Orders, Customer profiles, Counter Sales, and front-line customer receipt handling (`payments:handle`) without access to Finance → Payments or supplier payouts.
- **Procurement (`procurement`)**: Suppliers, Purchase Orders, Goods Receiving, Supplier Invoices, and Purchase Returns.
- **Warehouse Operator (`warehouse`)**: Inbound Receiving, Putaway, Bin movements, Stocktakes, Picking, and Shipping dispatch.
- **Finance / Accountant (`finance`)**: Sales/Supplier Invoices, Credit Notes, General Ledger, Financial Statements, Balances, and Bank Reconciliations.
- **Read-Only Auditor (`viewer`)**: Read-only inspection across operational and financial records.
- **Service Roles (`agent`, `webhook`, `system`)**: Dedicated non-human roles for API keys, MCP agents, and automation pipelines.

---

## Step-by-Step Workflows

### 1. Creating a New User
1. Go to **Admin** → **Users** (`/admin/users`).
2. Click **Add User**.
3. Enter the **Username** and initial **Password** (plus optional display details).
4. Select the user's **Role** from the role dropdown.
5. Click **Create User**. Operators can subsequently enable Two-Factor Authentication (2FA) from their account settings, and administrators can reset 2FA or toggle account active status from `/admin/users`.

### 2. Modifying Role Permissions
1. Go to **Admin** → **Users** → **Roles & Permissions** (`/admin/users/roles`).
2. Select the target role.
3. Toggle permissions on the resource grid across standard actions (`read`, `write`, `archive`, `handle`, `invoice`, `delete`).
   - **Payments (`handle` vs. `write`):** Grant `payments:handle` to allow staff to accept customer receipts (Cash, Card, EFT, or Draft Cheque) and apply them to sales invoices from Counter Sales, Customer profiles, and Sales Invoices — without exposing **Finance → Payments**, supplier payment runs, ABA/NACHA bank exports, cancellations, or direct GL postings (which require `payments:write`).
   - **Bulk Operations (`bulk_write`):** Grant `bulk_write:write` to enable multi-row **Bulk Edit** actions on Customers, Suppliers, and Products grids.
4. Click **Save Permissions**. Policies update live in PostgreSQL without requiring an application restart.

---

## Field Reference

| Field | Description |
| :--- | :--- |
| **Username** | User login identity. |
| **Email** | Notifications and account email. |
| **Role** | Assigned access role determining Casbin permission policies. |
| **Resource** | System module (`sales-orders`, `purchase-orders`, `inventory`, `gl`, `report`, `business_report`, `bulk_write`, etc.). |
| **Action** | Allowed verb (`read`, `write`, `archive`, `handle`, `invoice`, `delete`). |
