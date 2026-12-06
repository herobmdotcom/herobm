import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { DiscountMatrixService } from './discount-matrix.service';
import {
  CreateDiscountMatrixDto,
  DeleteDiscountMatrixResponseDto,
  DiscountMatrixResponseDto,
  ResolveDiscountRuleDto,
  UpdateDiscountMatrixDto,
} from './dto';

@ApiTags('Settings')
@ApiBearerAuth()
@Controller('discount-matrix')
@CasbinResource(SystemResource.SETTINGS)
export class DiscountMatrixController {
  constructor(private readonly service: DiscountMatrixService) {}

  /**
   * List discount rules, filtered by query params.
   * GET /api/discount-matrix?customerGroupId=...
   * GET /api/discount-matrix?customerId=...
   * GET /api/discount-matrix?productGroupId=...
   * GET /api/discount-matrix?ownerType=customer|account_group|global
   */
  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Rules',
    description: 'Retrieve discount rules based on query filters.',
  })
  @ApiOkResponse({ type: [DiscountMatrixResponseDto] })
  @ApiFieldMask()
  @ApiQuery({ name: 'customerGroupId', required: false })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'productGroupId', required: false })
  @ApiQuery({ name: 'ownerType', required: false })
  async list(
    @Query('customerGroupId') customerGroupId?: string,
    @Query('customerId') customerId?: string,
    @Query('productGroupId') productGroupId?: string,
    @Query('ownerType') ownerType?: 'customer' | 'account_group' | 'global',
  ) {
    if (customerGroupId) {
      return this.service.findByAccountGroup(customerGroupId);
    }
    if (customerId) {
      return this.service.findByAccount(customerId);
    }
    if (productGroupId) {
      return this.service.findByProductGroup(productGroupId);
    }
    if (ownerType === 'account_group') {
      return this.service.findAllAccountGroupRules();
    }
    if (ownerType === 'customer') {
      return this.service.findAllAccountRules();
    }
    if (ownerType === 'global') {
      return this.service.findAllGlobalRules();
    }
    return this.service.findAll();
  }

  /**
   * Get the fully resolved discount rules for a specific customer
   * (includes customer-level, customer-group-level, and global/product-group rules).
   * GET /api/discount-matrix/resolve?customerId=...&customerGroupId=...
   */
  @Get('resolve')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Resolve Rules',
    description:
      'Retrieve the fully resolved discount rules (defaults and caps) for a specific customer or globally.',
  })
  @ApiOkResponse({ type: [ResolveDiscountRuleDto] })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'customerGroupId', required: false })
  async resolve(
    @Query('customerId') customerId?: string,
    @Query('customerGroupId') customerGroupId?: string,
  ) {
    return this.service.resolveRulesForAccount(
      customerId || null,
      customerGroupId || null,
    );
  }

  @Post()
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create Rule',
    description: 'Add a new default and/or max discount rule to the matrix.',
  })
  @ApiCreatedResponse({ type: DiscountMatrixResponseDto })
  async create(
    @Body() dto: CreateDiscountMatrixDto,
    @AuthUser() user?: JwtUser,
  ) {
    return this.service.create(dto, user?.username || 'system');
  }

  @Patch(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Rule',
    description: 'Modify an existing discount rule.',
  })
  @ApiOkResponse({ type: DiscountMatrixResponseDto })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateDiscountMatrixDto,
    @AuthUser() user?: JwtUser,
  ) {
    return this.service.update(id, dto, user?.username || 'system');
  }

  @Delete(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Delete Rule',
    description: 'Remove a discount rule from the matrix.',
  })
  @ApiOkResponse({ type: DeleteDiscountMatrixResponseDto })
  async delete(@Param('id') id: string, @AuthUser() user?: JwtUser) {
    return this.service.delete(id, user?.username || 'system');
  }
}
