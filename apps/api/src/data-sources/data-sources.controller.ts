import { SystemResource } from '@herobm/shared';
import {
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Enforcer } from 'casbin';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { CASBIN_ENFORCER } from '../auth/casbin.provider';
import {
  DataSourceItemDto,
  SampleRecordDto,
  SampleReportDto,
} from './data-sources.dto';
import { DataSourcesRegistry } from './data-sources.registry';

@ApiTags('Reporting')
@CasbinResource(SystemResource.BUSINESS_REPORT)
@Controller('data-sources')
export class DataSourcesController {
  constructor(
    private readonly registry: DataSourcesRegistry,
    @Inject(CASBIN_ENFORCER) private readonly enforcer: Enforcer,
  ) {}

  private async assertProviderPermissions(
    provider: {
      requiredPermissions?: Array<{ resource: string; action: string }>;
    },
    user: JwtUser,
  ): Promise<void> {
    if (!provider.requiredPermissions?.length) return;
    for (const perm of provider.requiredPermissions) {
      const allowed = await this.enforcer.enforce(
        user.role,
        perm.resource,
        perm.action,
      );
      if (!allowed) {
        throw new ForbiddenException(
          `Insufficient permissions to access data source (${perm.resource}:${perm.action})`,
        );
      }
    }
  }

  @Get()
  @CasbinAction('read')
  @ApiOkResponse({
    description: 'List of data sources',
    type: [DataSourceItemDto],
  })
  @ApiOperation({
    summary: 'List all registered data sources',
    description:
      'Retrieves a list of all available data sources registered in the system.',
  })
  list() {
    return this.registry.getRegisteredProviders();
  }

  @Get(':slug/sample-report')
  @CasbinAction('read')
  @ApiOkResponse({
    description: 'Sample report data',
    type: SampleReportDto,
  })
  @ApiOperation({
    summary: 'Get sample data for Business Reports (fetchData format)',
    description: 'Retrieves sample data suitable for Business Reports preview.',
  })
  async getSampleReport(
    @Param('slug') slug: string,
    @AuthUser() user: JwtUser,
  ) {
    const provider = this.registry.getProvider(slug);
    if (!provider) {
      throw new NotFoundException(`Data source ${slug} not found`);
    }

    await this.assertProviderPermissions(provider, user);

    // First try the fallback mock data generator if it exists
    if (provider.generateMockData) {
      return { isMockData: true, data: provider.generateMockData() };
    }

    // Attempt real data fetch
    if (provider.fetchData) {
      const data = await provider.fetchData({});
      if (data && data.length > 0) {
        return { isMockData: false, data };
      }
    }

    return {
      isMockData: true,
      data: [
        { _mock: 'No data available in DB and no mock generator provided' },
      ],
    };
  }

  @Get(':slug/sample-record')
  @CasbinAction('read')
  @ApiOkResponse({
    description: 'Sample record data',
    type: SampleRecordDto,
  })
  @ApiOperation({
    summary: 'Get sample data for PDF Templates (resolveData format)',
    description:
      'Retrieves a sample record suitable for PDF template preview and context generation.',
  })
  async getSampleRecord(
    @Param('slug') slug: string,
    @AuthUser() user: JwtUser,
  ) {
    const provider = this.registry.getProvider(slug);
    if (!provider) {
      throw new NotFoundException(`Data source ${slug} not found`);
    }

    await this.assertProviderPermissions(provider, user);

    // Try mock first
    if (provider.generateMockData) {
      return { isMockData: true, data: provider.generateMockData() };
    }

    if (provider.getRandomId && provider.resolveData) {
      const id = await provider.getRandomId();
      if (id) {
        // We simulate a user or pass undefined, depending on implementation
        const data = await provider.resolveData(id, {});
        return { isMockData: false, data };
      }
    }

    return {
      isMockData: true,
      data: { _mock: 'No data available in DB and no mock generator provided' },
    };
  }
}
