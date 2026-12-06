import {
  DATA_SOURCE_CONTEXT,
  SALES_ORDER_STATE,
  SystemResource,
} from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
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
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { Idempotent } from '../common/idempotency/idempotent.decorator';
import { UseEtag } from '../common/interceptors/etag.interceptor';
import { ApiPaginatedResponse } from '../common/pagination';
import { DocumentDispatchService } from '../notifications/document-dispatch.service';
import { DirectFulfillmentService } from './direct-fulfillment.service';
import {
  ChangeOrderStateDto,
  CreateOrderDto,
  CreateOrderLineDto,
  DirectFulfillmentResponseDto,
  EmailDocumentDto,
  FulfillDirectOrderDto,
  OrderListQueryDto,
  OrderResponseDto,
  OverrideCreditHoldDto,
  PaginatedPricingHistoryResponseDto,
  ReorderOrderLinesDto,
  SalesOrderLineListItemDto,
  SalesOrderLinesQueryDto,
  SalesSettingsResponseDto,
  GetPricingHistoryQueryDto,
  UpdateOrderDto,
  UpdateOrderLineDto,
  UpdateSalesSettingsDto,
} from './dto';
import { OrderCreationService } from './order-creation.service';
import { OrderLinesService } from './order-lines.service';
import { OrderStateService } from './order-state.service';
import { OrdersCoreService } from './orders-core.service';
import { OrdersQueryService } from './orders-query.service';
import { OrdersService } from './orders.service';

/**
 * Core order CRUD and state transition endpoints.
 *
 * Sub-domain endpoints are split into focused controllers:
 * - OrderReturnsController  → /sales-orders/:id/returns/*
 * - OrderPickingController  → /sales-orders/:id/picking/*
 * - OrderShipmentsController → /sales-orders/:id/shipments/*
 * - SalesInvoiceController  → /sales-orders/:id/invoice (in InvoicesModule)
 */
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';

@ApiTags('Sales Orders')
@Controller('sales-orders')
@CasbinResource(SystemResource.SALES_ORDERS)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderCreationService: OrderCreationService,
    private readonly orderLinesService: OrderLinesService,
    private readonly orderStateService: OrderStateService,
    private readonly ordersCoreService: OrdersCoreService,
    private readonly documentDispatchService: DocumentDispatchService,
    private readonly ordersQueryService: OrdersQueryService,
    private readonly directFulfillmentService: DirectFulfillmentService,
  ) {}

  @Get('settings')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Sales Settings',
    description: 'Retrieve sales domain settings and metadata schemas.',
  })
  @ApiOkResponse({ type: SalesSettingsResponseDto })
  async getSettings() {
    return this.ordersService.getSettings();
  }

  @Patch('settings')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Sales Settings',
    description: 'Update sales domain settings and metadata schemas.',
  })
  @ApiBody({ type: UpdateSalesSettingsDto })
  @ApiOkResponse({ type: SalesSettingsResponseDto })
  async updateSettings(@Body() body: UpdateSalesSettingsDto) {
    return this.ordersService.updateSettings(body);
  }

  // -------------------------------------------------------------------------
  // Read endpoints — unified list (ABM + app via UNION)
  // -------------------------------------------------------------------------

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find All Orders',
    description: 'Retrieve a paginated list of sales orders globally.',
  })
  @ApiFieldMask()
  @ApiPaginatedResponse(OrderResponseDto)
  findAll(@Query() query: OrderListQueryDto) {
    return this.ordersService.findAll(query);
  }

  @Get('pricing-history')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Product Pricing History',
    description:
      'Retrieve paginated historical sales orders for a specific product, ranking customer orders first.',
  })
  @ApiOkResponse({ type: PaginatedPricingHistoryResponseDto })
  async getProductPricingHistory(@Query() query: GetPricingHistoryQueryDto) {
    return this.ordersQueryService.getProductPricingHistory(query);
  }

  @Get('lines')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Sales Order Lines',
    description:
      'Retrieve a paginated list of sales order line items across orders, optionally filtered by customer or product.',
  })
  @ApiPaginatedResponse(SalesOrderLineListItemDto)
  async findOrderLines(@Query() query: SalesOrderLinesQueryDto) {
    return this.ordersService.findOrderLines(query);
  }

  // -------------------------------------------------------------------------
  // Write endpoints (herobm_core app data)
  // -------------------------------------------------------------------------

  @Post()
  @ApiBody({ type: CreateOrderDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create Order',
    description: 'Create a new sales order with or without line items.',
  })
  @ApiCreatedResponse({ type: OrderResponseDto })
  @Idempotent({
    queryKey: 'salesOrders',
    pkField: 'salesOrderId',
    idBodyPath: 'salesOrderId',
  })
  create(@Body() body: CreateOrderDto, @AuthUser() user: JwtUser) {
    return this.orderCreationService.create(body, user.username, user);
  }

  @Post(':id/tax')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Calculate Taxes',
    description: 'Manually trigger an external tax calculation for the order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  async triggerTaxCalculation(
    @Param('id') id: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderStateService.triggerTaxCalculation(id, user.username);
  }

  @Post(':id/email-document')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: EmailDocumentDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Email Document',
    description:
      'Generates a Document PDF and queues it to be emailed to the customer.',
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
    const order = await this.ordersQueryService.findOne(id);
    if (!order) {
      throw new HttpException('Order not found', HttpStatus.NOT_FOUND);
    }

    const hookSlug = dto.hookSlug || 'sales-order-quote';

    if (hookSlug === 'sales-order-quote') {
      if (
        order.stateCode !== SALES_ORDER_STATE.DRAFT &&
        order.stateCode !== SALES_ORDER_STATE.QUOTED
      ) {
        throw new HttpException(
          'Can only email quotes for orders in draft or quoted state',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    return this.documentDispatchService.emailDocument(
      {
        targetId: dto.targetId || id,
        hookSlug,
        contextSlug: dto.contextSlug || DATA_SOURCE_CONTEXT.SALES_ORDER,
        entityType: 'sales_order',
        entityId: id,
        emailAddress: dto.emailAddress,
        subject: dto.subject,
        body: dto.body,
        customPdfText: dto.customPdfText,
        fallbackFileName: `Document-${order.orderNumber}.pdf`,
      },
      user,
    );
  }

  @Patch(':id/state')
  @ApiBody({ type: ChangeOrderStateDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Change Order State',
    description: 'Update the processing state of a sales order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  async changeState(
    @Param('id') id: string,
    @Body() dto: ChangeOrderStateDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderStateService.changeSalesOrderState(
      id,
      dto.stateCode,
      user.username,
      dto.generateBackorders,
      dto.discrepanciesAcknowledged,
    );
  }

  @Post(':id/fulfill-direct')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: FulfillDirectOrderDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Fulfill Direct Order',
    description:
      'Directly issue inventory from pickable bins at the fulfillment location, post COGS, and mark lines fulfilled directly without separate warehouse staging or parcel shipping.',
  })
  @ApiOkResponse({ type: DirectFulfillmentResponseDto })
  async fulfillDirectOrder(
    @Param('id') id: string,
    @Body() body: FulfillDirectOrderDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.directFulfillmentService.fulfillDirectOrder(
      id,
      body,
      user.username,
    );
  }

  @Post(':id/override-credit-hold')
  @ApiBody({ type: OverrideCreditHoldDto })
  @CasbinResource(SystemResource.CREDIT_CONTROL)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Override Credit Hold',
    description: 'Temporarily overrides a credit hold for this specific order.',
  })
  @HttpCode(200)
  @ApiOkResponse({ type: OrderResponseDto })
  async overrideCreditHold(
    @Param('id') id: string,
    @Body() dto: OverrideCreditHoldDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderStateService.overrideCreditHold(
      id,
      dto.reason,
      user.username,
    );
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('archive')
  @ApiOperation({
    summary: 'Archive Order',
    description: 'Mark a sales order as archived.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  archive(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.orderCreationService.archive(id, user.username);
  }

  @Post(':id/unarchive')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('archive')
  @ApiOperation({
    summary: 'Unarchive Order',
    description: 'Restore an archived sales order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  unarchive(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.orderCreationService.unarchive(id, user.username);
  }

  @Post(':id/lines')
  @ApiBody({ type: CreateOrderLineDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Add Order Line',
    description: 'Add a new line item to a draft sales order.',
  })
  @ApiCreatedResponse({ type: OrderResponseDto })
  addLine(
    @Param('id') id: string,
    @Body() body: CreateOrderLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderLinesService.addLine(id, body, user.username, user);
  }

  @Patch(':id/lines/reorder')
  @ApiBody({ type: ReorderOrderLinesDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Reorder Order Lines',
    description: 'Reorder line items on a draft sales order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  reorderLines(
    @Param('id') id: string,
    @Body() body: ReorderOrderLinesDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderLinesService.reorderLines(id, body.lineIds, user.username);
  }

  @Patch(':id/lines/:lineId')
  @ApiBody({ type: UpdateOrderLineDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Order Line',
    description: 'Modify an existing line item on a sales order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  updateLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: UpdateOrderLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderLinesService.updateLine(
      id,
      lineId,
      body,
      user.username,
      user,
    );
  }

  @Delete(':id/lines/:lineId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Remove Order Line',
    description: 'Delete a line item from a sales order.',
  })
  @ApiOkResponse({ type: OrderResponseDto })
  removeLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderLinesService.removeLine(id, lineId, user.username);
  }

  @Post(':id/post-confirmation-lines')
  @ApiBody({ type: CreateOrderLineDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Add Post-Confirmation Line',
    description: 'Add a new line item to a confirmed sales order.',
  })
  @ApiCreatedResponse({ type: OrderResponseDto })
  addPostConfirmationLine(
    @Param('id') id: string,
    @Body() body: CreateOrderLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderLinesService.addPostConfirmationLine(
      id,
      body,
      user.username,
      user,
    );
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Order',
    description: 'Retrieve detailed information for a specific sales order.',
  })
  @UseEtag('sales_order')
  @ApiFieldMask()
  @ApiOkResponse({ type: OrderResponseDto })
  findOne(@Param('id') id: string) {
    return this.ordersQueryService.findOne(id);
  }

  @Patch(':id')
  @ApiBody({ type: UpdateOrderDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Order',
    description: 'Modify the details or metadata of an existing sales order.',
  })
  @UseEtag('sales_order')
  @ApiOkResponse({ type: OrderResponseDto })
  update(
    @Param('id') id: string,
    @Body() body: UpdateOrderDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.orderCreationService.update(id, body, user.username);
  }
}
