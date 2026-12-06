import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OverrideDiscountLimitModal from '../OverrideDiscountLimitModal';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

jest.mock('react-hot-toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('OverrideDiscountLimitModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <OverrideDiscountLimitModal
        isOpen={false}
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('displays violation message and submits trimmed reason', async () => {
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    const onClose = jest.fn();

    render(
      <OverrideDiscountLimitModal
        isOpen={true}
        violationMessage="Discount 25% exceeds maximum allowed discount of 15%"
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText('Discount 25% exceeds maximum allowed discount of 15%'),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: 'discountLimit.overrideBtn' });
    expect(submitBtn).toBeDisabled();

    const textarea = screen.getByRole('textbox');
    fireEvent.change(textarea, { target: { value: '  VIP customer approval  ' } });
    expect(submitBtn).not.toBeDisabled();

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith('VIP customer approval');
    });
  });

  it('calls onClose on Cancel button and Escape key', () => {
    const onClose = jest.fn();
    render(
      <OverrideDiscountLimitModal
        isOpen={true}
        onClose={onClose}
        onConfirm={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
