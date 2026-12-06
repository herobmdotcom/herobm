import { SystemResource, toDecimal } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../../auth/auth-user.decorator';
import { AuthUser } from '../../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../../auth/casbin.guard';
import { ApiFieldMask } from '../../common/decorators/api-field-mask.decorator';
import { ApiPaginatedResponse } from '../../common/pagination';
import { ShipmentResponseDto } from '../dto';
import {
  CreateTransferFromDemandsDto,
  CreateTransferOrderDto,
  CreateTransferOrderLineDto,
  PickLineDto,
  ReceiveTransferDto,
  TransferEventResponseDto,
  TransferPaginationQuery,
  TransferPickingSummaryResponseDto,
  TransferResponseDto,
  UpdateTransferOrderDto,
  UpdateTransferOrderLineDto,
} from './dto';
import { TransfersCoreService } from './transfers-core.service';
import { TransfersStateService } from './transfers-state.service';
import { TransfersWriteService } from './transfers-write.service';

@ApiTags('Transfer Orders')
@Controller('transfers')
@CasbinResource(SystemResource.SALES_ORDERS)
export class TransfersController {
  constructor(
    private readonly coreService: TransfersCoreService,
    private readonly writeService: TransfersWriteService,
    private readonly stateService: TransfersStateService,
  ) {}

  @Post('from-demands')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create From Demands',
    description: 'Create a new transfer order from open backorder demands.',
  })
  @ApiCreatedResponse({ type: TransferResponseDto })
  async createTransferFromDemands(
    @Body() body: CreateTransferFromDemandsDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.createTransferFromDemands(
      body.sourceLocationId,
      body.backorderIds,
      user.username,
    );
  }

  @Get(':id/events')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Events',
    description: 'Retrieve the event history for a specific transfer order.',
  })
  @ApiOkResponse({ type: [TransferEventResponseDto] })
  async findEvents(@Param('id') id: string) {
    return this.coreService.findEvents(id);
  }

  @Get(':id/picking')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Picking Summary',
    description: 'Retrieve the picking summary for a transfer order.',
  })
  @ApiOkResponse({ type: [TransferPickingSummaryResponseDto] })
  async getPickingSummary(@Param('id') id: string) {
    return this.stateService.getPickingSummary(id);
  }

  @Post(':id/picking/lines/:lineId')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Pick Transfer Line',
    description: 'Record a picked quantity for a transfer order line item.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async pickLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: PickLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.stateService.pickLine(
      id,
      lineId,
      body.binId,
      toDecimal(body.quantity).toNumber(),
      user.username,
    );
  }

  @Delete(':id/picking/picks/:pickId')
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Cancel Transfer Pick',
    description: 'Cancel and revert a recorded pick for a transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async cancelPick(
    @Param('id') id: string,
    @Param('pickId') pickId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.stateService.cancelPick(id, pickId, user.username);
  }
  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Ship Transfer Order',
    description: 'Mark a transfer order as shipped and dispatch inventory.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async shipTransferOrder(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.stateService.shipTransferOrder(id, user.username);
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Receive Transfer Order',
    description: 'Process the receipt of a transferred inventory.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async receiveTransferOrder(
    @Param('id') id: string,
    @Body() body: ReceiveTransferDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.stateService.receiveTransferOrder(
      id,
      body.lines,
      user.username,
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Cancel Transfer Order',
    description: 'Cancel an open transfer order and revert any picks.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async cancelTransferOrder(
    @Param('id') id: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.stateService.cancelTransferOrder(id, user.username);
  }

  @Post(':id/cancel-shipment')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Cancel Transfer Order Shipment',
    description: 'Cancel the active dispatched shipment of a transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async cancelTransferOrderShipment(
    @Param('id') id: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.stateService.cancelActiveShipment(id, user.username);
  }

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find All Transfers',
    description: 'Retrieve a paginated list of transfer orders.',
  })
  @ApiPaginatedResponse(TransferResponseDto)
  @ApiFieldMask()
  async findAll(@Query() query: TransferPaginationQuery) {
    return this.coreService.findAll(query);
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Transfer',
    description: 'Retrieve detailed information for a specific transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  @ApiFieldMask()
  async findOne(@Param('id') id: string) {
    return this.coreService.findOne(id);
  }

  @Get(':id/shipments')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Shipments',
    description: 'Retrieve all shipments for a specific transfer order.',
  })
  @ApiOkResponse({ type: [ShipmentResponseDto] })
  async findShipments(@Param('id') id: string) {
    return this.coreService.findShipments(id);
  }

  @Post()
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create Transfer Order',
    description: 'Create a new transfer order.',
  })
  @ApiCreatedResponse({ type: TransferResponseDto })
  async create(
    @Body() body: CreateTransferOrderDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.create(body, user.username);
  }

  @Patch(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Transfer Order',
    description: 'Modify the details of a draft transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async update(
    @Param('id') id: string,
    @Body() body: UpdateTransferOrderDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.update(id, body, user.username);
  }

  @Post(':id/lines')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Add Transfer Line',
    description: 'Add a new line item to a transfer order.',
  })
  @ApiCreatedResponse({ type: TransferResponseDto })
  async addLine(
    @Param('id') id: string,
    @Body() body: CreateTransferOrderLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.addLine(id, body, user.username);
  }

  @Patch(':id/lines/:lineId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Transfer Line',
    description: 'Modify an existing line item on a transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async updateLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: UpdateTransferOrderLineDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.updateLine(id, lineId, body, user.username);
  }

  @Delete(':id/lines/:lineId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Remove Transfer Line',
    description: 'Delete a line item from a transfer order.',
  })
  @ApiOkResponse({ type: TransferResponseDto })
  async removeLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.removeLine(id, lineId, user.username);
  }
}
