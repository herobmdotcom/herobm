---
id: custom-fields
title: "Custom Fields & Schema Builder"
description: "Configure custom JSON Schema metadata fields across Sales, Purchasing, Manufacturing, Inventory, Projects, CRM, and Finance entities."
category: "Administration"
order: 33
resource: "settings"
action: "read"
routes:
  - "/admin/settings/custom-fields"
tags: ["custom-fields", "metadata", "schema-builder", "json-schema", "settings", "admin", "extensibility"]
fields:
  entity_category:
    title: "Entity Category"
    summary: "Functional domain grouping (Sales, Purchasing, Manufacturing, Inventory, Projects, CRM, Finance) used to select which entity schema to edit."
  field_key:
    title: "Field Key"
    summary: "Machine-readable property name stored inside the entity's PostgreSQL JSONB custom_fields / metadata column."
  field_type:
    title: "Data Type"
    summary: "Supported schema input types: text, number, boolean, date, or dropdown enum options."
  required:
    title: "Required Flag"
    summary: "Enforces mandatory user entry on create/edit forms before saving records."
related:
  - "admin-settings"
  - "projects"
  - "crm"
  - "sales-orders"
  - "products"
---

# Custom Fields & Schema Builder

The **Custom Fields** module lets administrators extend HeroBM entities with structured, validated custom attributes without database migrations. Definitions are stored as standard JSON Schema objects and rendered dynamically in entity detail forms.

---

## Supported Entity Categories

Custom field schemas can be configured across **7 operational categories**:

| Category | Configurable Entities |
| :--- | :--- |
| **Sales** | Customers, Sales Orders, Sales Invoices, Sales Credit Notes, Sales Returns |
| **Purchasing** | Suppliers, Purchase Orders, Supplier Invoices, Goods Received, Purchase Returns |
| **Manufacturing** | Work Orders |
| **Inventory** | Products, Transfer Orders, Locations, Bins |
| **Projects** | Projects, Project Tasks |
| **CRM** | Organizations, Contacts, Opportunities, CRM Activities |
| **Finance** | General Ledger Journal Entries, Payments |

---

## Configuring Custom Fields

1. Go to **Admin** → **Settings** → **Custom Fields** (`/admin/settings/custom-fields`).
2. Select a category tab (**Sales**, **Purchasing**, **Manufacturing**, **Inventory**, **Projects**, **CRM**, or **Finance**) and click the target entity.
3. Use the visual **Schema Builder** to add, reorder, or edit properties:
   - Enter a **Label** and machine-readable **Field Key**.
   - Select the **Type** (String, Number, Boolean, Date, or Select/Enum with allowed options).
   - Optionally mark the field as **Required** and provide help/placeholder text.
4. Click **Save Schema** to immediately publish the fields to that entity's create and detail screens.

> [!IMPORTANT]
> Renaming or removing an existing **Field Key** does not delete historical values already persisted in existing records' JSONB `custom_fields` / `metadata` columns, but those values will no longer appear in the form until re-mapped.
