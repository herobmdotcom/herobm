import { SystemResource } from '@herobm/shared';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { ApiPaginatedResponse } from '../common/pagination';
import { ReturnResponseDto, SalesReturnsListQueryDto } from './dto';
import { ReturnsWriteService } from './returns-write.service';

@ApiTags('Sales Returns')
@Controller('sales-returns')
@CasbinResource(SystemResource.SALES_RETURNS)
export class GlobalReturnsController {
  constructor(private readonly returnsWriteService: ReturnsWriteService) {}

  @Get()
  @ApiPaginatedResponse(ReturnResponseDto)
  @ApiFieldMask()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Global Returns',
    description:
      'Retrieve all sales returns across all orders, optionally filtered by state.',
  })
  async findGlobalReturns(@Query() query: SalesReturnsListQueryDto) {
    return this.returnsWriteService.findGlobal(query);
  }

  @Get(':id')
  @ApiOkResponse({ type: ReturnResponseDto })
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find Return by ID',
    description: 'Retrieve a specific sales return by its ID.',
  })
  async findOne(@Param('id') id: string) {
    return this.returnsWriteService.findOne(id);
  }
}
