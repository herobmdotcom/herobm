import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { SkipCasbin } from '../auth/casbin.guard';
import { GlobalReturnListResponseDto, UnifiedReturnsQueryDto } from './dto';
import { GlobalReturnsService } from './global-returns.service';

@ApiTags('Unified Returns')
@SkipCasbin()
@Controller('global-returns')
export class UnifiedReturnsController {
  constructor(private readonly globalReturnsService: GlobalReturnsService) {}

  @Get()
  @SkipCasbin()
  @ApiOkResponse({ type: GlobalReturnListResponseDto })
  @ApiOperation({
    summary: 'Find Global Returns (Sales and Purchase)',
    description:
      'Retrieves a paginated list of global returns across sales and/or purchase domains authorized for the caller.',
  })
  async findGlobalReturns(
    @Query() query: UnifiedReturnsQueryDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.globalReturnsService.findGlobalReturns(query, user);
  }
}
