import { SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { JwtUser } from '../auth/auth-user.decorator';
import { AuthUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { ApiPaginatedResponse } from '../common/pagination';
import {
  CreateOrganizationContactDto,
  CreateOrganizationDto,
  CreateOrganizationLinkDto,
  CreateOrganizationNoteDto,
  CrmSettingsResponseDto,
  OrganizationLinkResponseDto,
  OrganizationNoteResponseDto,
  OrganizationQueryDto,
  OrganizationResponseDto,
  SuccessResponseDto,
  UpdateCrmSettingsDto,
  UpdateOrganizationContactDto,
  UpdateOrganizationDto,
} from './dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('Organizations')
@Controller('organizations')
@CasbinResource(SystemResource.CRM)
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get('settings')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get CRM Settings',
    description: 'Retrieve the CRM domain settings and metadata schemas.',
  })
  @ApiOkResponse({ type: CrmSettingsResponseDto })
  async getSettings() {
    return this.organizationsService.getSettings();
  }

  @Patch('settings')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update CRM Settings',
    description: 'Update the CRM domain settings and metadata schemas.',
  })
  @ApiBody({ type: UpdateCrmSettingsDto })
  @ApiOkResponse({ type: CrmSettingsResponseDto })
  async updateSettings(@Body() body: UpdateCrmSettingsDto) {
    return this.organizationsService.updateSettings(body);
  }

  @Post()
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Create Organization',
    description: 'Create Organization',
  })
  @ApiCreatedResponse({ type: OrganizationResponseDto })
  create(@Body() dto: CreateOrganizationDto, @AuthUser() user: JwtUser) {
    return this.organizationsService.createOrganization(dto, user.userId);
  }

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get all Organizations (paginated)',
    description: 'Get all Organizations (paginated)',
  })
  @ApiFieldMask()
  @ApiPaginatedResponse(OrganizationResponseDto)
  findAll(@Query() query: OrganizationQueryDto) {
    return this.organizationsService.getOrganizations(query);
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Organization by ID',
    description: 'Get Organization by ID',
  })
  @ApiOkResponse({ type: OrganizationResponseDto })
  findOne(@Param('id') id: string) {
    return this.organizationsService.getOrganization(id);
  }

  @Patch(':id')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Organization',
    description: 'Update Organization',
  })
  @ApiOkResponse({ type: OrganizationResponseDto })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateOrganizationDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.updateOrganization(id, dto, user.userId);
  }

  @Patch(':id/contacts/:contactId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Update Contact Link on Organization',
    description: 'Update Contact Link on Organization',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  updateContact(
    @Param('id') id: string,
    @Param('contactId') contactId: string,
    @Body() dto: UpdateOrganizationContactDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.updateContact(
      id,
      contactId,
      dto,
      user.userId,
    );
  }

  @Post(':id/contacts')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Link Contact to Organization',
    description: 'Link Contact to Organization',
  })
  @ApiCreatedResponse({ type: SuccessResponseDto })
  addContact(
    @Param('id') id: string,
    @Body() dto: CreateOrganizationContactDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.addContact(id, dto, user.userId);
  }

  @Delete(':id/contacts/:contactId')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Remove Contact Link from Organization',
    description: 'Remove Contact Link from Organization',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  removeContact(
    @Param('id') id: string,
    @Param('contactId') contactId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.removeContact(id, contactId, user.userId);
  }

  @Delete(':id')
  @CasbinAction('delete')
  @ApiOperation({
    summary: 'Delete Organization',
    description: 'Delete Organization',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  remove(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.organizationsService.deleteOrganization(id, user.userId);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('archive')
  @ApiOperation({
    summary: 'Archive Organization',
    description: 'Archives an organization',
  })
  @ApiOkResponse({ type: OrganizationResponseDto })
  archive(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.organizationsService.archiveOrganization(id, user.userId);
  }

  @Post(':id/unarchive')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('archive')
  @ApiOperation({
    summary: 'Unarchive Organization',
    description: 'Unarchives an organization',
  })
  @ApiOkResponse({ type: OrganizationResponseDto })
  unarchive(@Param('id') id: string, @AuthUser() user: JwtUser) {
    return this.organizationsService.unarchiveOrganization(id, user.userId);
  }

  @Get(':id/notes')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Notes for Organization',
    description: 'Get all notes for an organization',
  })
  @ApiOkResponse({ type: [OrganizationNoteResponseDto] })
  getNotes(@Param('id') id: string) {
    return this.organizationsService.getNotes(id);
  }

  @Post(':id/notes')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Add Note to Organization',
    description: 'Add Note to Organization',
  })
  @ApiCreatedResponse({ type: OrganizationNoteResponseDto })
  addNote(
    @Param('id') id: string,
    @Body() dto: CreateOrganizationNoteDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.addNote(id, dto, user.userId);
  }

  @Delete(':id/notes/:noteId')
  @CasbinAction('delete')
  @ApiOperation({
    summary: 'Remove Note from Organization',
    description: 'Remove Note from Organization',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  removeNote(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.removeNote(id, noteId, user.userId);
  }

  @Get(':id/links')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Organization Links',
    description: 'Get Organization Links',
  })
  @ApiOkResponse({ type: [OrganizationLinkResponseDto] })
  getLinks(@Param('id') id: string) {
    return this.organizationsService.getOrganizationLinks(id);
  }

  @Post(':id/links')
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Add Organization Link',
    description: 'Add Organization Link',
  })
  @ApiCreatedResponse({ type: OrganizationLinkResponseDto })
  addLink(
    @Param('id') id: string,
    @Body() dto: CreateOrganizationLinkDto,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.addOrganizationLink(id, dto, user.userId);
  }

  @Delete(':id/links/:linkId')
  @CasbinAction('delete')
  @ApiOperation({
    summary: 'Remove Organization Link',
    description: 'Remove Organization Link',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  removeLink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @AuthUser() user: JwtUser,
  ) {
    return this.organizationsService.removeOrganizationLink(
      id,
      linkId,
      user.userId,
    );
  }
}

export const ActorsController = OrganizationsController;
