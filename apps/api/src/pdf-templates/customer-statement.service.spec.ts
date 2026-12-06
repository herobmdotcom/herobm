import { NotFoundException } from '@nestjs/common';
import { CustomerStatementService } from './customer-statement.service';

import { CUSTOMER_STATE, PAYMENT_TYPE } from '@herobm/shared';

describe('CustomerStatementService', () => {
  let service: CustomerStatementService;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      select: jest.fn(),
    };
    service = new CustomerStatementService(mockDb);
  });

  it('should throw NotFoundException if customer does not exist', async () => {
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        leftJoin: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            leftJoin: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      }),
    });

    await expect(service.assembleData('non-existent-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should assemble open-item customer statement excluding paid invoices and fully applied credits/payments', async () => {
    const customerHeader = {
      customerId: 'cust-1',
      customerNumber: 'CUST-001',
      currencyCode: 'AUD',
      creditLimit: '10000.00',
      stateCode: CUSTOMER_STATE.ACTIVE,
      termsDescription: 'Net 30 Days',
      termsCode: 'NET30',
      name: 'Acme Commercial Pty Ltd',
      headquartersAddressLine1: '100 Flinders Street',
      city: 'Melbourne',
      stateOrProvince: 'VIC',
      postalCode: '3000',
      country: 'Australia',
    };

    const invoices = [
      {
        invoiceId: 'inv-0',
        invoiceNumber: 'INV-0999',
        invoiceDate: new Date('2025-01-01T00:00:00Z'),
        dueDate: new Date('2025-01-31T00:00:00Z'),
        totalAmount: '500.00',
        outstandingAmount: '0.00',
        stateCode: 'paid',
        createdOn: new Date('2025-01-01T00:00:00Z'),
      },
      {
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-1001',
        invoiceDate: new Date('2026-08-01T00:00:00Z'),
        dueDate: new Date('2026-08-31T00:00:00Z'),
        totalAmount: '1200.00',
        outstandingAmount: '200.00',
        stateCode: 'partially_paid',
        createdOn: new Date('2026-08-01T00:00:00Z'),
      },
      {
        invoiceId: 'inv-2',
        invoiceNumber: 'INV-1002',
        invoiceDate: new Date('2026-08-10T00:00:00Z'),
        dueDate: new Date('2026-09-10T00:00:00Z'),
        totalAmount: '800.00',
        outstandingAmount: '800.00',
        stateCode: 'invoiced',
        createdOn: new Date('2026-08-10T00:00:00Z'),
      },
    ];

    const creditNotes = [
      {
        creditNoteId: 'cn-1',
        creditNoteNumber: 'CR-501',
        totalAmount: '200.00',
        outstandingAmount: '0.00',
        stateCode: 'posted',
        createdOn: new Date('2026-08-05T00:00:00Z'),
      },
      {
        creditNoteId: 'cn-2',
        creditNoteNumber: 'CR-502',
        totalAmount: '150.00',
        outstandingAmount: '150.00',
        stateCode: 'posted',
        createdOn: new Date('2026-08-12T00:00:00Z'),
      },
    ];

    const payments = [
      {
        paymentId: 'pmt-1',
        paymentNumber: 'PMT-801',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        paymentDate: new Date('2026-08-15T00:00:00Z'),
        modeOfPayment: 'EFT',
        totalAmount: '800.00',
        unallocatedAmount: '0.00',
        createdOn: new Date('2026-08-15T00:00:00Z'),
      },
      {
        paymentId: 'pmt-2',
        paymentNumber: 'PMT-802',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        paymentDate: new Date('2026-08-18T00:00:00Z'),
        modeOfPayment: 'EFT',
        totalAmount: '300.00',
        unallocatedAmount: '100.00',
        createdOn: new Date('2026-08-18T00:00:00Z'),
      },
    ];

    const bankAccount = {
      accountName: 'Operating Bank Account',
      metadata: {
        bankName: 'National Australia Bank',
        bsb: '083-004',
        accountNumber: '123456789',
      },
    };

    // 1. Mock customer header query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        leftJoin: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            leftJoin: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([customerHeader]),
              }),
            }),
          }),
        }),
      }),
    });

    // Mock glSettings query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue([{ baseCurrency: 'AUD' }]),
      }),
    });

    // 2. Mock invoices query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue(invoices),
        }),
      }),
    });

    // 3. Mock credit notes query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue(creditNotes),
        }),
      }),
    });

    // 4. Mock payments query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue(payments),
        }),
      }),
    });

    // 5. Mock bank account query
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([bankAccount]),
        }),
      }),
    });

    const result = await service.assembleData('cust-1', {
      customPdfText: 'Thank you for your prompt payments.',
    });

    expect(result.header.customerNumber).toBe('CUST-001');
    expect(result.header.customerName).toBe('Acme Commercial Pty Ltd');
    expect(result.header.currencyCode).toBe('AUD');
    // Only open invoices (INV-1001, INV-1002), unapplied CN (CR-502), and unapplied receipt (PMT-802)
    expect(result.lines.map((l) => l.documentNumber)).toEqual([
      'INV-1001',
      'INV-1002',
      'CR-502',
      'PMT-802',
    ]);
    expect(result.lines[0].type).toBe('Invoice (Part Paid)');
    expect(result.lines[0].debit).toBe('200.00');
    expect(result.lines[1].type).toBe('Invoice');
    expect(result.lines[1].debit).toBe('800.00');
    expect(result.lines[2].type).toBe('Credit Note');
    expect(result.lines[2].credit).toBe('150.00');
    expect(result.lines[3].type).toBe('Unapplied Payment');
    expect(result.lines[3].credit).toBe('100.00');
    // 200 + 800 - 150 - 100 = 750.00
    expect(result.summary.totalOutstanding).toBe('750.00');
    expect(result.bank.bankName).toBe('National Australia Bank');
    expect(result.customPdfText).toBe('Thank you for your prompt payments.');
  });

  it('should preserve negative credit balance and distinguish customer refunds (ADV-242)', async () => {
    const customerHeader = {
      customerId: 'cust-credit',
      customerNumber: 'CUST-CR1',
      currencyCode: 'AUD',
      creditLimit: '5000.00',
      stateCode: CUSTOMER_STATE.ACTIVE,
      termsDescription: 'Net 30 Days',
      termsCode: 'NET30',
      name: 'Prepaid Co',
      headquartersAddressLine1: '1 Collins St',
      city: 'Melbourne',
      stateOrProvince: 'VIC',
      postalCode: '3000',
      country: 'Australia',
    };

    const payments = [
      {
        paymentId: 'pmt-cr-1',
        paymentNumber: 'PMT-901',
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        paymentDate: new Date('2026-08-15T00:00:00Z'),
        modeOfPayment: 'EFT',
        totalAmount: '500.00',
        unallocatedAmount: '500.00',
        createdOn: new Date('2026-08-15T00:00:00Z'),
      },
      {
        paymentId: 'pmt-ref-1',
        paymentNumber: 'REF-902',
        paymentType: PAYMENT_TYPE.CUSTOMER_REFUND,
        paymentDate: new Date('2026-08-16T00:00:00Z'),
        modeOfPayment: 'EFT',
        totalAmount: '100.00',
        unallocatedAmount: '100.00',
        createdOn: new Date('2026-08-16T00:00:00Z'),
      },
    ];

    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        leftJoin: jest.fn().mockReturnValue({
          leftJoin: jest.fn().mockReturnValue({
            leftJoin: jest.fn().mockReturnValue({
              where: jest.fn().mockReturnValue({
                limit: jest.fn().mockResolvedValue([customerHeader]),
              }),
            }),
          }),
        }),
      }),
    });
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue([{ baseCurrency: 'AUD' }]),
      }),
    });
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue([]),
        }),
      }),
    });
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue([]),
        }),
      }),
    });
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          orderBy: jest.fn().mockResolvedValue(payments),
        }),
      }),
    });
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([]),
        }),
      }),
    });

    const result = await service.assembleData('cust-credit');
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0].type).toBe('Unapplied Payment');
    expect(result.lines[0].credit).toBe('500.00');
    expect(result.lines[1].type).toBe('Refund');
    expect(result.lines[1].debit).toBe('100.00');
    expect(result.summary.totalOutstanding).toBe('-400.00');
  });
});
