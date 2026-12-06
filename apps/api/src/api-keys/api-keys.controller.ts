import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import {
  ApiKeyCreatedResponseDto,
  ApiKeyFullResponseDto,
  ApiKeyResponseDto,
  CreateApiKeyDto,
  UpdateApiKeyDto,
} from './dto';

import { ApiKeysService } from './api-keys.service';

@ApiTags('API Keys')
@ApiBearerAuth()
@Controller('api-keys')
@CasbinResource(SystemResource.API_KEYS)
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Get()
  @CasbinAction('read')
  @ApiOkResponse({ type: [ApiKeyResponseDto] })
  @ApiOperation({
    summary: 'List API Keys',
    description: 'Retrieves all service API keys (without raw secrets).',
  })
  async list() {
    return this.apiKeysService.list();
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOkResponse({ type: ApiKeyFullResponseDto })
  @ApiOperation({
    summary: 'Get API Key',
    description: 'Retrieves metadata for a single API key by ID.',
  })
  async findOne(@Param('id') id: string) {
    return this.apiKeysService.getById(id);
  }

  @Post()
  @ApiBody({ type: CreateApiKeyDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create API Key',
    description: 'Generates a new API key. Secret is only returned once.',
  })
  @ApiCreatedResponse({ type: ApiKeyCreatedResponseDto })
  async create(@Body() body: CreateApiKeyDto, @AuthUser() user: JwtUser) {
    // Provide a fallback for API tokens creating other API tokens (though uncommon)
    const actor = user?.username || 'api';
    return this.apiKeysService.create(body, actor);
  }

  @Patch(':id')
  @ApiBody({ type: UpdateApiKeyDto })
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update API Key',
    description:
      'Updates an existing API key name, active status, scopes, or expiration.',
  })
  @ApiOkResponse({ type: ApiKeyFullResponseDto })
  async update(
    @Param('id') id: string,
    @Body() body: UpdateApiKeyDto,
    @AuthUser() user: JwtUser,
  ) {
    const actor = user?.username || 'api';
    return this.apiKeysService.update(id, body, actor);
  }

  @Delete(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Revoke API Key',
    description: 'Permanently deletes and revokes an API key.',
  })
  @ApiOkResponse({ type: ApiKeyFullResponseDto })
  async revoke(@Param('id') id: string, @AuthUser() user: JwtUser) {
    const actor = user?.username || 'api';
    return this.apiKeysService.revoke(id, actor);
  }
}
