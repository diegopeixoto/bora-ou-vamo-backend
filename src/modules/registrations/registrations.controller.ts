import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CancelRegistrationDto,
  CreateRegistrationDto,
  RegistrationDto,
  RegistrationListResponseDto,
  RegistrationsQueryDto,
} from './dto/registrations.dto';
import { RegistrationsService } from './registrations.service';

@ApiTags('registrations')
@Auth()
@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrationsService: RegistrationsService) {}

  @Get()
  @ApiOperation({ summary: 'Minhas inscrições / carteira (mobile)' })
  @ApiOkResponse({ type: RegistrationListResponseDto })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: RegistrationsQueryDto,
  ) {
    return this.registrationsService.findAll(user, query);
  }

  @Get('by-event/:eventId')
  @ApiOperation({ summary: 'Inscrição do usuário em um evento' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  byEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
  ) {
    return this.registrationsService.byEvent(user, eventId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe da inscrição + ticket/QR' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.registrationsService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Criar inscrição PENDING_PAYMENT' })
  @ApiCreatedResponse({ type: RegistrationDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateRegistrationDto,
  ) {
    return this.registrationsService.create(user, dto);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancelar inscrição elegível (atleta)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CancelRegistrationDto,
  ) {
    return this.registrationsService.cancel(user, id, dto);
  }
}
