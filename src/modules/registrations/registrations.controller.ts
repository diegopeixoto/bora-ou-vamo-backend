import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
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
  findAll(@Query() _query: RegistrationsQueryDto) {
    return this.registrationsService.notImplemented('findAll');
  }

  @Get('by-event/:eventId')
  @ApiOperation({ summary: 'Inscrição do usuário em um evento' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  byEvent(@Param('eventId') _eventId: string) {
    return this.registrationsService.notImplemented('byEvent');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe da inscrição + ticket/QR' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  findOne(@Param('id') _id: string) {
    return this.registrationsService.notImplemented('findOne');
  }

  @Post()
  @ApiOperation({ summary: 'Criar inscrição PENDING_PAYMENT' })
  @ApiCreatedResponse({ type: RegistrationDto })
  create(@Body() _dto: CreateRegistrationDto) {
    return this.registrationsService.notImplemented('create');
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancelar inscrição elegível (atleta)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RegistrationDto })
  cancel(
    @Param('id') _id: string,
    @Body() _dto: CancelRegistrationDto,
  ) {
    return this.registrationsService.notImplemented('cancel');
  }
}
