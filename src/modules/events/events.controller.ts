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
  findAll(@Query() query: EventsQueryDto) {
    return this.eventsService.findAll(query);
  }

  @Get('featured')
  @ApiOperation({ summary: 'Destaques home (mobile + site)' })
  @ApiOkResponse({ type: EventListResponseDto })
  featured(@Query() query: EventsQueryDto) {
    return this.eventsService.featured(query);
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Marcadores de calendário (mobile)' })
  @ApiOkResponse({ type: EventsCalendarResponseDto })
  calendar(@Query() query: EventsCalendarQueryDto) {
    return this.eventsService.calendar(query);
  }

  @Get('nearby')
  @ApiOperation({ summary: 'Eventos próximos (lat/lng + radiusKm)' })
  @ApiOkResponse({ type: EventListResponseDto })
  nearby(@Query() query: EventsNearbyQueryDto) {
    return this.eventsService.nearby(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe do evento (mobile + site)' })
  @ApiParam({ name: 'id', description: 'UUID ou slug' })
  @ApiOkResponse({ type: EventDetailDto })
  findOne(@Param('id') id: string) {
    return this.eventsService.findOne(id);
  }

  @Get(':id/route')
  @ApiOperation({ summary: 'Percurso / mapa do evento (mobile)' })
  @ApiParam({ name: 'id', description: 'UUID ou slug' })
  @ApiOkResponse({ type: EventRouteDto })
  route(@Param('id') id: string) {
    return this.eventsService.route(id);
  }

  @Get(':id/distances')
  @ApiOperation({ summary: 'Percursos/categorias e preços (centavos)' })
  @ApiParam({ name: 'id', description: 'UUID ou slug' })
  @ApiOkResponse({ type: [EventDistanceDto] })
  distances(@Param('id') id: string) {
    return this.eventsService.distances(id);
  }
}
