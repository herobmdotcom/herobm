import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import {
  BusinessReportResponseDto,
  CreateBusinessReportDto,
  RunBusinessReportDto,
  SuccessResponseDto,
  UpdateBusinessReportDto,
} from './business-reports.dto';
import { BusinessReportsService } from './business-reports.service';

@ApiTags('Reporting')
@Controller('business-reports')
@CasbinResource(SystemResource.BUSINESS_REPORT)
export class BusinessReportsController {
  constructor(private readonly service: BusinessReportsService) {}

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List available business reports',
    description: 'Returns a list of available business reports',
  })
  @ApiOkResponse({ type: [BusinessReportResponseDto] })
  async getReports(@AuthUser() user: JwtUser) {
    return this.service.getReports(user);
  }

  @Get('hooks')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List available data source hooks',
    description:
      'Returns a list of all registered business report data source hooks',
  })
  @ApiOkResponse({ type: [String] })
  async getHooks() {
    return this.service.getAvailableHooks();
  }

  @Post(':slug/data')
  @HttpCode(200)
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Fetch data for a business report',
    description: 'Returns data for a specific business report',
  })
  @ApiBody({ type: RunBusinessReportDto })
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'object' } } })
  async runReport(
    @Param('slug') slug: string,
    @Body() dto: RunBusinessReportDto,
    @AuthUser() user: JwtUser,
  ) {
    const filters = dto.filters ?? (dto as unknown as Record<string, unknown>);
    const data = await this.service.runReport(slug, filters, user);
    return data;
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get a business report by ID',
    description: 'Returns the configuration for a specific business report',
  })
  @ApiOkResponse({ type: BusinessReportResponseDto })
  async getReportById(@Param('id') id: string) {
    return this.service.getReportById(id);
  }

  @Post()
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create a business report',
    description: 'Creates a new business report configuration',
  })
  @ApiBody({ type: CreateBusinessReportDto })
  @ApiCreatedResponse({ type: BusinessReportResponseDto })
  async createReport(@Body() data: CreateBusinessReportDto) {
    return this.service.createReport({
      isSystem: false,
      uiConfig: data.uiConfig ?? {},
      ...data,
    });
  }

  @Patch(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update a business report',
    description: 'Updates an existing business report configuration',
  })
  @ApiBody({ type: UpdateBusinessReportDto })
  @ApiOkResponse({ type: BusinessReportResponseDto })
  async updateReport(
    @Param('id') id: string,
    @Body() data: UpdateBusinessReportDto,
  ) {
    return this.service.updateReport(id, data);
  }

  @Put(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update a business report (Deprecated)',
    description:
      'Legacy PUT alias for updating a business report. Prefer PATCH /api/business-reports/:id.',
    deprecated: true,
  })
  @ApiBody({ type: UpdateBusinessReportDto })
  @ApiOkResponse({ type: BusinessReportResponseDto })
  async updateReportLegacy(
    @Param('id') id: string,
    @Body() data: UpdateBusinessReportDto,
  ) {
    return this.service.updateReport(id, data);
  }

  @Delete(':id')
  @CasbinAction('archive')
  @ApiOperation({
    summary: 'Delete a business report',
    description: 'Deletes an existing business report configuration',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async deleteReport(@Param('id') id: string) {
    return this.service.deleteReport(id);
  }
}
