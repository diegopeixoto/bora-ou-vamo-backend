import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  EventModality,
  EventStatus,
  EventVisibility,
  LotStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class EventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'São Paulo' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: 'SP' })
  @IsOptional()
  @IsString()
  state?: string;

  @ApiPropertyOptional({ enum: EventModality })
  @IsOptional()
  @IsEnum(EventModality)
  modality?: EventModality;

  @ApiPropertyOptional({
    description: 'ISO-8601 UTC',
    example: '2026-08-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({
    description: 'ISO-8601 UTC',
    example: '2026-12-31T23:59:59.000Z',
  })
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @ApiPropertyOptional({ example: 'maratona' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class EventsNearbyQueryDto {
  @ApiProperty({ example: -23.5505 })
  @Type(() => Number)
  @IsNumber()
  lat!: number;

  @ApiProperty({ example: -46.6333 })
  @Type(() => Number)
  @IsNumber()
  lng!: number;

  @ApiPropertyOptional({ example: 25, description: 'Raio em km' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(200)
  radiusKm?: number = 25;
}

export class EventsCalendarQueryDto {
  @ApiProperty({ example: 2026, description: 'Ano' })
  @Type(() => Number)
  @IsNumber()
  year!: number;

  @ApiProperty({ example: 8, description: 'Mês 1-12' })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(12)
  month!: number;

  @ApiPropertyOptional({ example: 'São Paulo' })
  @IsOptional()
  @IsString()
  city?: string;
}

export class EventListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'corrida-noturna-sp' })
  slug!: string;

  @ApiProperty({ example: 'Corrida Noturna SP' })
  title!: string;

  @ApiProperty({ enum: EventModality })
  modality!: EventModality;

  @ApiProperty({ enum: EventStatus })
  status!: EventStatus;

  @ApiProperty({ example: '2026-09-15T12:00:00.000Z' })
  startsAt!: string;

  @ApiPropertyOptional({ example: '19:00', nullable: true })
  startTime!: string | null;

  @ApiProperty({ example: 'São Paulo' })
  city!: string;

  @ApiProperty({ example: 'SP' })
  state!: string;

  @ApiPropertyOptional({ nullable: true })
  place!: string | null;

  @ApiPropertyOptional({ nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ example: 9900, description: 'Preço a partir de (centavos)' })
  priceFromCents!: number;

  @ApiPropertyOptional({ type: [String], example: ['5K', '10K'] })
  distanceLabels?: string[];
}

export class EventListResponseDto {
  @ApiProperty({ type: [EventListItemDto] })
  data!: EventListItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class EventRoutePointDto {
  @ApiProperty({ example: -23.55 })
  lat!: number;

  @ApiProperty({ example: -46.63 })
  lng!: number;
}

export class EventRouteWaypointDto {
  @ApiProperty({ example: 1 })
  km!: number;

  @ApiProperty({ example: 'Km 1' })
  name!: string;

  @ApiProperty({ example: -13.01 })
  lat!: number;

  @ApiProperty({ example: -38.53 })
  lng!: number;
}

export class EventDistanceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '10K' })
  label!: string;

  @ApiPropertyOptional({ example: 10, nullable: true })
  distanceKm!: number | null;

  @ApiProperty({ example: 12900, description: 'Centavos' })
  priceCents!: number;

  @ApiPropertyOptional({ example: 500, nullable: true })
  totalVacancies!: number | null;

  @ApiPropertyOptional({
    type: [EventRouteWaypointDto],
    nullable: true,
    description: 'Pontos de referência a cada 1 km',
  })
  waypoints!: EventRouteWaypointDto[] | null;

  @ApiPropertyOptional({
    type: [EventRoutePointDto],
    nullable: true,
    description: 'Polyline do trajeto',
  })
  coordinates!: EventRoutePointDto[] | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Vagas que ainda podem ser compradas neste percurso (null = sem limite). Só vem no detalhe do evento.',
  })
  remainingSpots?: number | null;
}

export class EventRouteDto {
  @ApiPropertyOptional({ nullable: true })
  distanceLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  elevationGain!: string | null;

  @ApiPropertyOptional({ nullable: true })
  eta!: string | null;

  @ApiPropertyOptional({ nullable: true })
  startLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  endLabel!: string | null;

  @ApiPropertyOptional({ nullable: true })
  gpxUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  polyline!: string | null;

  @ApiPropertyOptional({ type: [Number], nullable: true })
  elevationProfile!: number[] | null;

  @ApiPropertyOptional({ type: [EventRoutePointDto], nullable: true })
  coordinates!: EventRoutePointDto[] | null;

  @ApiPropertyOptional({ type: [EventRouteWaypointDto], nullable: true })
  waypoints!: EventRouteWaypointDto[] | null;
}

export class EventPublicLotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  number!: number;

  @ApiPropertyOptional({ nullable: true })
  name!: string | null;

  @ApiProperty()
  priceCents!: number;

  @ApiPropertyOptional({ nullable: true })
  startsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  endsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  totalVacancies!: number | null;

  @ApiProperty()
  soldCount!: number;

  @ApiProperty({ enum: LotStatus })
  status!: LotStatus;
}

export class EventConfirmedAthleteDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;
}

export class EventDetailDto extends EventListItemDto {
  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty({ enum: EventVisibility })
  visibility!: EventVisibility;

  @ApiPropertyOptional({ nullable: true })
  addressStart!: string | null;

  @ApiPropertyOptional({ nullable: true })
  addressEnd!: string | null;

  @ApiPropertyOptional({ nullable: true })
  latitude!: number | null;

  @ApiPropertyOptional({ nullable: true })
  longitude!: number | null;

  @ApiPropertyOptional({ nullable: true })
  registrationOpensAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  registrationClosesAt!: string | null;

  @ApiProperty({ example: false })
  passFeeToAthlete!: boolean;

  @ApiProperty({ example: true })
  allowCoupons!: boolean;

  @ApiProperty({ example: false })
  allowTransfer!: boolean;

  @ApiProperty({ example: true })
  acceptPix!: boolean;

  @ApiProperty({ example: true })
  acceptCard!: boolean;

  @ApiProperty({ example: false })
  acceptBoleto!: boolean;

  @ApiProperty({ type: [EventDistanceDto] })
  distances!: EventDistanceDto[];

  @ApiPropertyOptional({ type: EventRouteDto, nullable: true })
  route!: EventRouteDto | null;

  @ApiProperty()
  confirmedCount!: number;

  @ApiPropertyOptional({ nullable: true })
  remainingSpots!: number | null;

  @ApiPropertyOptional({ nullable: true })
  checkoutToken!: string | null;

  @ApiPropertyOptional({ nullable: true })
  organizationName!: string | null;

  @ApiProperty()
  organizationVerified!: boolean;

  @ApiProperty({ type: [EventPublicLotDto] })
  lots!: EventPublicLotDto[];

  @ApiProperty({ type: [EventConfirmedAthleteDto] })
  confirmedAthletes!: EventConfirmedAthleteDto[];
}

export class CalendarDayMarkerDto {
  @ApiProperty({ example: '2026-09-15' })
  date!: string;

  @ApiProperty({ example: 3 })
  count!: number;

  @ApiProperty({ type: [String], example: ['uuid-1', 'uuid-2'] })
  eventIds!: string[];
}

export class EventsCalendarResponseDto {
  @ApiProperty({ type: [CalendarDayMarkerDto] })
  days!: CalendarDayMarkerDto[];
}
