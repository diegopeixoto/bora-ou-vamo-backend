import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  EventDetailDto,
  EventDistanceDto,
  EventListResponseDto,
  EventRouteDto,
  EventsCalendarQueryDto,
  EventsCalendarResponseDto,
  EventsNearbyQueryDto,
  EventsQueryDto,
} from './dto/events.dto';
import { EventsService } from './events.service';

@ApiTags('events')
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista pública de eventos (mobile + site)',
  })
  @ApiOkResponse({ type: EventListResponseDto })
  findAll(@Query() _query: EventsQueryDto) {
    return this.eventsService.notImplemented('findAll');
  }

  @Get('featured')
  @ApiOperation({ summary: 'Destaques home (mobile + site)' })
  @ApiOkResponse({ type: EventListResponseDto })
  featured(@Query() _query: EventsQueryDto) {
    return this.eventsService.notImplemented('featured');
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Marcadores de calendário (mobile)' })
  @ApiOkResponse({ type: EventsCalendarResponseDto })
  calendar(@Query() _query: EventsCalendarQueryDto) {
    return this.eventsService.notImplemented('calendar');
  }

  @Get('nearby')
  @ApiOperation({ summary: 'Eventos próximos (lat/lng + radiusKm)' })
  @ApiOkResponse({ type: EventListResponseDto })
  nearby(@Query() _query: EventsNearbyQueryDto) {
    return this.eventsService.notImplemented('nearby');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe do evento (mobile + site)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: EventDetailDto })
  findOne(@Param('id') _id: string) {
    return this.eventsService.notImplemented('findOne');
  }

  @Get(':id/route')
  @ApiOperation({ summary: 'Percurso / mapa do evento (mobile)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: EventRouteDto })
  route(@Param('id') _id: string) {
    return this.eventsService.notImplemented('route');
  }

  @Get(':id/distances')
  @ApiOperation({ summary: 'Percursos/categorias e preços (centavos)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: [EventDistanceDto] })
  distances(@Param('id') _id: string) {
    return this.eventsService.notImplemented('distances');
  }
}
