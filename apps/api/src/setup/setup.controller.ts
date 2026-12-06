import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import {
  ActiveJobDto,
  CsvMetadataDto,
  ExecuteCsvDto,
  ExecuteEltDto,
  ExportCsvQueryDto,
  ImportSummaryDto,
  JobProgressDto,
  JobResultDto,
  ResumeStateDto,
  SetupValidationDto,
  SuccessResponseDto,
  TestAbmConnectionDto,
  TestConnectionResultDto,
  TestOdooConnectionDto,
} from './setup.dto';
import { SetupService } from './setup.service';

@ApiTags('Setup')
@Controller('setup')
@CasbinResource(SystemResource.IMPORT)
export class SetupController {
  constructor(private readonly setupService: SetupService) {}

  @Post('test-abm')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: TestAbmConnectionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Test ABM Connection',
    description: 'Tests connectivity to the legacy ABM database.',
  })
  @ApiOkResponse({ type: TestConnectionResultDto })
  async testAbm(@Body() dto: TestAbmConnectionDto) {
    return this.setupService.testAbmConnection(dto);
  }

  @Post('test-odoo')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: TestOdooConnectionDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Test Odoo Connection',
    description: 'Tests connectivity to the legacy Odoo database.',
  })
  @ApiOkResponse({ type: TestConnectionResultDto })
  async testOdoo(@Body() dto: TestOdooConnectionDto) {
    return this.setupService.testOdooConnection(dto);
  }

  @Get('resume-state')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Resume State',
    description: 'Retrieves the resume state for ABM data migrations.',
  })
  @ApiOkResponse({ type: ResumeStateDto })
  async getResumeState() {
    return this.setupService.getResumeState();
  }

  @Get('resume-state-odoo')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Odoo Resume State',
    description: 'Retrieves the resume state for Odoo data migrations.',
  })
  @ApiOkResponse({ type: ResumeStateDto })
  async getResumeStateOdoo() {
    return this.setupService.getResumeStateOdoo();
  }

  @Post('execute-elt')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: ExecuteEltDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Execute ELT Job',
    description: 'Triggers a data extraction and load pipeline job.',
  })
  @ApiOkResponse({ type: JobResultDto })
  async executeElt(@Body() dto: ExecuteEltDto) {
    return this.setupService.executeElt(dto);
  }

  @Get('active-job')
  @CasbinAction('read')
  @SkipThrottle()
  @ApiOperation({
    summary: 'Get Active Job',
    description:
      'Returns the ID and type of the currently running job, if any.',
  })
  @ApiOkResponse({ type: ActiveJobDto })
  async getActiveJob() {
    return this.setupService.getActiveJob();
  }

  @Delete('active-job/:jobId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Stop Active Job',
    description: 'Forcibly terminates a running background job.',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async stopJob(@Param('jobId') jobId: string) {
    return this.setupService.stopJob(jobId);
  }

  @Get('progress/:jobId')
  @CasbinAction('read')
  @SkipThrottle()
  @ApiOperation({
    summary: 'Get Job Progress',
    description: 'Retrieves real-time progress for a background job.',
  })
  @ApiOkResponse({ type: JobProgressDto })
  async getProgress(@Param('jobId') jobId: string) {
    return this.setupService.getJobProgress(jobId);
  }

  @Get('validation')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Validation State',
    description: 'Retrieves validation summary for migrated data.',
  })
  @ApiOkResponse({ type: SetupValidationDto })
  async getValidation() {
    return this.setupService.getValidation();
  }

  @Get('import-summary')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Import Summary',
    description: 'Retrieves statistical summary of all imported data.',
  })
  @ApiOkResponse({ type: ImportSummaryDto })
  async getImportSummary() {
    return this.setupService.getImportSummary();
  }

  @Get('csv-metadata')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get CSV Metadata',
    description: 'Retrieves metadata for configured CSV imports.',
  })
  @ApiOkResponse({ type: [CsvMetadataDto] })
  async getCsvMetadata() {
    return this.setupService.getCsvMetadata();
  }

  @Get('export-csv/:tableName')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Export Table as CSV',
    description:
      'Exports table records as a CSV file compatible with CSV import.',
  })
  @ApiOkResponse({
    description: 'CSV file download',
    schema: { type: 'string', format: 'binary' },
  })
  async exportCsv(
    @Param('tableName') tableName: string,
    @Query() dto: ExportCsvQueryDto,
    @AuthUser() user: JwtUser,
    @Res() res: Response,
  ) {
    return this.setupService.exportCsv(
      tableName,
      dto,
      res,
      user?.username || 'system',
    );
  }

  @Post('execute-csv')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOkResponse({ type: JobResultDto })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }),
  )
  @ApiOperation({
    summary: 'Execute CSV Import',
    description: 'Uploads and processes a CSV file for data import.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        tableName: { type: 'string' },
        strategy: { type: 'string' },
        file: {
          type: 'string',
          format: 'binary',
        },
      },
      required: ['tableName', 'strategy', 'file'],
    },
  })
  async executeCsv(
    @Body() dto: ExecuteCsvDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.setupService.executeCsv(dto.tableName, dto.strategy, file);
  }
}
