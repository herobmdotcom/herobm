import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import {
  EnrichmentConfigResponseDto,
  EnrichmentPayloadDto,
  EnrichmentProviderDto,
  EnrichmentResultDto,
  UpdateEnrichmentConfigDto,
} from './enrichment.dto';
import { EnrichmentService } from './enrichment.service';

@ApiTags('Settings')
@Controller('enrichment')
@CasbinResource(SystemResource.SETTINGS)
export class EnrichmentController {
  constructor(private readonly enrichmentService: EnrichmentService) {}

  @CasbinAction('read')
  @Get('lookup')
  @ApiOperation({ summary: 'Lookup data', description: 'Lookup data by field' })
  @ApiOkResponse({
    description: 'Successful lookup',
    type: EnrichmentResultDto,
  })
  async lookup(
    @Query('field') field: string,
    @Query('country') country: string,
    @Query('query') query: string,
  ) {
    const result = await this.enrichmentService.lookupByField(
      field,
      country,
      query,
    );
    return result;
  }

  @CasbinAction('read')
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Lookup data (POST)',
    description: 'Lookup data by field using POST',
  })
  @ApiOkResponse({
    description: 'Successful lookup',
    type: EnrichmentResultDto,
  })
  async lookupPost(
    @Query('field') field: string,
    @Query('country') country: string,
    @Body() dto: EnrichmentPayloadDto,
  ) {
    const result = await this.enrichmentService.lookupByField(
      field,
      country,
      dto.payload || {},
    );
    return result;
  }

  @CasbinAction('read')
  @Get('test')
  @ApiOperation({
    summary: 'Test provider',
    description: 'Test provider lookup',
  })
  @ApiOkResponse({
    description: 'Test provider lookup',
    type: EnrichmentResultDto,
  })
  async testLookup(
    @Query('provider') provider: string,
    @Query('query') query: string,
  ) {
    const result = await this.enrichmentService.lookup(provider, query);
    return result;
  }

  @CasbinAction('read')
  @Post('test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Test provider (POST)',
    description: 'Test provider lookup using POST',
  })
  @ApiOkResponse({
    description: 'Test provider lookup',
    type: EnrichmentResultDto,
  })
  async testLookupPost(
    @Query('provider') provider: string,
    @Body() dto: EnrichmentPayloadDto,
  ) {
    const result = await this.enrichmentService.lookup(
      provider,
      dto.payload || {},
    );
    return result;
  }

  @CasbinAction('read')
  @Get('providers')
  @ApiOperation({
    summary: 'Get providers',
    description: 'List of available enrichment providers',
  })
  @ApiOkResponse({
    description: 'List of providers',
    type: [EnrichmentProviderDto],
  })
  getProviders() {
    return this.enrichmentService.getProviders();
  }

  @CasbinResource(SystemResource.SETTINGS)
  @CasbinAction('read')
  @Get('config')
  @ApiOperation({
    summary: 'Get config',
    description:
      'Get redacted config for provider (secret values are never returned in plaintext)',
  })
  @ApiOkResponse({
    description: 'Get redacted config for provider',
    schema: { type: 'object', additionalProperties: true },
  })
  async getConfig(@Query('provider') provider: string) {
    return this.enrichmentService.getSafeConfig(provider);
  }

  @CasbinResource(SystemResource.SETTINGS)
  @CasbinAction('write')
  @Patch('config')
  @ApiOperation({
    summary: 'Update config',
    description: 'Update config for provider',
  })
  @ApiBody({ type: UpdateEnrichmentConfigDto })
  @ApiOkResponse({
    description: 'Update config for provider',
    type: EnrichmentConfigResponseDto,
  })
  async updateConfig(
    @Query('provider') provider: string,
    @Body() dto: UpdateEnrichmentConfigDto,
  ) {
    const configToSave: Record<string, unknown> = {
      ...(dto.config || {}),
      ...(dto.testPayload !== undefined
        ? { testPayload: dto.testPayload }
        : {}),
    };
    return this.enrichmentService.updateConfig(provider, configToSave);
  }

  @CasbinResource(SystemResource.SETTINGS)
  @CasbinAction('write')
  @Put('config')
  @ApiOperation({
    summary: 'Update config (Deprecated)',
    description:
      'Legacy PUT alias for updating enrichment config. Prefer PATCH /api/enrichment/config.',
    deprecated: true,
  })
  @ApiBody({ type: UpdateEnrichmentConfigDto })
  @ApiOkResponse({
    description: 'Update config for provider',
    type: EnrichmentConfigResponseDto,
  })
  async updateConfigLegacy(
    @Query('provider') provider: string,
    @Body() dto: UpdateEnrichmentConfigDto,
  ) {
    const configToSave: Record<string, unknown> = {
      ...(dto.config || {}),
      ...(dto.testPayload !== undefined
        ? { testPayload: dto.testPayload }
        : {}),
    };
    return this.enrichmentService.updateConfig(provider, configToSave);
  }
}
