import { relations } from 'drizzle-orm';
import {
  pdfTemplates,
  pdfTemplateHooks,
  customerGroupPdfHooks,
  supplierGroupPdfHooks,
  users,
  userSettings,
  webhooks,
  webhookDeliveries,
} from './system.schema';
import { organizations, customerGroups, supplierGroups } from './crm.schema';

export const pdfTemplatesRelations = relations(pdfTemplates, ({ many }) => ({
  hooks: many(pdfTemplateHooks),
  customerGroupHooks: many(customerGroupPdfHooks),
  supplierGroupHooks: many(supplierGroupPdfHooks),
}));

export const pdfTemplateHooksRelations = relations(
  pdfTemplateHooks,
  ({ one }) => ({
    template: one(pdfTemplates, {
      fields: [pdfTemplateHooks.reportId],
      references: [pdfTemplates.id],
    }),
  }),
);

export const customerGroupPdfHooksRelations = relations(
  customerGroupPdfHooks,
  ({ one }) => ({
    customerGroup: one(customerGroups, {
      fields: [customerGroupPdfHooks.customerGroupId],
      references: [customerGroups.customerGroupId],
    }),
    template: one(pdfTemplates, {
      fields: [customerGroupPdfHooks.reportId],
      references: [pdfTemplates.id],
    }),
  }),
);

export const supplierGroupPdfHooksRelations = relations(
  supplierGroupPdfHooks,
  ({ one }) => ({
    supplierGroup: one(supplierGroups, {
      fields: [supplierGroupPdfHooks.supplierGroupId],
      references: [supplierGroups.supplierGroupId],
    }),
    template: one(pdfTemplates, {
      fields: [supplierGroupPdfHooks.reportId],
      references: [pdfTemplates.id],
    }),
  }),
);

export const usersRelations = relations(users, ({ one, many }) => ({
  settings: one(userSettings, {
    fields: [users.userId],
    references: [userSettings.userId],
  }),
  ownedOrganizations: many(organizations),
}));

export const userSettingsRelations = relations(userSettings, ({ one }) => ({
  user: one(users, {
    fields: [userSettings.userId],
    references: [users.userId],
  }),
}));

export const webhooksRelations = relations(webhooks, ({ many }) => ({
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveriesRelations = relations(
  webhookDeliveries,
  ({ one }) => ({
    webhook: one(webhooks, {
      fields: [webhookDeliveries.webhookId],
      references: [webhooks.webhookId],
    }),
  }),
);
