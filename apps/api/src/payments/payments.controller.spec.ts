import {
  DATA_SOURCE_CONTEXT,
  PAYMENT_STATE,
  PAYMENT_TYPE,
} from '@herobm/shared';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import type { PaymentsAllocationService } from './payments-allocation.service';
import type { PaymentsCoreService } from './payments-core.service';
import type { PaymentsPostingService } from './payments-posting.service';
import type { PaymentsWriteService } from './payments-write.service';
import type { PaymentRunGeneratorService } from './payment-run-generator.service';
import type { DocumentDispatchService } from '../notifications/document-dispatch.service';

describe('PaymentsController (customer-receipts handle endpoints)', () => {
  let controller: PaymentsController;
  let coreService: { findOne: jest.Mock };
  let writeService: { createPaymentEntry: jest.Mock };
  let allocationService: { allocatePayment: jest.Mock };
  let postingService: Record<string, jest.Mock>;
  let runGeneratorService: Record<string, jest.Mock>;
  let documentDispatchService: { emailDocument: jest.Mock };

  beforeEach(() => {
    coreService = { findOne: jest.fn() };
    writeService = { createPaymentEntry: jest.fn() };
    allocationService = { allocatePayment: jest.fn() };
    postingService = {};
    runGeneratorService = {};
    documentDispatchService = { emailDocument: jest.fn() };

    controller = new PaymentsController(
      coreService as unknown as PaymentsCoreService,
      writeService as unknown as PaymentsWriteService,
      allocationService as unknown as PaymentsAllocationService,
      postingService as unknown as PaymentsPostingService,
      runGeneratorService as unknown as PaymentRunGeneratorService,
      documentDispatchService as unknown as DocumentDispatchService,
    );
  });

  describe('createCustomerReceipt', () => {
    it('pins paymentType to customer_receipt, omits glAccountBank, and honors submitImmediately for Cash/Card/EFT', async () => {
      writeService.createPaymentEntry.mockResolvedValue({
        paymentId: 'pay-1',
        stateCode: PAYMENT_STATE.SUBMITTED,
      });

      await controller.createCustomerReceipt(
        {
          paymentId: 'pay-1',
          partyId: 'cust-1',
          paymentDate: '2026-11-28',
          modeOfPayment: 'Cash',
          totalAmount: 120,
          currencyCode: 'AUD',
          referenceNumber: 'OTC-1',
          submitImmediately: true,
          allocations: [
            {
              referenceType: 'sales_invoice',
              referenceId: 'inv-1',
              allocatedAmount: 120,
            },
          ],
        },
        { username: 'otc-staff' },
      );

      expect(writeService.createPaymentEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentId: 'pay-1',
          paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
          partyId: 'cust-1',
          modeOfPayment: 'Cash',
          totalAmount: 120,
          submitImmediately: true,
        }),
        'otc-staff',
      );
      const passedDto = writeService.createPaymentEntry.mock.calls[0][0];
      expect(passedDto.glAccountBank).toBeUndefined();
      expect(passedDto.lines).toBeUndefined();
    });

    it('forces submitImmediately to false for Cheque payments even when requested true', async () => {
      writeService.createPaymentEntry.mockResolvedValue({
        paymentId: 'pay-2',
        stateCode: PAYMENT_STATE.DRAFT,
      });

      await controller.createCustomerReceipt(
        {
          paymentId: 'pay-2',
          partyId: 'cust-1',
          paymentDate: '2026-11-28',
          modeOfPayment: 'Cheque',
          totalAmount: 250,
          currencyCode: 'AUD',
          referenceNumber: 'CHQ-001',
          submitImmediately: true,
        },
        { username: 'otc-staff' },
      );

      expect(writeService.createPaymentEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
          modeOfPayment: 'Cheque',
          submitImmediately: false,
        }),
        'otc-staff',
      );
    });
  });

  describe('allocateCustomerReceipt', () => {
    it('allocates when target payment is a customer_receipt', async () => {
      coreService.findOne.mockResolvedValue({
        paymentId: 'pay-1',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
      });
      allocationService.allocatePayment.mockResolvedValue({
        paymentId: 'pay-1',
      });

      const dto = {
        allocations: [
          {
            referenceType: 'sales_invoice' as const,
            referenceId: 'inv-1',
            allocatedAmount: 50,
          },
        ],
      };

      await controller.allocateCustomerReceipt('pay-1', dto, {
        username: 'otc-staff',
      });

      expect(allocationService.allocatePayment).toHaveBeenCalledWith(
        'pay-1',
        dto,
        'otc-staff',
      );
    });

    it('rejects non-customer_receipt payments with ForbiddenException', async () => {
      coreService.findOne.mockResolvedValue({
        paymentId: 'pay-sup',
        paymentType: PAYMENT_TYPE.SUPPLIER_PAYMENT,
      });

      await expect(
        controller.allocateCustomerReceipt(
          'pay-sup',
          {
            allocations: [
              {
                referenceType: 'sales_invoice',
                referenceId: 'inv-1',
                allocatedAmount: 50,
              },
            ],
          },
          { username: 'otc-staff' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(allocationService.allocatePayment).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when payment does not exist', async () => {
      coreService.findOne.mockResolvedValue(null);

      await expect(
        controller.allocateCustomerReceipt(
          'missing',
          { allocations: [] },
          { username: 'otc-staff' },
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('emailCustomerReceipt', () => {
    it('dispatches customer-payment-receipt for customer_receipt payments', async () => {
      coreService.findOne.mockResolvedValue({
        paymentId: 'pay-1',
        paymentNumber: 'PAY-20261128-0001',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
      });
      documentDispatchService.emailDocument.mockResolvedValue({
        success: true,
      });

      await controller.emailCustomerReceipt(
        'pay-1',
        {
          emailAddress: 'cust@example.com',
          subject: 'Receipt',
          body: 'Attached receipt',
        },
        { userId: 'u1', username: 'otc-staff', role: 'sales', email: null },
      );

      expect(documentDispatchService.emailDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          hookSlug: 'customer-payment-receipt',
          contextSlug: DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
          targetId: 'pay-1',
          emailAddress: 'cust@example.com',
        }),
        expect.objectContaining({ username: 'otc-staff' }),
      );
    });

    it('rejects supplier payments with ForbiddenException', async () => {
      coreService.findOne.mockResolvedValue({
        paymentId: 'pay-sup',
        paymentType: PAYMENT_TYPE.SUPPLIER_PAYMENT,
      });

      await expect(
        controller.emailCustomerReceipt(
          'pay-sup',
          {
            emailAddress: 'sup@example.com',
            subject: 'Remittance',
            body: 'Attached remittance',
          },
          { userId: 'u1', username: 'otc-staff', role: 'sales', email: null },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
