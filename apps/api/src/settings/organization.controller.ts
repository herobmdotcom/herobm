import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Patch,
  Post,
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
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource, SkipCasbin } from '../auth/casbin.guard';
import { Public } from '../auth/public.decorator';
import { RATE_LIMITS } from '../common/config/throttler.config';
import { StorageService } from '../common/storage/storage.service';
import {
  OrganizationSettingsResponseDto,
  UpdateOrganizationSettingsDto,
} from './dto';
import { OrganizationService } from './organization.service';

@Controller('settings/organization')
@CasbinResource(SystemResource.SETTINGS)
@ApiTags('Settings')
export class OrganizationController {
  constructor(
    private readonly orgService: OrganizationService,
    private readonly storageService: StorageService,
  ) {}

  @Get()
  @ApiOkResponse({ type: OrganizationSettingsResponseDto })
  @CasbinAction('read')
  @ApiOperation({ summary: 'get', description: 'get operation' })
  get(): Promise<OrganizationSettingsResponseDto> {
    return this.orgService.get() as Promise<OrganizationSettingsResponseDto>;
  }

  @Patch()
  @ApiBody({ type: UpdateOrganizationSettingsDto })
  @ApiOkResponse({ type: OrganizationSettingsResponseDto })
  @CasbinAction('write')
  @ApiOperation({ summary: 'update', description: 'update operation' })
  update(
    @Body() dto: UpdateOrganizationSettingsDto,
    @AuthUser() user: JwtUser,
  ): Promise<OrganizationSettingsResponseDto> {
    return this.orgService.update(
      dto,
      user?.username || 'system',
    ) as Promise<OrganizationSettingsResponseDto>;
  }

  @Post('logo')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: OrganizationSettingsResponseDto })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @CasbinAction('write')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @ApiOperation({
    summary: 'Upload Organization Logo',
    description: 'Upload and set the company logo image (max 5MB).',
  })
  async uploadLogo(
    @UploadedFile() file: Express.Multer.File,
    @AuthUser() user: JwtUser,
  ) {
    return this.orgService.uploadLogo(file, user?.username || 'system');
  }

  @Delete('logo')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Remove Organization Logo',
    description: 'Remove the company logo image.',
  })
  @ApiOkResponse({ type: OrganizationSettingsResponseDto })
  async removeLogo(@AuthUser() user: JwtUser) {
    return this.orgService.removeLogo(user?.username || 'system');
  }

  @Get('logo')
  @ApiOkResponse({
    description: 'Logo binary content',
    schema: {
      type: 'string',
      format: 'binary',
    },
  })
  @SkipCasbin()
  @Public()
  @Throttle({ default: RATE_LIMITS.DEFAULT })
  @ApiOperation({
    summary: 'Stream Organization Logo',
    description: 'Publicly stream the company logo image.',
  })
  async streamLogo(@Res() res: Response) {
    const org = await this.orgService.get();
    if (!org.logoUrl) {
      throw new NotFoundException('Logo not configured');
    }

    const cleanPath = org.logoUrl
      .replace(/^(\/api)?\/storage\/images\//, '')
      .replace(/^(\/api)?\/products\/images\//, '');

    const { fullPath, exists } = this.storageService.resolveFilePath(cleanPath);
    if (!exists || !fullPath) {
      throw new NotFoundException('Logo file not found');
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
    };

    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (ext === '.svg') {
      res.setHeader('Content-Disposition', 'attachment');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    fs.createReadStream(fullPath).pipe(res);
  }
}
