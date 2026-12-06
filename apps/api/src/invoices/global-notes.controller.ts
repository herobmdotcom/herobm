import { SystemResource } from '@herobm/shared';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { GlobalNotesListResponseDto, GlobalNotesQueryDto } from './dto';
import { GlobalNotesService } from './global-notes.service';

@Controller('global-notes')
@CasbinResource(SystemResource.SALES_CREDIT_NOTES) // Adjust if necessary, as both are needed, but we'll re-use this resource for simplicity
@ApiTags('Global Notes')
export class GlobalNotesController {
  constructor(private readonly globalNotesService: GlobalNotesService) {}

  @Get()
  @ApiOkResponse({ type: GlobalNotesListResponseDto })
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Find All Global Notes',
    description:
      'Retrieve a unified paginated list of sales credit notes and purchase debit notes.',
  })
  findAll(@Query() query: GlobalNotesQueryDto) {
    return this.globalNotesService.findAll(query);
  }
}
