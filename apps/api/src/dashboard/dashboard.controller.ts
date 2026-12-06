import { SystemResource } from '@herobm/shared';
import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { DashboardService } from './dashboard.service';
import {
  DashboardSummaryDto,
  TimelineEventDto,
  UniversalSearchResponseDto,
} from './dto';

@ApiTags('System')
@Controller('dashboard')
@CasbinResource(SystemResource.DASHBOARD)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Summary',
    description: 'Retrieves key metrics and statistics for the dashboard.',
  })
  @ApiOkResponse({ type: DashboardSummaryDto })
  getSummary() {
    return this.dashboardService.getSummary();
  }

  @Get('search')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Universal Search',
    description: 'Performs a global search across multiple entity types.',
  })
  @ApiQuery({
    name: 'q',
    required: true,
    description: 'Search term (minimum 2 characters)',
  })
  @ApiQuery({
    name: 'types',
    required: false,
    description: 'Comma-separated entity types to filter search',
  })
  @ApiOkResponse({ type: UniversalSearchResponseDto })
  search(@Query('q') q: string, @Query('types') typesQuery?: string) {
    const types =
      typeof typesQuery === 'string' && typesQuery.length > 0
        ? typesQuery.split(',')
        : undefined;
    return this.dashboardService.universalSearch(q, types);
  }

  @Get('timeline')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Timeline',
    description: 'Retrieves a chronological list of recent system events.',
  })
  @ApiQuery({
    name: 'types',
    required: false,
    description: 'Comma-separated event types to include',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum number of events to return (1-200)',
  })
  @ApiOkResponse({ type: [TimelineEventDto] })
  getTimeline(
    @Query('types') typesQuery?: string,
    @Query('limit') limitStr?: string,
  ) {
    const types =
      typeof typesQuery === 'string' && typesQuery.length > 0
        ? typesQuery.split(',')
        : [];
    let limit = 50;
    if (limitStr !== undefined && limitStr !== '') {
      const parsed = Number(limitStr);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
        throw new BadRequestException(
          'limit must be an integer between 1 and 200',
        );
      }
      limit = parsed;
    }
    return this.dashboardService.getTimeline(types, limit);
  }
}
