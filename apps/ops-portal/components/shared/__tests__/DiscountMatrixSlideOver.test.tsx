import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DiscountMatrixSlideOver from '../DiscountMatrixSlideOver';

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockProductGroups = jest.fn();

jest.mock('@herobm/sdk', () => ({
  __esModule: true,
  discountMatrixControllerList: (...args: unknown[]) => mockList(...args),
  discountMatrixControllerCreate: (...args: unknown[]) => mockCreate(...args),
  discountMatrixControllerUpdate: (...args: unknown[]) => mockUpdate(...args),
  discountMatrixControllerDelete: (...args: unknown[]) => mockDelete(...args),
  productGroupsControllerFindAll: (...args: unknown[]) => mockProductGroups(...args),
}));

jest.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (key: string) => (ns ? `${ns}.${key}` : key),
}));

jest.mock('react-hot-toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

describe('DiscountMatrixSlideOver', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProductGroups.mockResolvedValue({
      data: [
        { productGroupId: 'pg-1', groupCode: 'CBL', name: 'Cables' },
      ],
    });
  });

  it('loads base default and max discounts and updates both on blur', async () => {
    mockList.mockResolvedValue({
      data: [
        {
          discountMatrixId: 'dm-1',
          customerGroupId: 'cg-1',
          customerId: null,
          productGroupId: null,
          discountPercentage: '10.00',
          maxDiscountPercentage: '20.00',
        },
        {
          discountMatrixId: 'dm-2',
          customerGroupId: 'cg-1',
          customerId: null,
          productGroupId: 'pg-1',
          discountPercentage: null,
          maxDiscountPercentage: '5.00',
        },
      ],
    });
    mockUpdate.mockResolvedValue({ data: {} });

    render(
      <DiscountMatrixSlideOver
        open={true}
        onClose={jest.fn()}
        ownerLabel="VIP Group"
        customerGroupId="cg-1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('10.00')).toBeInTheDocument();
      expect(screen.getByDisplayValue('20.00')).toBeInTheDocument();
    });

    // Product-group cap-only row displays dash for default and 5.00% for max
    expect(screen.getByText('5.00%')).toBeInTheDocument();

    const maxInput = screen.getByDisplayValue('20.00');
    fireEvent.change(maxInput, { target: { value: '25.00' } });
    fireEvent.blur(maxInput);

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('dm-1', {
        discountPercentage: '10.00',
        maxDiscountPercentage: '25.00',
      });
    });
  });

  it('deletes wildcard rule when both default and max are cleared', async () => {
    mockList.mockResolvedValue({
      data: [
        {
          discountMatrixId: 'dm-1',
          customerGroupId: 'cg-1',
          customerId: null,
          productGroupId: null,
          discountPercentage: '10.00',
          maxDiscountPercentage: null,
        },
      ],
    });
    mockDelete.mockResolvedValue({ data: { deleted: true } });

    render(
      <DiscountMatrixSlideOver
        open={true}
        onClose={jest.fn()}
        ownerLabel="VIP Group"
        customerGroupId="cg-1"
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('10.00')).toBeInTheDocument();
    });

    const defaultInput = screen.getByDisplayValue('10.00');
    fireEvent.change(defaultInput, { target: { value: '' } });
    fireEvent.blur(defaultInput);

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('dm-1');
    });
  });
});
