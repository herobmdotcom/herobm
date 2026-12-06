'use client';

import React, { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'react-hot-toast';
import { getErrorMessage } from '@herobm/shared';
import { Button } from '@/components/shared/Button';

export interface OverrideDiscountLimitModalProps {
  isOpen: boolean;
  violationMessage?: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export default function OverrideDiscountLimitModal({
  isOpen,
  violationMessage,
  onClose,
  onConfirm,
}: OverrideDiscountLimitModalProps) {
  const t = useTranslations();
  const tSales = useTranslations('salesOrders');
  const titleId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setReason('');
      setSubmitting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      toast.error(tSales('discountLimit.noReasonError'));
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(trimmed);
      toast.success(tSales('discountLimit.success'));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border)] rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--border)]">
          <h3 id={titleId} className="text-lg font-semibold text-[var(--text-primary)]">
            {tSales('discountLimit.title')}
          </h3>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="px-6 py-4">
            <p className="text-sm text-[var(--text-secondary)] mb-3">
              {tSales('discountLimit.description')}
            </p>
            {violationMessage && (
              <div className="mb-4 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
                {violationMessage}
              </div>
            )}
            <div>
              <label
                htmlFor={reasonId}
                className="block text-sm font-medium text-[var(--text-secondary)] mb-1"
              >
                {tSales('discountLimit.reasonLabel')}
              </label>
              <textarea
                id={reasonId}
                className="input w-full min-h-[100px] resize-y"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={tSales('discountLimit.reasonPlaceholder')}
                required
                autoFocus
                disabled={submitting}
              />
            </div>
          </div>

          <div className="px-6 py-4 bg-[var(--bg-secondary)] border-t border-[var(--border)] flex justify-end gap-3">
            <Button
              variant="secondary"
              type="button"
              onClick={onClose}
              disabled={submitting}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              className="!bg-amber-600 hover:!bg-amber-700 !text-white"
              disabled={submitting || !reason.trim()}
            >
              {submitting ? tSales('discountLimit.overriding') : tSales('discountLimit.overrideBtn')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
