import { SystemResource } from '@herobm/shared';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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
  Query,
} from '@nestjs/common';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';

import { CasbinAction, CasbinResource, SkipCasbin } from '../auth/casbin.guard';
import { ApiPaginatedResponse } from '../common/pagination';
import {
  CreateWebhookDto,
  ReplayWebhookDeliveryDto,
  ReplayWebhookDeliveryResponseDto,
  RotateWebhookSecretDto,
  RotateWebhookSecretResponseDto,
  SuccessResponseDto,
  TestWebhookDto,
  TestWebhookResponseDto,
  UpdateWebhookDto,
  WebhookDeliveriesQueryDto,
  WebhookDeliveryResponseDto,
  WebhookResponseDto,
} from './dto';

import { WebhooksService } from './webhooks.service';

@ApiTags('Webhooks & Events')
@ApiBearerAuth()
@Controller('webhooks')
@CasbinResource(SystemResource.WEBHOOKS)
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Webhooks',
    description: 'Retrieves all registered outbound webhooks.',
  })
  @ApiOkResponse({ type: [WebhookResponseDto] })
  async list() {
    return this.webhooksService.list();
  }

  @Get('events')
  @SkipCasbin()
  @ApiOperation({
    summary: 'List Available Events',
    description:
      'Retrieves all possible event types that webhooks can subscribe to.',
  })
  @ApiOkResponse({ type: [String] })
  async listEvents() {
    return this.webhooksService.listEvents();
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Webhook',
    description:
      'Retrieves a single outbound webhook with masked secret and rotation metadata.',
  })
  @ApiOkResponse({ type: WebhookResponseDto })
  async findOne(@Param('id') id: string): Promise<WebhookResponseDto> {
    return this.webhooksService.findOne(id);
  }

  @Post()
  @ApiBody({ type: CreateWebhookDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create Webhook',
    description: 'Registers a new webhook endpoint for system events.',
  })
  @ApiCreatedResponse({ type: WebhookResponseDto })
  async create(@Body() body: CreateWebhookDto, @AuthUser() user: JwtUser) {
    const actor = user?.username || 'api';
    return this.webhooksService.create(body, actor);
  }

  @Patch(':id')
  @ApiBody({ type: UpdateWebhookDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Webhook',
    description: 'Modifies an existing webhook configuration.',
  })
  @ApiOkResponse({ type: WebhookResponseDto })
  async update(
    @Param('id') id: string,
    @Body() body: UpdateWebhookDto,
    @AuthUser() user: JwtUser,
  ) {
    const actor = user?.username || 'api';
    return this.webhooksService.update(id, body, actor);
  }

  @Put(':id')
  @ApiBody({ type: UpdateWebhookDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Webhook (Deprecated)',
    description:
      'Legacy PUT alias for updating a webhook. Prefer PATCH /api/webhooks/:id.',
    deprecated: true,
  })
  @ApiOkResponse({ type: WebhookResponseDto })
  async updateLegacy(
    @Param('id') id: string,
    @Body() body: UpdateWebhookDto,
    @AuthUser() user: JwtUser,
  ) {
    const actor = user?.username || 'api';
    return this.webhooksService.update(id, body, actor);
  }

  @Post(':id/test')
  @HttpCode(200)
  @ApiBody({ type: TestWebhookDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Send Test Webhook Ping',
    description:
      'Sends a synchronous signed webhook.test ping to the configured targetUrl and records the delivery outcome.',
  })
  @ApiOkResponse({ type: TestWebhookResponseDto })
  async testWebhook(
    @Param('id') id: string,
    @Body() body: TestWebhookDto,
    @AuthUser() user: JwtUser,
  ): Promise<TestWebhookResponseDto> {
    const actor = user?.username || 'api';
    return this.webhooksService.testWebhook(id, body ?? {}, actor);
  }

  @Post(':id/rotate-secret')
  @HttpCode(200)
  @ApiBody({ type: RotateWebhookSecretDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Rotate Webhook Signing Secret',
    description:
      'Rotates the webhook signing secret with an optional grace window (0–168h, default 24h) during which both secrets are signed.',
  })
  @ApiOkResponse({ type: RotateWebhookSecretResponseDto })
  async rotateSecret(
    @Param('id') id: string,
    @Body() body: RotateWebhookSecretDto,
    @AuthUser() user: JwtUser,
  ): Promise<RotateWebhookSecretResponseDto> {
    const actor = user?.username || 'api';
    return this.webhooksService.rotateSecret(id, body ?? {}, actor);
  }

  @Get(':id/deliveries')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List Webhook Deliveries',
    description:
      'Retrieves cursor-paginated delivery attempts, HTTP statuses, latencies, and errors for a webhook.',
  })
  @ApiPaginatedResponse(WebhookDeliveryResponseDto)
  async listDeliveries(
    @Param('id') id: string,
    @Query() query: WebhookDeliveriesQueryDto,
  ) {
    return this.webhooksService.listDeliveries(id, query);
  }

  @Post(':id/deliveries/:deliveryId/replay')
  @HttpCode(200)
  @ApiBody({ type: ReplayWebhookDeliveryDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Replay Webhook Delivery',
    description:
      'Enqueues a new pending delivery attempt exclusively for this webhook using the original event reference.',
  })
  @ApiOkResponse({ type: ReplayWebhookDeliveryResponseDto })
  async replayDelivery(
    @Param('id') id: string,
    @Param('deliveryId') deliveryId: string,
    @Body() body: ReplayWebhookDeliveryDto,
    @AuthUser() user: JwtUser,
  ): Promise<ReplayWebhookDeliveryResponseDto> {
    const actor = user?.username || 'api';
    return this.webhooksService.replayDelivery(
      id,
      deliveryId,
      body ?? {},
      actor,
    );
  }

  @Delete(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Delete Webhook',
    description: 'Removes a webhook subscription.',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  async remove(@Param('id') id: string, @AuthUser() user: JwtUser) {
    const actor = user?.username || 'api';
    return this.webhooksService.remove(id, actor);
  }
}
