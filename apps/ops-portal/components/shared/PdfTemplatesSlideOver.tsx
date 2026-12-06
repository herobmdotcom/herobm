'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-hot-toast';
import * as api from '@herobm/sdk';
import {
  CUSTOMER_GROUP_REPORT_HOOKS,
  getErrorMessage,
  ReportDefinition,
  SUPPLIER_GROUP_REPORT_HOOKS,
} from '@herobm/shared';
import { useInheritance } from '@/hooks/useInheritance';
import { reportError } from '@/lib/api';
import { Button } from './Button';
import InheritedSelect from './InheritedSelect';
import SlideOver from './SlideOver';

export type PdfTemplateGroupData = {
  pdfTemplateOverrides?: Record<string, string | null>;
  [key: string]: unknown;
};

export interface PdfTemplatesSlideOverProps<
  T extends PdfTemplateGroupData = PdfTemplateGroupData,
> {
  isOpen: boolean;
  onClose: () => void;
  groupType: 'customer' | 'supplier';
  ownerLabel: string;
  data: Partial<T> | null;
  onSave: (updatedData: Partial<T>) => Promise<void>;
  templates: api.ReportDto[];
  systemAssignments: api.HookAssignmentDto[];
}

interface HookOverrideRowProps {
  hook: ReportDefinition;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  templates: api.ReportDto[];
  assignedReportId: string | undefined;
  systemDefaultLabel: string;
  disabled: boolean;
}

function HookOverrideRow({
  hook,
  value,
  onChange,
  templates,
  assignedReportId,
  systemDefaultLabel,
  disabled,
}: HookOverrideRowProps) {
  const options = useMemo(
    () =>
      templates
        .filter((tmpl) => tmpl.contexts?.includes(hook.context || ''))
        .map((tmpl) => ({ value: tmpl.id, label: tmpl.name })),
    [templates, hook.context],
  );

  const fallbacks = useMemo(
    () => [
      {
        value: assignedReportId ?? null,
        sourceLabel: systemDefaultLabel,
      },
    ],
    [assignedReportId, systemDefaultLabel],
  );

  const { inheritedValue, inheritedSourceLabel } = useInheritance(fallbacks);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-sm font-medium text-[var(--text-primary)]">
          {hook.name}
        </label>
        <span className="text-xs font-mono text-[var(--text-muted)]">
          {hook.hook}
        </span>
      </div>
      <InheritedSelect
        value={value || ''}
        onChange={(val) => onChange(val || null)}
        options={options}
        inheritedValue={inheritedValue}
        inheritedSourceLabel={inheritedSourceLabel}
        disabled={disabled}
      />
    </div>
  );
}

export default function PdfTemplatesSlideOver<
  T extends PdfTemplateGroupData = PdfTemplateGroupData,
>({
  isOpen,
  onClose,
  groupType,
  ownerLabel,
  data,
  onSave,
  templates,
  systemAssignments,
}: PdfTemplatesSlideOverProps<T>) {
  const tc = useTranslations('admin.common');
  const tCommon = useTranslations('common');

  const [overrides, setOverrides] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState(false);

  const applicableHooks = useMemo(
    () =>
      groupType === 'customer'
        ? CUSTOMER_GROUP_REPORT_HOOKS
        : SUPPLIER_GROUP_REPORT_HOOKS,
    [groupType],
  );

  const systemAssignmentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const assignment of systemAssignments) {
      map.set(assignment.hookSlug, assignment.reportId);
    }
    return map;
  }, [systemAssignments]);

  useEffect(() => {
    if (isOpen && data) {
      const initial: Record<string, string | null> = {};
      for (const hook of applicableHooks) {
        if (!hook.hook) continue;
        initial[hook.hook] = data.pdfTemplateOverrides?.[hook.hook] ?? null;
      }
      setOverrides(initial);
    }
  }, [isOpen, data, applicableHooks]);

  const handleSave = async () => {
    if (!data) return;
    try {
      setSaving(true);
      await onSave({ ...data, pdfTemplateOverrides: overrides });
      onClose();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err));
      reportError(err, 'PdfTemplatesSlideOver');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen || !data) return null;

  return (
    <SlideOver
      isOpen={isOpen}
      onClose={onClose}
      title={tc('pdfTemplatesTitle')}
      subtitle={ownerLabel}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {tCommon('cancel')}
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? tCommon('saving') : tCommon('save')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-[var(--text-muted)]">
          {tc('pdfTemplatesDescription')}
        </p>

        <div className="flex flex-col gap-4">
          {applicableHooks.map((hook) => {
            if (!hook.hook) return null;
            const hookSlug = hook.hook;
            return (
              <HookOverrideRow
                key={hookSlug}
                hook={hook}
                value={overrides[hookSlug]}
                onChange={(val) =>
                  setOverrides((prev) => ({ ...prev, [hookSlug]: val }))
                }
                templates={templates}
                assignedReportId={systemAssignmentMap.get(hookSlug)}
                systemDefaultLabel={tc('systemDefault')}
                disabled={saving}
              />
            );
          })}
        </div>
      </div>
    </SlideOver>
  );
}
