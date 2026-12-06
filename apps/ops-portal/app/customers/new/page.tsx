'use client';

import { useDocumentTitle } from '@/hooks/useDocumentTitle';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import * as api from '@herobm/sdk';
import EntityHeader from '@/components/shared/EntityHeader';
import DetailsLayout from '@/components/shared/DetailsLayout';
import { useTranslations } from 'next-intl';
import { CURRENCIES } from '@/lib/currency';
import GroupSelect from '@/components/shared/GroupSelect';
import CustomerSelect from '@/components/shared/CustomerSelect';
import OrganizationSelect, { Organization } from '@/components/shared/OrganizationSelect';
import { OrganizationCard } from '@/components/shared/OrganizationCard';
import { FrontendEnrichmentDecorator } from '@/components/shared/FrontendEnrichmentDecorator';
import { getErrorMessage, COUNTRIES, getCurrencyForCountry } from '@herobm/shared';
import { useSettings } from '@/components/SettingsProvider';
import InheritedSelect from '@/components/shared/InheritedSelect';
import InheritedNumberInput from '@/components/shared/InheritedNumberInput';
import { useGroup, useInheritance } from '@/hooks/useInheritance';
import { useTaxPositions, useCustomerGroups, useTradingTerms } from '@/hooks/useReferenceData';
import { Button } from '@/components/shared/Button';

export default function NewAccountPage() {
  useDocumentTitle('New Customer');
  const t = useTranslations('customers');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const { baseCurrency, organization, app } = useSettings();
  
  const defaultCountry = organization?.country || '';
  const defaultCurrency = getCurrencyForCountry(defaultCountry) || baseCurrency || 'EUR';

  const [submitting, setSubmitting] = useState(false);
  const [selectedOrganization, setSelectedOrganization] = useState<Organization | null>(null);
  const [dto, setDto] = useState({
    organizationId: '',
    customerNumber: '',
    name: '',
    emailAddress1: '',
    telephone1: '',
    billingAddressCountry: defaultCountry,
    customerGroupId: '',
    taxPositionId: '',
    currencyCode: defaultCurrency,
    notes: '',
    parentCustomerId: '',
    businessNumber: '',
    isTaxRegistered: false,
    tradingTermsId: '',
    creditLimit: '',
    isOnCreditHold: null as boolean | null,
    earlyPaymentDiscount: '',
    earlyPaymentDiscountDays: '',
  });
  const { taxPositions } = useTaxPositions();
  const { customerGroups } = useCustomerGroups();
  const { tradingTerms } = useTradingTerms();

  const selectedGroup = useGroup(customerGroups, dto.customerGroupId);

  const creditHoldInheritance = useInheritance([
    { 
      value: selectedGroup?.isOnCreditHold === true ? 'true' : selectedGroup?.isOnCreditHold === false ? 'false' : null, 
      sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group'
    }
  ]);

  const taxPositionInheritance = useInheritance([
    { value: selectedGroup?.taxPositionId, sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group' },
    { value: app?.defaultCustomerTaxPositionId, sourceLabel: 'System Default' }
  ]);

  const tradingTermsInheritance = useInheritance([
    { value: selectedGroup?.tradingTermsId, sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group' },
    { value: app?.defaultCustomerTermsId, sourceLabel: 'System Default' }
  ]);

  const creditLimitInheritance = useInheritance([
    { value: selectedGroup?.creditLimit, sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group' }
  ]);

  const earlyPaymentDiscountInheritance = useInheritance([
    { value: (selectedGroup as { earlyPaymentDiscount?: string })?.earlyPaymentDiscount, sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group' }
  ]);

  const earlyPaymentDiscountDaysInheritance = useInheritance([
    { value: (selectedGroup as { earlyPaymentDiscountDays?: number })?.earlyPaymentDiscountDays, sourceLabel: selectedGroup?.groupCode ? `Group ${selectedGroup.groupCode}` : 'Group' }
  ]);

  const handleOrganizationSelect = (org: Organization | null) => {
    setSelectedOrganization(org);
    if (org) {
      setDto((prev) => ({
        ...prev,
        organizationId: org.organizationId || '',
        name: org.name || prev.name,
        businessNumber: org.businessNumber || prev.businessNumber,
        isTaxRegistered: org.isTaxRegistered ?? prev.isTaxRegistered,
        billingAddressCountry: org.headquartersCountry || prev.billingAddressCountry,
      }));
    } else {
      setDto((prev) => ({
        ...prev,
        organizationId: '',
        name: '',
        businessNumber: '',
        isTaxRegistered: false,
        billingAddressCountry: defaultCountry,
      }));
    }
  };

  const handleSubmit = async () => {
    if (!isValid || submitting) return;
    setSubmitting(true);

    try {
      const payload: api.CreateCustomerDto = {
        customerNumber: dto.customerNumber,
        name: dto.name,
        billingAddressCountry: dto.billingAddressCountry,
        isTaxRegistered: dto.isTaxRegistered,
      };
      if (dto.organizationId) payload.organizationId = dto.organizationId;
      if (dto.emailAddress1) payload.emailAddress1 = dto.emailAddress1;
      if (dto.telephone1) payload.telephone1 = dto.telephone1;
      if (dto.customerGroupId) payload.customerGroupId = dto.customerGroupId;
      if (dto.taxPositionId) payload.taxPositionId = dto.taxPositionId;
      if (dto.currencyCode) payload.currencyCode = dto.currencyCode;
      if (dto.notes) payload.notes = dto.notes;
      if (dto.parentCustomerId) payload.parentCustomerId = dto.parentCustomerId;
      if (dto.businessNumber) payload.businessNumber = dto.businessNumber;
      if (dto.tradingTermsId) payload.tradingTermsId = dto.tradingTermsId;
      if (dto.creditLimit) payload.creditLimit = dto.creditLimit;
      if (dto.isOnCreditHold !== null) payload.isOnCreditHold = dto.isOnCreditHold;
      if (dto.earlyPaymentDiscount) payload.earlyPaymentDiscount = dto.earlyPaymentDiscount;
      if (dto.earlyPaymentDiscountDays) {
        payload.earlyPaymentDiscountDays = Number(dto.earlyPaymentDiscountDays);
      }

      const res = await api.customersControllerCreate(payload);
      const customer = res.data;
      toast.success('Customer created');
      router.push(`/customers/${customer.customerId}`);
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const updateField = (field: string, value: unknown) => {
    setDto((prev) => ({ ...prev, [field]: value }));
  };

  const isValid = dto.customerNumber.trim() !== '' && dto.name.trim() !== '';

  
  
  return (
    <>
      <DetailsLayout
        showPrint={false}
        header={
          <EntityHeader
            title={t('buttons.createCustomer')}
            actions={
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => router.push('/customers')}
                  disabled={submitting}
                >
                  {tCommon('cancel')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSubmit}
                  disabled={!isValid || submitting}
                >
                  {submitting ? tCommon('saving') : t('buttons.createCustomer')}
                </Button>
              </>
            }
            showPrint={false}
          />
        }
      >
      <div className="max-w-5xl mx-auto flex flex-col gap-3 mb-6">
            <div className="card">
              <h3 className="section-heading">
                {/* eslint-disable-next-line i18next/no-literal-string -- icon */}
                <span className="material-symbols-outlined">link</span>
                { }
                Link to Existing Organization (Optional)
              </h3>
              <div className="mb-4">
                <OrganizationSelect
                  value={dto.organizationId || null}
                  onChange={handleOrganizationSelect}
                  disabled={submitting}
                />
              </div>
              {selectedOrganization && (
                <div className="mt-4">
                  <OrganizationCard organization={selectedOrganization} />
                </div>
              )}
            </div>

            {/* General Info Card */}
            <div className="card">
              <h3 className="section-heading">
                { }
                { }
                <span className="material-symbols-outlined">info</span>
                {t('generalInfo')}
              </h3>
              <div className="grid grid-cols-1 gap-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                      {t('columns.customerNumber')} *
                    </label>
                    <input
                      type="text"
                      className="input"
                      value={dto.customerNumber}
                      onChange={(e) => updateField('customerNumber', e.target.value)}
                      placeholder="e.g. ACME-001"
                      disabled={submitting}
                    />
                  </div>
                  {!selectedOrganization && (
                    <div>
                      <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                        {tCommon('columns.name')} *
                      </label>
                      <input
                        type="text"
                        className="input"
                        value={dto.name}
                        onChange={(e) => updateField('name', e.target.value)}
                        placeholder="e.g. Acme Corporation"
                        disabled={submitting}
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(!selectedOrganization || !(selectedOrganization as unknown as { headquartersCountry?: string }).headquartersCountry) && (
                    <div>
                      <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                        {tCommon('columns.country')} *
                      </label>
                      <select
                        className="input"
                        value={dto.billingAddressCountry}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateField('billingAddressCountry', val);
                          const newCurrency = getCurrencyForCountry(val);
                          if (newCurrency) {
                            updateField('currencyCode', newCurrency);
                          }
                        }}
                        disabled={submitting}
                      >
                        <option value="">{tCommon('notConfigured')}</option>
                        {COUNTRIES.map((c: { code: string; name: string }) => (
                          <option key={c.code} value={c.code}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className={selectedOrganization ? "md:col-span-2" : ""}>
                    <label className="block text-xs font-medium mb-1.5 text-[var(--text-muted)]">
                      {tCommon('columns.currency')} *
                    </label>
                    <select
                      className="input"
                      value={dto.currencyCode}
                      onChange={(e) => updateField('currencyCode', e.target.value)}
                      disabled={submitting}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} - {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
      </div>
      </DetailsLayout>
    </>
  );

}
