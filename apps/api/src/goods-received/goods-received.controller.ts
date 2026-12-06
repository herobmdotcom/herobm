import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { ApiPaginatedResponse } from '../common/pagination';
import {
  CreateGoodsReceivedDto,
  GoodsReceivedLineResponseDto,
  GoodsReceivedLinesQueryDto,
  GoodsReceivedListQueryDto,
  GoodsReceivedResponseDto,
  ResolveAllocationDto,
  ResolveAllocationResponseDto,
  SuccessResponseDto,
  UpdateGoodsReceivedDto,
} from './dto';
import { GoodsReceivedCoreService } from './goods-received-core.service';
import { GoodsReceivedWriteService } from './goods-received-write.service';

import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';

@Controller('goods-received')
@CasbinResource(SystemResource.GOODS_RECEIVED)
@ApiTags('Warehouse')
export class GoodsReceivedController {
  constructor(
    private readonly coreService: GoodsReceivedCoreService,
    private readonly writeService: GoodsReceivedWriteService,
  ) {}

  @Post()
  @ApiBody({ type: CreateGoodsReceivedDto })
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Create Goods Receipt',
    description: 'Create a new goods receipt note.',
  })
  @Idempotent({
    queryKey: 'goodsReceived',
    pkField: 'goodsReceivedId',
    idBodyPath: 'goodsReceivedId',
  })
  @ApiCreatedResponse({ type: GoodsReceivedResponseDto })
  async create(
    @Body() createDto: CreateGoodsReceivedDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.create(createDto, user.username);
  }

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Goods Receipts',
    description: 'Retrieve a paginated list of goods receipts.',
  })
  @ApiPaginatedResponse(GoodsReceivedResponseDto)
  @ApiFieldMask()
  async findAll(@Query() query: GoodsReceivedListQueryDto) {
    return this.coreService.findAll(query);
  }

  @Get('lines')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Received Lines',
    description: 'Retrieve a paginated list of received goods lines.',
  })
  @ApiPaginatedResponse(GoodsReceivedLineResponseDto)
  async findAllLines(@Query() query: GoodsReceivedLinesQueryDto) {
    return this.coreService.findAllLines(
      query,
      query.purchaseOrderId,
      query.putawayStatus,
      query.locationId,
    );
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Goods Receipt',
    description: 'Retrieve details for a specific goods receipt note.',
  })
  @ApiOkResponse({ type: GoodsReceivedResponseDto })
  @ApiFieldMask()
  async findOne(@Param('id') id: string) {
    return this.coreService.findOne(id);
  }

  @Patch(':id')
  @ApiBody({ type: UpdateGoodsReceivedDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Goods Receipt',
    description: 'Update header fields for an existing goods receipt note.',
  })
  @ApiOkResponse({ type: GoodsReceivedResponseDto })
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateGoodsReceivedDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.update(id, updateDto, user.username);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Cancel Goods Receipt',
    description: 'Cancel an existing goods receipt note.',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async cancelReception(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.writeService.cancelReception(id, user.username);
  }

  @Post('lines/:lineId/resolve')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: ResolveAllocationDto })
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Resolve Allocation',
    description: 'Resolve allocation for a received goods line.',
  })
  @ApiOkResponse({ type: ResolveAllocationResponseDto })
  async resolveAllocation(
    @Param('lineId') lineId: string,
    @Body() resolveDto: ResolveAllocationDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.resolveAllocation(
      lineId,
      resolveDto.purchaseOrderLineId,
      user.username,
      resolveDto.allocatedQuantity,
    );
  }

  @Post('lines/:lineId/unresolve')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('handle')
  @ApiOperation({
    summary: 'Unresolve Allocation',
    description: 'Unresolve allocation for a received goods line.',
  })
  @ApiOkResponse({ type: GoodsReceivedLineResponseDto })
  async unresolveAllocation(
    @Param('lineId') lineId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.writeService.unresolveAllocation(lineId, user.username);
  }
}
