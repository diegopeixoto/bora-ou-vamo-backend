import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CreateOrganizerEventDto,
  ExportRegistrationsResponseDto,
  OrganizerEventDto,
  OrganizerEventListResponseDto,
  OrganizerEventsQueryDto,
  OrganizerRegistrationsQueryDto,
  OrganizerRegistrationsResponseDto,
  SetRegistrationBibDto,
  UpdateOrganizerEventDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-events')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/events')
export class OrganizerEventsController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get()
  @ApiOperation({ summary: 'Listar eventos da organização' })
  @ApiOkResponse({ type: OrganizerEventListResponseDto })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: OrganizerEventsQueryDto,
  ) {
    return this.organizerService.findAllEvents(user, query);
  }

  @Post()
  @ApiOperation({ summary: 'Criar evento (rascunho ou publicado)' })
  @ApiCreatedResponse({ type: OrganizerEventDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrganizerEventDto,
  ) {
    return this.organizerService.createEvent(user, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe do evento (visão produtor)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerEventDto })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.organizerService.findOneEvent(user, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualizar evento' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerEventDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrganizerEventDto,
  ) {
    return this.organizerService.updateEvent(user, id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({
    summary: 'Enviar evento para aprovação administrativa (requer KYC aprovado)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerEventDto })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.organizerService.publishEvent(user, id);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancelar evento' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerEventDto })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.organizerService.cancelEvent(user, id);
  }

  @Get(':id/registrations')
  @ApiOperation({ summary: 'Inscritos do evento' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerRegistrationsResponseDto })
  registrations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query() query: OrganizerRegistrationsQueryDto,
  ) {
    return this.organizerService.listRegistrations(user, id, query);
  }

  @Get(':id/registrations/export')
  @ApiOperation({ summary: 'Exportar inscritos (CSV)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ExportRegistrationsResponseDto })
  exportRegistrations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.organizerService.exportRegistrations(user, id);
  }

  @Patch(':id/registrations/:registrationId/bib')
  @ApiOperation({ summary: 'Definir ou alterar número de peito da inscrição' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'registrationId', format: 'uuid' })
  setRegistrationBib(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('registrationId') registrationId: string,
    @Body() dto: SetRegistrationBibDto,
  ) {
    return this.organizerService.setRegistrationBib(
      user,
      id,
      registrationId,
      dto,
    );
  }
}
