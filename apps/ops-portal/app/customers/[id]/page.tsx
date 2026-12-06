
"use client";

import { useState, use, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import EntityHeader from "@/components/shared/EntityHeader";
import EntityBanner from "@/components/shared/EntityBanner";
import { FrontendEnrichmentDecorator } from "@/components/shared/FrontendEnrichmentDecorator";
import * as api from "@herobm/sdk";
import DetailsLayout from "@/components/shared/DetailsLayout";
import { formatAmount } from "@/lib/currency";
import { formatLocalDate, toInputDateFormat, parseLocalDate } from "@/lib/date";
import ActivityTimeline, { TimelineEvent } from "@/components/shared/ActivityTimeline";
import { StateName } from "@/components/StateBadge";
import DetailTabGrid from "@/components/shared/DetailTabGrid";
import { SalesOrdersDetailGrid } from "@/components/shared/SalesOrdersDetailGrid";
import { ProjectsDetailGrid } from "@/components/shared/ProjectsDetailGrid";
import { ValidState } from "@/types/states";
import PageNav from "@/components/shared/PageNav";
import GroupSelect from "@/components/shared/GroupSelect";
import { Button } from '@/components/shared/Button';
import CustomerSelect from "@/components/shared/CustomerSelect";
import DiscountMatrixSlideOver from "@/components/shared/DiscountMatrixSlideOver";
import { ContactSlideOver } from "@/components/shared/ContactSlideOver";
import DeliveryAddressSlideOver from "@/components/shared/DeliveryAddressSlideOver";
import InfoCard from "@/components/shared/InfoCard";
import { ContactCard } from "@/components/shared/ContactCard";
import InheritedSelect from "@/components/shared/InheritedSelect";
import InheritedNumberInput from "@/components/shared/InheritedNumberInput";
import { useInheritance, useGroup } from "@/hooks/useInheritance";
import { useSettings } from "@/components/SettingsProvider";
import {
  getErrorMessage,
  CURRENCIES,
  COUNTRIES,
  CUSTOMER_STATE,
  PROJECT_STATE,
  PROJECT_BILLING_TYPE,
  SALES_INVOICE_STATE,
  getCurrencyForCountry,
  DATA_SOURCE_CONTEXT,
} from "@herobm/shared";
import { toast } from "react-hot-toast";
import { reportError } from "@/lib/api";
import EmailDocumentDialog from "@/components/shared/EmailDocumentDialog";
import CustomerPaymentSlideOver, {
  type CustomerPaymentExistingReceipt,
} from "@/components/shared/CustomerPaymentSlideOver";
import { routes } from "@/lib/routes";

import { CustomerDetailsTab } from "./components/CustomerDetailsTab";
import { CustomerContactsTab } from "./components/CustomerContactsTab";
import { CustomerAddressesTab } from "./components/CustomerAddressesTab";
import {
  CustomerInvoicesByPartGrid,
  CustomerOrdersByPartGrid,
  ViewModeTabs,
} from "./components/CustomerHistoryByPartGrid";
import { useAccount } from "./useCustomer";
import { useAuth } from "@/components/shared/AuthGate";
import {
  SystemResource,
  hasPermission,
  PAYMENT_TYPE,
  PAYMENT_STATE,
} from "@herobm/shared";

function getSalesInvoiceStatusBadgeClass(status: string) {
  const s = (status || '').toLowerCase();
  if (s === SALES_INVOICE_STATE.DRAFT || s === SALES_INVOICE_STATE.PARTIALLY_PAID) {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300';
  }
  if (s === SALES_INVOICE_STATE.INVOICED || s === SALES_INVOICE_STATE.PAID) {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300';
  }
  if (s === SALES_INVOICE_STATE.CANCELLED) {
    return 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300';
  }
  return 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]';
}

export default function AccountDetailPage({
  params: paramsPromise,
}: {
  params: Promise<{ id: string }>;
}) {
  const { baseCurrency, app } = useSettings();
  const t = useTranslations();
  const tSales = useTranslations("salesOrders");
  const tProjects = useTranslations("projects");
  const tCommon = useTranslations("common");
  const tStates = useTranslations("common.states");
  const params = use(paramsPromise);
  const router = useRouter();
  const { permissions } = useAuth();
  const canManageCredit = hasPermission(permissions, SystemResource.CREDIT_CONTROL, 'write');
  const canArchive = hasPermission(permissions, SystemResource.CUSTOMERS, 'archive');
  const canHandlePayments =
    hasPermission(permissions, SystemResource.PAYMENTS, 'handle') ||
    hasPermission(permissions, SystemResource.PAYMENTS, 'write');

  const {
    customer,
    loading,
    saving,
    dto,
    isDirty,
    isEditable,
    taxPositions,
    tradingTerms,
    hasDiscountRules,
    loadAccount,
    updateField,
    saveField,
    handleSave,
    archiveAccount,
    unarchiveAccount,
    creditAssessment,
    accountGroups,
  } = useAccount(params.id);

  useDocumentTitle(
    customer
      ? customer.customerNumber
        ? `${customer.customerNumber} - ${customer.name}`
        : customer.name
      : null,
  );



  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') as "details" | "contacts" | "delivery" | "salesOrders" | "projects" | "invoices" | "creditNotes" | "payments") || "details";
  const [activeTab, setActiveTab] = useState<
    "details" | "contacts" | "delivery" | "salesOrders" | "projects" | "invoices" | "creditNotes" | "payments"
  >(initialTab);
  const [ordersViewMode, setOrdersViewMode] = useState<"byOrder" | "byPart">("byOrder");
  const [invoicesViewMode, setInvoicesViewMode] = useState<"byInvoice" | "byPart">("byInvoice");

  // Document Dialog State & PDF Generator
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [emailDialogMode, setEmailDialogMode] = useState<'email' | 'print'>('email');
  const [activeDocumentType, setActiveDocumentType] = useState<'statement' | 'overdue-notice'>('statement');
  const [paymentSlideOverOpen, setPaymentSlideOverOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<CustomerPaymentExistingReceipt | null>(null);

  const handleGenerateDocumentPdf = async (customPdfText?: string) => {
    if (!customer) return;
    try {
      const isOverdue = activeDocumentType === 'overdue-notice';
      const response = isOverdue
        ? await api.pdfTemplatesControllerRunHook(
            'customer-overdue-notice',
            { customPdfText },
            {
              id: customer.customerId,
              context: DATA_SOURCE_CONTEXT.CUSTOMER_OVERDUE_NOTICE,
            },
          )
        : await api.pdfTemplatesControllerRunHook(
            'customer-statement',
            { customPdfText },
            {
              id: customer.customerId,
              context: DATA_SOURCE_CONTEXT.CUSTOMER_STATEMENT,
            },
          );
      const blob = response.data;
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      reportError(err, 'CustomerDetailPage:generateDocumentPdf');
      toast.error(
        activeDocumentType === 'overdue-notice'
          ? 'Failed to generate Overdue Notice PDF'
          : 'Failed to generate Customer Statement PDF',
      );
    }
  };










  const invoiceColumns = useMemo<any[] /* eslint-disable-line @typescript-eslint/no-explicit-any -- ColDef typing requires structural compatibility workaround */>(
    () => [
      { field: "invoiceId", headerName: "ID", hide: true },
      {
        field: "invoiceNumber",
        headerName: tSales("columns.invoiceNumber"),
        width: 150,
        pinned: "left",
        cellRenderer: (p: { value?: string; data?: { invoiceId?: string } }) => {
          if (!p.value) return "—";
          if (!p.data?.invoiceId) {
            return <span className="font-mono">{p.value}</span>;
          }
          return (
            <Link
              href={routes.salesInvoices.detail(p.data.invoiceId)}
              className="font-semibold text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: "orderNumber",
        headerName: tSales("columns.orderNumber"),
        minWidth: 150,
        flex: 1,
        cellRenderer: (p: { value?: string; data?: { salesOrderId?: string } }) => {
          if (!p.value) return "—";
          if (!p.data?.salesOrderId) {
            return <span className="font-mono">{p.value}</span>;
          }
          return (
            <Link
              href={routes.salesOrders.detail(p.data.salesOrderId)}
              className="text-[var(--accent)] hover:underline font-mono"
              onClick={(e) => e.stopPropagation()}
            >
              {p.value}
            </Link>
          );
        },
      },
      {
        field: "stateCode",
        headerName: tCommon("columns.status"),
        width: 130,
        cellRenderer: (p: { value?: string }) => {
          if (!p.value) return "—";
          const s = String(p.value).toLowerCase();
          const badgeClass = getSalesInvoiceStatusBadgeClass(s);
          const label = tStates.has(s as Parameters<typeof tStates>[0])
            ? tStates(s as Parameters<typeof tStates>[0])
            : String(p.value).toUpperCase();
          return (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider ${badgeClass}`}
            >
              {label}
            </span>
          );
        },
      },
      {
        field: "customerOrderNumber",
        headerName: tCommon("columns.customerPO"),
        width: 140,
        valueFormatter: (p: { value?: string | null }) => p.value || "—",
      },
      {
        field: "totalAmount",
        headerName: tSales("columns.amount"),
        type: "numericColumn",
        width: 130,
        valueGetter: (p: { data?: { totalAmount?: string | number | null } }) =>
          p.data?.totalAmount !== undefined && p.data?.totalAmount !== null
            ? parseFloat(String(p.data.totalAmount))
            : null,
        valueFormatter: (p: { value?: number | null; data?: { currencyCode?: string | null } }) => {
          if (p.value === null || p.value === undefined || isNaN(p.value)) return "—";
          return formatAmount(p.value, p.data?.currencyCode || baseCurrency);
        },
      },
      {
        field: "createdOn",
        headerName: tCommon("columns.date"),
        width: 120,
        valueFormatter: (p: { value?: string | number | Date | null }) =>
          p.value ? formatLocalDate(p.value) : "—",
      },
    ],
    [tCommon, tSales, tStates, baseCurrency],
  );

  type GridParam = { value?: string | number | null; data?: { currencyCode?: string } };

  const paymentColumns = useMemo<Record<string, unknown>[]>(
    () => [
      { field: "paymentNumber", headerName: "Payment No.", width: 150 },
      { field: "paymentDate", headerName: "Date", width: 150, valueFormatter: (p: GridParam) => formatLocalDate(p.value, undefined, "") },
      { field: "modeOfPayment", headerName: "Mode", width: 150 },
      { field: "totalAmount", headerName: "Total Amount", type: "numericColumn", width: 150, valueFormatter: (p: GridParam) => p.value ? formatAmount(Number(p.value), p.data?.currencyCode || baseCurrency) : "—" },
      { field: "unallocatedAmount", headerName: "Unallocated", type: "numericColumn", width: 150, valueFormatter: (p: GridParam) => p.value ? formatAmount(Number(p.value), p.data?.currencyCode || baseCurrency) : "—" },
      { field: "stateCode", headerName: "Status", width: 140, valueFormatter: (p: GridParam) => p.value ? (tStates.has(String(p.value).toLowerCase() as never) ? tStates(String(p.value).toLowerCase() as never) : String(p.value)) : "" }
    ],
    [tStates, baseCurrency],
  );

  const creditNoteColumns = useMemo<Record<string, unknown>[]>(
    () => [
      { field: "creditNoteNumber", headerName: "Note Number", width: 170 },
      {
        field: "orderNumber",
        headerName: "Order No",
        width: 150,
        valueGetter: (p: { data?: { orderNumber?: string; salesOrderNumber?: string } }) =>
          p.data?.orderNumber || p.data?.salesOrderNumber || "—",
      },
      {
        field: "returnNumber",
        headerName: "Return No",
        width: 150,
        valueGetter: (p: { data?: { returnNumber?: string; referenceNumber?: string } }) =>
          p.data?.returnNumber || p.data?.referenceNumber || "—",
      },
      {
        field: "createdOn",
        headerName: tCommon("columns.date"),
        width: 140,
        valueFormatter: (p: GridParam) =>
          formatLocalDate(p.value, undefined, ""),
      },
      {
        field: "totalAmount",
        headerName: "Total Amount",
        type: "numericColumn",
        width: 150,
        valueGetter: (p: { data?: { totalAmount?: string | number } }) =>
          p.data?.totalAmount ? parseFloat(String(p.data.totalAmount)) : null,
        valueFormatter: (p: GridParam) =>
          !p.value || p.value === 0
            ? "—"
            : formatAmount(Number(p.value), p.data?.currencyCode || baseCurrency),
      },
      {
        field: "outstandingAmount",
        headerName: "Outstanding",
        type: "numericColumn",
        width: 150,
        valueGetter: (p: { data?: { outstandingAmount?: string | number } }) =>
          p.data?.outstandingAmount !== undefined && p.data?.outstandingAmount !== null
            ? parseFloat(String(p.data.outstandingAmount))
            : null,
        valueFormatter: (p: GridParam) =>
          !p.value || p.value === 0
            ? "—"
            : formatAmount(Number(p.value), p.data?.currencyCode || baseCurrency),
      },
      {
        field: "stateCode",
        headerName: tCommon("columns.state"),
        width: 130,
        valueFormatter: (p: GridParam) => {
          if (!p.value) return "";
          const s = String(p.value).toLowerCase();
          return tStates.has(s as Parameters<typeof tStates>[0]) ? tStates(s as Parameters<typeof tStates>[0]) : String(p.value);
        },
      },
      { field: "notes", headerName: "Notes", flex: 1, minWidth: 160 },
    ],
    [tCommon, tStates, baseCurrency],
  );



  if (loading)
    return (
      <>
        <div className="p-8">{t("common.loading")}</div>
      </>
    );
  if (!customer)
    return (
      <>
        <div className="p-8">{t("common.noMatchingResults")}</div>
      </>
    );

  const visibleSections = [
    {
      id: "tab-details",
      label: t("customers.overview"),
      isSubPage: true,
      isActive: activeTab === "details",
      onClick: () => setActiveTab("details"),
      subtargets: [
        {
          id: "info-section",
          label: "Info",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("info-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        },
        ...(canManageCredit ? [{
          id: "credit-overview-section",
          label: "Credit",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("credit-overview-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        }] : []),
        {
          id: "pricing-section",
          label: "Financials",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("pricing-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        },
        {
          id: "address-section",
          label: "Billing Address",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("address-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        },

        {
          id: "bank-section",
          label: "Bank",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("bank-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        },
        ...(customer.childAccounts && customer.childAccounts.length > 0 ? [{
          id: "hierarchy-section",
          label: "Hierarchy",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("hierarchy-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        }] : []),
        {
          id: "activity-section",
          label: "Activity",
          onClick: () => {
            setActiveTab("details");
            setTimeout(
              () =>
                document
                  .getElementById("activity-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" }),
              50,
            );
          },
        },
      ],
    },
    {
      id: "tab-contacts",
      label: "Contacts",
      isSubPage: true,
      isActive: activeTab === "contacts",
      onClick: () => setActiveTab("contacts"),
    },
    {
      id: "tab-delivery",
      label: "Delivery",
      isSubPage: true,
      isActive: activeTab === "delivery",
      onClick: () => setActiveTab("delivery"),
    },
    {
      id: "tab-sales",
      label: t("customers.orders"),
      isSubPage: true,
      isActive: activeTab === "salesOrders",
      onClick: () => setActiveTab("salesOrders"),
    },
    {
      id: "tab-invoices",
      label: t("customers.invoices"),
      isSubPage: true,
      isActive: activeTab === "invoices",
      onClick: () => setActiveTab("invoices"),
    },
    {
      id: "tab-credit-notes",
      label: "Credit Notes",
      isSubPage: true,
      isActive: activeTab === "creditNotes",
      onClick: () => setActiveTab("creditNotes"),
    },
    {
      id: "tab-payments",
      label: "Payments",
      isSubPage: true,
      isActive: activeTab === "payments",
      onClick: () => setActiveTab("payments"),
    },
    {
      id: "tab-projects",
      label: tProjects("title"),
      isSubPage: true,
      isActive: activeTab === "projects",
      onClick: () => setActiveTab("projects"),
    },
  ];

  if (!customer || !dto) return null;

  return (
    <>
      <DetailsLayout
        header={
          <EntityHeader
            title={customer.name}
            subtitle={customer.customerNumber}
            isSaving={saving}
            nav={<PageNav sections={visibleSections} />}
          />
        }
        footerActions={
          canArchive && customer ? (
            customer.stateCode === CUSTOMER_STATE.ARCHIVED ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={unarchiveAccount}
                disabled={saving}
              >
                {t("salesOrders.buttons.unarchive")}
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className="text-red-500 border-red-500 hover:bg-red-50 hover:text-red-600 hover:border-red-600"
                onClick={archiveAccount}
                disabled={saving}
              >
                {t("salesOrders.buttons.archive")}
              </Button>
            )
          ) : undefined
        }
      >
        {customer.stateCode === CUSTOMER_STATE.ARCHIVED && (
          <div className="px-4 mb-4 py-3 rounded-lg flex items-center gap-3 bg-amber-500/10 border border-amber-500/30 text-amber-700">
            <div>
              <strong className="font-semibold text-amber-800">
                {t("salesOrders.archivedBannerTitle")}
              </strong>{" "}
              {t("salesOrders.archivedBannerBody")}
            </div>
          </div>
        )}

        {(customer.isSalesBlocked || Boolean(customer.overrideCreditHoldUntil && new Date(customer.overrideCreditHoldUntil) > new Date())) && (
          <div className="px-4 lg:px-6 pt-4">
            <EntityBanner
              type={customer.overrideCreditHoldUntil && new Date(customer.overrideCreditHoldUntil) > new Date() ? 'warning' : 'error'}
              title={customer.overrideCreditHoldUntil && new Date(customer.overrideCreditHoldUntil) > new Date() ? t('customers.creditHold.overriddenTitle') : t('customers.creditHold.activeTitle')}
              description={
                customer.overrideCreditHoldUntil && new Date(customer.overrideCreditHoldUntil) > new Date()
                  ? t('customers.creditHold.overriddenDesc', { date: toInputDateFormat(customer.overrideCreditHoldUntil) })
                  : customer.salesBlockReasons?.length
                  ? (customer.salesBlockReasons as string[]).map((r: string, index: number, array: string[]) => {
                      const text = t(`customers.creditHold.reasons.${r}` as Parameters<typeof t>[0]);
                      const isLast = index === array.length - 1;
                      
                      if (r === 'credit_limit_exceeded' && customer.creditAssessment) {
                        const balance = formatAmount(customer.creditAssessment.totalInvoiceBalance, customer.currencyCode || baseCurrency);
                        const limit = formatAmount(Number(customer.effectiveCreditLimit || 0), customer.currencyCode || baseCurrency);
                        return (
                          <span key={r}>
                            {text} ({balance} / {limit})
                            {!isLast && ' • '}
                          </span>
                        );
                      } else if (r === 'overdue_balance' && customer.creditAssessment) {
                        const overdue = formatAmount(customer.creditAssessment.overdueInvoiceBalance, customer.currencyCode || baseCurrency);
                        return (
                          <span key={r}>
                            {text} ({overdue}
                            {customer.creditAssessment.oldestOverdueInvoice && (
                              <>
                                {' - '}
                                {customer.creditAssessment.oldestOverdueInvoiceId ? (
                                  <Link href={`/sales-invoices/${customer.creditAssessment.oldestOverdueInvoiceId}`} className="underline hover:text-red-700">
                                    {customer.creditAssessment.oldestOverdueInvoice}
                                  </Link>
                                ) : (
                                  customer.creditAssessment.oldestOverdueInvoice
                                )}
                              </>
                            )}
                            )
                            {!isLast && ' • '}
                          </span>
                        );
                      }
                      return (
                        <span key={r}>
                          {text}
                          {!isLast && ' • '}
                        </span>
                      );
                    })
                  : t('customers.creditHold.activeDesc')
              }
              action={
                <div className="flex items-center gap-3 w-full md:w-auto">
                  {dto.overrideCreditHoldUntil && new Date(dto.overrideCreditHoldUntil) > new Date() && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      className="shrink-0"
                      onClick={() => {
                        updateField("overrideCreditHoldUntil", null);
                        saveField("overrideCreditHoldUntil", null);
                      }}
                      disabled={!isEditable}
                    >
                      {t("common.buttons.clear")}
                    </Button>
                  )}
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium whitespace-nowrap">
                      Override until:
                    </span>
                    <input
                      type="date"
                      className="input text-sm w-full md:w-auto"
                      value={toInputDateFormat(dto.overrideCreditHoldUntil)}
                      min={toInputDateFormat(new Date())}
                      disabled={!isEditable}
                      onChange={(e) => {
                        const date = e.target.value ? parseLocalDate(e.target.value) : null;
                        updateField("overrideCreditHoldUntil", date);
                        saveField("overrideCreditHoldUntil", date);
                      }}
                    />
                  </div>
                </div>
              }
            />
          </div>
        )}

        {activeTab === "salesOrders" && (
          ordersViewMode === "byOrder" ? (
            <SalesOrdersDetailGrid
              customerId={params.id}
              exportFileName={`orders-${customer.customerNumber}`}
              gridKey="customer-orders"
              headerActions={
                <div className="flex items-center gap-3">
                  <ViewModeTabs
                    value={ordersViewMode}
                    onChange={setOrdersViewMode}
                    options={[
                      { value: "byOrder", label: t("customers.historyViews.byOrder") },
                      { value: "byPart", label: t("customers.historyViews.byPart") },
                    ]}
                  />
                  <Button asChild size="sm" variant="primary">
                    <Link href={`/sales-orders/new?customerId=${encodeURIComponent(params.id)}`}>
                      {tSales("buttons.createOrder")}
                    </Link>
                  </Button>
                </div>
              }
            />
          ) : (
            <CustomerOrdersByPartGrid
              customerId={params.id}
              customerNumber={customer.customerNumber}
              headerActions={
                <div className="flex items-center gap-3">
                  <ViewModeTabs
                    value={ordersViewMode}
                    onChange={setOrdersViewMode}
                    options={[
                      { value: "byOrder", label: t("customers.historyViews.byOrder") },
                      { value: "byPart", label: t("customers.historyViews.byPart") },
                    ]}
                  />
                  <Button asChild size="sm" variant="primary">
                    <Link href={`/sales-orders/new?customerId=${encodeURIComponent(params.id)}`}>
                      {tSales("buttons.createOrder")}
                    </Link>
                  </Button>
                </div>
              }
            />
          )
        )}

        {activeTab === "projects" && (
          <ProjectsDetailGrid
            customerId={params.id}
            exportFileName={`projects-${customer.customerNumber}`}
            gridKey="customer-projects"
          />
        )}

        {activeTab === "invoices" && (
          invoicesViewMode === "byInvoice" ? (
            <DetailTabGrid
              title={tSales("invoicesCardHeading")}
              endpoint={`/api/sales-invoices?customerId=${encodeURIComponent(params.id)}&days=0&limit=50`}
              columns={invoiceColumns}
              gridKey="customer-invoices"
              urlPrefix="invoices"
              fetchAll
              rowIdField="invoiceId"
              rowHref={(row: { invoiceId?: string }) => row.invoiceId ? routes.salesInvoices.detail(row.invoiceId) : ''}
              headerActions={
                <ViewModeTabs
                  value={invoicesViewMode}
                  onChange={setInvoicesViewMode}
                  options={[
                    { value: "byInvoice", label: t("customers.historyViews.byInvoice") },
                    { value: "byPart", label: t("customers.historyViews.byPart") },
                  ]}
                />
              }
            />
          ) : (
            <CustomerInvoicesByPartGrid
              customerId={params.id}
              customerNumber={customer.customerNumber}
              headerActions={
                <ViewModeTabs
                  value={invoicesViewMode}
                  onChange={setInvoicesViewMode}
                  options={[
                    { value: "byInvoice", label: t("customers.historyViews.byInvoice") },
                    { value: "byPart", label: t("customers.historyViews.byPart") },
                  ]}
                />
              }
            />
          )
        )}

        {activeTab === "creditNotes" && (
          <DetailTabGrid
            title="Sales Credit Notes"
            endpoint={`/api/sales-credit-notes?customerId=${encodeURIComponent(params.id)}&limit=50`}
            columns={creditNoteColumns}
            gridKey="customer-credit-notes"
            urlPrefix="sales-credit-notes"
            fetchAll
            rowIdField="creditNoteId"
            rowHref={(row: { creditNoteId?: string }) => row.creditNoteId ? routes.salesCreditNotes.detail(row.creditNoteId) : ''}
          />
        )}

        {activeTab === "payments" && (
          <DetailTabGrid
            title="Payments"
            endpoint={`/api/payments?partyId=${encodeURIComponent(params.id)}`}
            columns={paymentColumns}
            gridKey="customer-payments"
            fetchAll
            headerActions={
              canHandlePayments ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setSelectedReceipt(null);
                    setPaymentSlideOverOpen(true);
                  }}
                >
                  {t("payments.applyReceipt.recordButton")}
                </Button>
              ) : undefined
            }
            onRowClicked={(row: {
              paymentId?: string;
              paymentNumber?: string;
              paymentType?: string;
              totalAmount?: string | number;
              unallocatedAmount?: string | number;
              stateCode?: string;
              modeOfPayment?: string;
              currencyCode?: string;
            }) => {
              if (
                canHandlePayments &&
                row?.paymentId &&
                row.paymentType === PAYMENT_TYPE.CUSTOMER_RECEIPT &&
                Number(row.unallocatedAmount || 0) > 0 &&
                (row.stateCode === PAYMENT_STATE.DRAFT ||
                  row.stateCode === PAYMENT_STATE.SUBMITTED)
              ) {
                setSelectedReceipt({
                  paymentId: row.paymentId,
                  paymentNumber: row.paymentNumber || "",
                  totalAmount: row.totalAmount ?? "0",
                  unallocatedAmount: row.unallocatedAmount ?? "0",
                  stateCode: row.stateCode,
                  modeOfPayment: row.modeOfPayment || "",
                  currencyCode: row.currencyCode || customer.currencyCode || baseCurrency,
                });
                setPaymentSlideOverOpen(true);
              }
            }}
          />
        )}

        {activeTab === "contacts" && (
          <CustomerContactsTab customer={customer} loadAccount={loadAccount} />
        )}

        {activeTab === "delivery" && (
          <CustomerAddressesTab customer={customer} loadAccount={loadAccount} />
        )}

        {activeTab === "details" && (
          <CustomerDetailsTab
            customer={customer}
            dto={dto}
            isEditable={isEditable}
            saving={saving}
            updateField={updateField}
            saveField={saveField}
            canManageCredit={canManageCredit}
            taxPositions={taxPositions}
            tradingTerms={tradingTerms}
            hasDiscountRules={hasDiscountRules}
            creditAssessment={creditAssessment}
            accountGroups={accountGroups}
            paramsId={params.id}
            onPrintStatement={() => {
              setActiveDocumentType('statement');
              setEmailDialogMode('print');
              setIsEmailDialogOpen(true);
            }}
            onEmailStatement={() => {
              setActiveDocumentType('statement');
              setEmailDialogMode('email');
              setIsEmailDialogOpen(true);
            }}
            onPrintOverdueNotice={() => {
              setActiveDocumentType('overdue-notice');
              setEmailDialogMode('print');
              setIsEmailDialogOpen(true);
            }}
            onEmailOverdueNotice={() => {
              setActiveDocumentType('overdue-notice');
              setEmailDialogMode('email');
              setIsEmailDialogOpen(true);
            }}
          />
        )}



        {customer && (
          <EmailDocumentDialog
            isOpen={isEmailDialogOpen}
            mode={emailDialogMode}
            orderId={customer.customerId}
            orderNumber={customer.customerNumber}
            customerId={customer.customerId}
            hookSlug={activeDocumentType === 'overdue-notice' ? 'customer-overdue-notice' : 'customer-statement'}
            title={
              emailDialogMode === 'print'
                ? activeDocumentType === 'overdue-notice'
                  ? 'Print Overdue Notice'
                  : 'Print Customer Statement'
                : activeDocumentType === 'overdue-notice'
                  ? 'Email Overdue Notice'
                  : 'Email Customer Statement'
            }
            defaultSubjectPrefix={activeDocumentType === 'overdue-notice' ? 'Overdue Notice' : 'Statement of Account'}
            documentName={activeDocumentType === 'overdue-notice' ? 'Overdue Notice' : 'Statement'}
            targetId={customer.customerId}
            contextSlug={
              activeDocumentType === 'overdue-notice'
                ? DATA_SOURCE_CONTEXT.CUSTOMER_OVERDUE_NOTICE
                : DATA_SOURCE_CONTEXT.CUSTOMER_STATEMENT
            }
            onClose={() => setIsEmailDialogOpen(false)}
            onSuccess={() => {
              setIsEmailDialogOpen(false);
              if (emailDialogMode !== 'print') {
                toast.success(
                  activeDocumentType === 'overdue-notice'
                    ? 'Overdue notice email queued successfully!'
                    : 'Statement email queued successfully!',
                );
              }
            }}
            onPreview={(customText) => handleGenerateDocumentPdf(customText)}
          />
        )}
        {customer && (
          <CustomerPaymentSlideOver
            open={paymentSlideOverOpen}
            onClose={() => {
              setPaymentSlideOverOpen(false);
              setSelectedReceipt(null);
            }}
            onSuccess={() => {
              window.dispatchEvent(new CustomEvent("grid-refresh-customer-payments"));
              window.dispatchEvent(new CustomEvent("grid-refresh-customer-invoices"));
              loadAccount();
            }}
            customerId={customer.customerId}
            customerName={customer.name}
            currencyCode={customer.currencyCode || baseCurrency}
            existingPayment={selectedReceipt}
          />
        )}
      </DetailsLayout>
    </>
  );
}
