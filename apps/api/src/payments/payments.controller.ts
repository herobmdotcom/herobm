import {
  DATA_SOURCE_CONTEXT,
  PAYMENT_TYPE,
  SystemResource,
} from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  forwardRef,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { EntityType } from '../common/event-types';
import { Idempotent } from '../common/idempotency/idempotent.decorator';
import { ApiPaginatedResponse } from '../common/pagination';
import { DocumentDispatchService } from '../notifications/document-dispatch.service';
import {
  AllocateCustomerReceiptDto,
  AllocatePaymentDto,
  BatchPaymentActionDto,
  CreateCustomerReceiptDto,
  CreatePaymentDto,
  EmailDocumentDto,
  ExportAbaResponseDto,
  GeneratePaymentRunDto,
  GeneratePaymentRunResponseDto,
  PaymentResponseDto,
  PaymentRunCandidateResponseDto,
  SuccessResponseDto,
} from './dto';
import { PaymentsAllocationService } from './payments-allocation.service';
import { PaymentsCoreService } from './payments-core.service';
import { PaymentsPostingService } from './payments-posting.service';
import { PaymentsWriteService } from './payments-write.service';

import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { PaymentRunGeneratorService } from './payment-run-generator.service';

@ApiTags('Payments')
@Controller('payments')
@CasbinResource(SystemResource.PAYMENTS)
export class PaymentsController {
  constructor(
    @Inject(forwardRef(() => PaymentsCoreService))
    private readonly paymentsCoreService: PaymentsCoreService,
    @Inject(forwardRef(() => PaymentsWriteService))
    private readonly paymentsWriteService: PaymentsWriteService,
    @Inject(forwardRef(() => PaymentsAllocationService))
    private readonly paymentsAllocationService: PaymentsAllocationService,
    @Inject(forwardRef(() => PaymentsPostingService))
    private readonly paymentsPostingService: PaymentsPostingService,
    @Inject(forwardRef(() => PaymentRunGeneratorService))
    private readonly paymentRunGeneratorService: PaymentRunGeneratorService,
    private readonly documentDispatchService: DocumentDispatchService,
  ) {}

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find All Payments',
    description:
      'Retrieve a list of payments with optional filters for days and allocation status.',
  })
  @ApiPaginatedResponse(PaymentResponseDto)
  @ApiFieldMask()
  @ApiQuery({ name: 'days', required: false })
  @ApiQuery({ name: 'allocation', required: false })
  @ApiQuery({ name: 'partyId', required: false })
  findAll(
    @Query('days') days?: string,
    @Query('allocation') allocation?: string,
    @Query('partyId') partyId?: string,
  ) {
    return this.paymentsCoreService.findAll(days, allocation, partyId);
  }

  @Get('run-candidates')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Get Payment Run Candidates',
    description: 'Fetch eligible invoices for a payment run on a target date.',
  })
  @ApiOkResponse({ type: [PaymentRunCandidateResponseDto] })
  @ApiQuery({ name: 'targetDate', required: true })
  async getPaymentRunCandidates(@Query('targetDate') targetDate: string) {
    return await this.paymentRunGeneratorService.getPaymentRunCandidates(
      targetDate,
    );
  }

  @ApiOperation({
    summary: 'Generate Payment Run',
    description:
      'Generates a new payment run batch for eligible supplier invoices.',
  })
  @Post('generate-run')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOkResponse({ type: GeneratePaymentRunResponseDto })
  async generatePaymentRun(
    @Body() dto: GeneratePaymentRunDto,
    @AuthUser() user?: JwtUser,
  ) {
    const actor =
      user?.username ||
      user?.userId ||
      (typeof user === 'string' ? user : 'system');
    return await this.paymentRunGeneratorService.generatePaymentRun(
      dto.targetDate,
      dto.glAccountBank,
      actor,
      dto.invoiceIds,
    );
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Payment',
    description: 'Retrieve detailed information for a specific payment.',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  @ApiFieldMask()
  findOne(@Param('id') id: string) {
    return this.paymentsCoreService.findOne(id);
  }

  @Post('customer-receipts')
  @ApiBody({ type: CreateCustomerReceiptDto })
  @CasbinAction('handle')
  @Idempotent({
    queryKey: 'payments',
    pkField: 'paymentId',
    idBodyPath: 'paymentId',
  })
  @ApiOperation({
    summary: 'Create Customer Receipt',
    description:
      'Accept and optionally apply a customer receipt (OTC / front-line). Bank account is resolved server-side from default GL settings; Cheque payments are always saved as Draft until cleared by Finance.',
  })
  @ApiCreatedResponse({ type: PaymentResponseDto })
  async createCustomerReceipt(
    @Body() dto: CreateCustomerReceiptDto,
    @AuthUser() user: { username: string },
  ) {
    const shouldSubmit =
      dto.modeOfPayment === 'Cheque' ? false : Boolean(dto.submitImmediately);

    return this.paymentsWriteService.createPaymentEntry(
      {
        paymentId: dto.paymentId,
        paymentType: PAYMENT_TYPE.CUSTOMER_RECEIPT,
        partyId: dto.partyId,
        paymentDate: dto.paymentDate,
        modeOfPayment: dto.modeOfPayment,
        totalAmount: dto.totalAmount,
        referenceNumber: dto.referenceNumber,
        currencyCode: dto.currencyCode,
        submitImmediately: shouldSubmit,
        allocations: dto.allocations,
      },
      user.username,
    );
  }

  @Patch('customer-receipts/:id/allocate')
  @ApiBody({ type: AllocateCustomerReceiptDto })
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Allocate Customer Receipt',
    description:
      'Allocate an existing customer receipt to sales invoices or sales credit notes.',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  async allocateCustomerReceipt(
    @Param('id') id: string,
    @Body() dto: AllocateCustomerReceiptDto,
    @AuthUser() user: { username: string },
  ) {
    const payment = await this.paymentsCoreService.findOne(id);
    if (!payment) {
      throw new NotFoundException(`Payment '${id}' not found`);
    }
    if (payment.paymentType !== PAYMENT_TYPE.CUSTOMER_RECEIPT) {
      throw new ForbiddenException(
        'Only customer receipts can be allocated via this endpoint.',
      );
    }
    return this.paymentsAllocationService.allocatePayment(
      id,
      dto,
      user.username,
    );
  }

  @Post('customer-receipts/:id/email-receipt')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: EmailDocumentDto })
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Email Customer Payment Receipt',
    description:
      'Generates a Customer Payment Receipt PDF and queues an email outbox message to the specified recipient.',
  })
  @ApiOkResponse({
    description: 'Email queued successfully.',
    schema: { type: 'object', properties: { success: { type: 'boolean' } } },
  })
  async emailCustomerReceipt(
    @Param('id') id: string,
    @Body() dto: EmailDocumentDto,
    @AuthUser() user: JwtUser,
  ) {
    const payment = await this.paymentsCoreService.findOne(id);
    if (!payment) {
      throw new NotFoundException(`Payment '${id}' not found`);
    }
    if (payment.paymentType !== PAYMENT_TYPE.CUSTOMER_RECEIPT) {
      throw new ForbiddenException(
        'Only customer receipts can be emailed via this endpoint.',
      );
    }

    return this.documentDispatchService.emailDocument(
      {
        targetId: id,
        hookSlug: 'customer-payment-receipt',
        contextSlug: DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT,
        entityType: EntityType.PAYMENT,
        entityId: id,
        emailAddress: dto.emailAddress,
        subject: dto.subject,
        body: dto.body,
        customPdfText: dto.customPdfText,
        fallbackFileName: `Receipt-${payment.paymentNumber || id}.pdf`,
      },
      user,
    );
  }

  @Post()
  @ApiBody({ type: CreatePaymentDto })
  @CasbinAction('write')
  @Idempotent({
    queryKey: 'payments',
    pkField: 'paymentId',
    idBodyPath: 'paymentId',
  })
  @ApiOperation({
    summary: 'Create Payment',
    description: 'Create a new payment entry.',
  })
  @ApiCreatedResponse({ type: PaymentResponseDto })
  async create(
    @Body() dto: CreatePaymentDto,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsWriteService.createPaymentEntry(dto, user.username);
  }

  @Patch(':id/submit')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Submit Payment',
    description: 'Submit a draft payment for processing.',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  async submit(
    @Param('id') id: string,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsPostingService.submitPaymentEntry(id, user.username);
  }

  @Patch(':id/allocate')
  @ApiBody({ type: AllocatePaymentDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Allocate Payment',
    description: 'Allocate a payment to an invoice or bill.',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  async allocate(
    @Param('id') id: string,
    @Body() dto: AllocatePaymentDto,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsAllocationService.allocatePayment(
      id,
      dto,
      user.username,
    );
  }

  @Patch(':id/cancel')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Cancel Payment',
    description: 'Cancel an open payment.',
  })
  @ApiOkResponse({ type: PaymentResponseDto })
  async cancel(
    @Param('id') id: string,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsWriteService.cancelPayment(id, user.username);
  }

  @Delete(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Remove Draft Payment',
    description: 'Permanently deletes a payment in the DRAFT state.',
  })
  @ApiOkResponse({
    description: 'Payment successfully deleted',
    type: SuccessResponseDto,
  })
  remove(@Param('id') id: string) {
    return this.paymentsWriteService.removePayment(id);
  }

  @Post('export-aba')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: BatchPaymentActionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Export ABA',
    description: 'Export selected payments into an ABA file format.',
  })
  @ApiOkResponse({ type: ExportAbaResponseDto }) // Uses same response DTO
  async exportAba(
    @Body() dto: BatchPaymentActionDto,
    @AuthUser() user: { username: string },
  ) {
    const fileContent = await this.paymentsPostingService.exportAba(
      dto.paymentIds,
      user.username,
    );
    return { fileContent }; // Return as json for the frontend to blobify
  }

  @Post('export-nacha')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: BatchPaymentActionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Export NACHA',
    description: 'Export selected payments into a NACHA ACH file format.',
  })
  @ApiOkResponse({ type: ExportAbaResponseDto }) // Uses same response DTO { fileContent: string }
  async exportNacha(
    @Body() dto: BatchPaymentActionDto,
    @AuthUser() user: { username: string },
  ) {
    const fileContent = await this.paymentsPostingService.exportNacha(
      dto.paymentIds,
      user.username,
    );
    return { fileContent };
  }

  @Post('confirm-exported')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: BatchPaymentActionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Confirm Exported Payments',
    description: 'Mark a batch of exported payments as confirmed.',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async confirmExported(
    @Body() dto: BatchPaymentActionDto,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsPostingService.confirmExported(
      dto.paymentIds,
      user.username,
    );
  }

  @Post('reject-exported')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: BatchPaymentActionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Reject Exported Payments',
    description: 'Mark a batch of exported payments as rejected.',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async rejectExported(
    @Body() dto: BatchPaymentActionDto,
    @AuthUser() user: { username: string },
  ) {
    return this.paymentsPostingService.rejectExported(
      dto.paymentIds,
      user.username,
    );
  }

  @Post(':id/email-document')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Email Payment Document / Remittance Advice',
    description:
      'Generates a Payment Document (e.g. Supplier Remittance Advice) PDF using the active template/hook and queues an email outbox message to the specified recipient.',
  })
  @ApiOkResponse({
    description: 'Email queued successfully.',
    schema: { type: 'object', properties: { success: { type: 'boolean' } } },
  })
  async emailDocument(
    @Param('id') id: string,
    @Body() dto: EmailDocumentDto,
    @AuthUser() user: JwtUser,
  ) {
    const payment = await this.paymentsCoreService.findOne(id);
    if (!payment) {
      throw new NotFoundException(`Payment '${id}' not found`);
    }

    const isCustomerReceipt =
      dto.hookSlug === 'customer-payment-receipt' ||
      dto.contextSlug === DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT ||
      payment.paymentType === 'customer_receipt';

    const hookSlug =
      dto.hookSlug ||
      (isCustomerReceipt
        ? 'customer-payment-receipt'
        : 'supplier-remittance-advice');

    const contextSlug =
      dto.contextSlug ||
      (isCustomerReceipt
        ? DATA_SOURCE_CONTEXT.CUSTOMER_PAYMENT_RECEIPT
        : DATA_SOURCE_CONTEXT.SUPPLIER_REMITTANCE_ADVICE);

    const fallbackFileName = isCustomerReceipt
      ? `Receipt-${payment.paymentNumber || id}.pdf`
      : `Remittance-${payment.paymentNumber || id}.pdf`;

    return this.documentDispatchService.emailDocument(
      {
        targetId: dto.targetId || id,
        hookSlug,
        contextSlug,
        entityType: EntityType.PAYMENT,
        entityId: id,
        emailAddress: dto.emailAddress,
        subject: dto.subject,
        body: dto.body,
        customPdfText: dto.customPdfText,
        fallbackFileName,
      },
      user,
    );
  }
}
