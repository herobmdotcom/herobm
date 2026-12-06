import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiPaginatedResponse } from '../common/pagination';
import { DemandQueryService } from './demand-query.service';
import {
  AdjustStockDto,
  FindByProductIdsBulkDto,
  InventoryBinResponseDto,
  InventoryBinsQueryDto,
  InventoryEntryDetailsResponseDto,
  InventoryLedgerQueryDto,
  InventoryLedgerResponseDto,
  InventoryListQueryDto,
  InventoryLocationResponseDto,
  InventoryMovementQueryDto,
  InventoryResponseDto,
  MovementReportResponseDto,
  MoveStockDto,
  PendingPutawayResponseDto,
  PutawayBulkDto,
  PutawayContextResponseDto,
  QuarantineMoveDto,
  RestockResponseDto,
  SuccessResponseDto,
  TopographyLocationResponseDto,
} from './dto';
import { InventoryMovementService } from './inventory-movement.service';
import { InventoryQueryService } from './inventory-query.service';

import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';

@ApiTags('Warehouse')
@Controller('inventory')
@CasbinResource(SystemResource.INVENTORY)
export class InventoryController {
  constructor(
    private readonly inventoryQueryService: InventoryQueryService,
    private readonly demandQueryService: DemandQueryService,
    private readonly inventoryMovementService: InventoryMovementService,
  ) {}

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Inventory',
    description: 'Retrieve a paginated list of inventory levels.',
  })
  @ApiPaginatedResponse(InventoryResponseDto)
  @ApiFieldMask()
  findAll(@Query() query: InventoryListQueryDto) {
    return this.inventoryQueryService.findAll(query);
  }

  @Get('by-products')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get By Products',
    description: 'Retrieve inventory items for specific product IDs.',
  })
  @ApiOkResponse({ type: [InventoryResponseDto] })
  @ApiQuery({ name: 'productIds', required: false })
  @ApiQuery({ name: 'locationId', required: false })
  async findByProductIds(
    @Query('productIds') productIds?: string,
    @Query('locationId') locationId?: string,
  ) {
    const ids = productIds
      ? productIds
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      : [];
    const res = await this.inventoryQueryService.findByProductIds(
      ids,
      locationId,
    );
    return res.data;
  }

  @Post('by-products-bulk')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Bulk Get By Products',
    description: 'Retrieve inventory items for multiple product IDs in bulk.',
  })
  @ApiOkResponse({ type: [InventoryResponseDto] })
  async findByProductIdsBulk(@Body() dto: FindByProductIdsBulkDto) {
    const res = await this.inventoryQueryService.findByProductIds(
      dto.productIds || [],
      dto.locationId,
    );
    return res.data;
  }

  @Get('bins')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Inventory Bins',
    description: 'Retrieve a paginated list of inventory bins.',
  })
  @ApiPaginatedResponse(InventoryBinResponseDto)
  findBins(@Query() query: InventoryBinsQueryDto) {
    return this.inventoryQueryService.findBins(query);
  }

  @Get('putaway/context')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Putaway Context',
    description: 'Retrieve context for putting away inventory.',
  })
  @ApiQuery({ name: 'productId', required: true, type: String })
  @ApiQuery({ name: 'locationId', required: true, type: String })
  @ApiQuery({ name: 'projectId', required: false, type: String })
  @ApiQuery({ name: 'isProjectReturn', required: false, type: Boolean })
  @ApiOkResponse({ type: PutawayContextResponseDto })
  async getPutawayContext(
    @Query('productId') productId: string,
    @Query('locationId') locationId: string,
    @Query('projectId') projectId?: string,
    @Query('isProjectReturn') isProjectReturn?: string,
  ) {
    if (!productId || !locationId) {
      throw new NotFoundException('productId and locationId are required');
    }
    const isReturn = isProjectReturn === 'true' || isProjectReturn === '1';
    return this.inventoryQueryService.getPutawayContext(
      productId,
      locationId,
      projectId,
      isReturn,
    );
  }

  @Get('locations')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Locations',
    description: 'Retrieve all inventory locations.',
  })
  @ApiQuery({ name: 'productId', required: false, type: String })
  @ApiOkResponse({ type: [InventoryLocationResponseDto] })
  async findAllLocations(@Query('productId') productId?: string) {
    return this.inventoryQueryService.findAllLocations(productId);
  }

  @Get('locations/:id/bins')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Location Bins',
    description: 'Retrieve all bins for a specific location.',
  })
  @ApiQuery({ name: 'binType', required: false, type: String })
  @ApiQuery({ name: 'zoneCode', required: false, type: String })
  @ApiOkResponse({ type: [InventoryBinResponseDto] })
  async findBinsByLocation(
    @Param('id') id: string,
    @Query('binType') binType?: string,
    @Query('zoneCode') zoneCode?: string,
  ) {
    return this.inventoryQueryService.findBinsByLocation(id, binType, zoneCode);
  }

  @Get('topography')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Warehouse Topography',
    description: 'Retrieve full warehouse topography hierarchy.',
  })
  @ApiOkResponse({ type: [TopographyLocationResponseDto] })
  async getTopography() {
    return this.inventoryQueryService.getTopography();
  }

  @Get('ledger')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Ledger Entries',
    description: 'Retrieve a paginated list of inventory ledger entries.',
  })
  @ApiPaginatedResponse(InventoryLedgerResponseDto)
  @ApiFieldMask()
  getLedger(@Query() query: InventoryLedgerQueryDto) {
    return this.inventoryQueryService.getLedger(query);
  }

  @Get('entries/:id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Entry Details',
    description: 'Retrieve details for a specific inventory entry.',
  })
  @ApiOkResponse({ type: InventoryEntryDetailsResponseDto })
  getEntryDetails(@Param('id') id: string) {
    return this.inventoryQueryService.getEntryDetails(id);
  }

  @Get('restock')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Restock Needs',
    description:
      'Retrieve items below minimum threshold with suggested resupply quantities.',
  })
  @ApiOkResponse({ type: RestockResponseDto })
  @ApiQuery({ name: 'locationId', required: false, type: String })
  @ApiQuery({ name: 'productGroupId', required: false, type: String })
  @ApiQuery({ name: 'q', required: false, type: String })
  async getRestock(
    @Query('locationId') locationId?: string,
    @Query('productGroupId') productGroupId?: string,
    @Query('q') q?: string,
  ) {
    return this.demandQueryService.getRestockList({
      locationId,
      productGroupId,
      q,
    });
  }

  @Get('movement')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Stock Movement Report',
    description:
      'Retrieve stock movement report for a given time period and product group.',
  })
  @ApiOkResponse({ type: MovementReportResponseDto })
  async getMovement(@Query() query: InventoryMovementQueryDto) {
    return this.demandQueryService.getStockMovementReport({
      productGroupId: query.productGroupId,
      locationId: query.locationId,
      startDate: query.fromDate ?? query.startDate,
      endDate: query.toDate ?? query.endDate,
      q: query.q,
    });
  }

  @Get('pending-putaway')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Pending Putaways',
    description: 'Retrieve pending putaway lines.',
  })
  @ApiOkResponse({ type: [PendingPutawayResponseDto] })
  @ApiQuery({ name: 'locationId', required: false })
  async getPendingPutaway(@Query('locationId') locationId?: string) {
    return this.inventoryQueryService.getPendingPutaway(locationId);
  }

  @Post('putaway')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Process Putaways',
    description: 'Process inventory putaway.',
  })
  @ApiOkResponse({
    type: SuccessResponseDto,
    description: 'Putaway successful',
  })
  async putaway(@Body() dto: PutawayBulkDto, @AuthUser() user: JwtUser) {
    return this.inventoryMovementService.putaway(dto, user.username);
  }

  @Post('quarantine/move')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Move to/from Quarantine',
    description: 'Move stock between quarantine and regular storage.',
  })
  @ApiOkResponse({
    type: SuccessResponseDto,
    description: 'Quarantine move successful',
  })
  async quarantineMove(
    @Body() dto: QuarantineMoveDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.inventoryMovementService.quarantineStock(dto, user.username);
  }

  @Post('move')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Move Stock manually',
    description: 'Manually move stock between bins in the same location.',
  })
  @ApiOkResponse({
    type: SuccessResponseDto,
    description: 'Move successful',
  })
  async moveStock(@Body() dto: MoveStockDto, @AuthUser() user: JwtUser) {
    return this.inventoryMovementService.moveStock(dto, user.username);
  }

  @Post('adjust')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Adjust Stock manually',
    description: 'Manually adjust stock levels to match a physical count.',
  })
  @ApiOkResponse({
    type: SuccessResponseDto,
    description: 'Adjustment successful',
  })
  async adjustStock(@Body() dto: AdjustStockDto, @AuthUser() user: JwtUser) {
    return this.inventoryMovementService.adjustStock(dto, user.username);
  }
}
