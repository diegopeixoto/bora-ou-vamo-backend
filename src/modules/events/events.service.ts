import { Injectable, NotFoundException } from '@nestjs/common';
import {
  EventStatus,
  EventVisibility,
  KycStatus,
  Prisma,
  RegistrationStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  EventAvailability,
  loadEventAvailability,
} from '../reservations/availability';
import {
  EventsCalendarQueryDto,
  EventsNearbyQueryDto,
  EventsQueryDto,
} from './dto/events.dto';

type EventWithDistances = Prisma.EventGetPayload<{
  include: {
    distances: true;
    route: true;
    lots: true;
    checkout: true;
    organization: true;
  };
}>;

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: EventsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.buildPublicWhere(query);

    const [total, rows] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        include: {
          distances: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { startsAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((event) => this.toListItem(event)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async featured(query: EventsQueryDto) {
    const limit = Math.min(query.limit ?? 8, 20);
    const where = this.buildPublicWhere(query);

    const rows = await this.prisma.event.findMany({
      where,
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { startsAt: 'asc' },
      take: limit,
    });

    return {
      data: rows.map((event) => this.toListItem(event)),
      meta: {
        page: 1,
        limit,
        total: rows.length,
        totalPages: 1,
      },
    };
  }

  async calendar(query: EventsCalendarQueryDto) {
    const start = new Date(Date.UTC(query.year, query.month - 1, 1));
    const end = new Date(Date.UTC(query.year, query.month, 1));

    const where: Prisma.EventWhereInput = {
      ...this.buildPublicWhere({ city: query.city }),
      startsAt: { gte: start, lt: end },
    };

    const rows = await this.prisma.event.findMany({
      where,
      select: { id: true, startsAt: true },
      orderBy: { startsAt: 'asc' },
    });

    const byDay = new Map<string, string[]>();
    for (const row of rows) {
      const date = row.startsAt.toISOString().slice(0, 10);
      const ids = byDay.get(date) ?? [];
      ids.push(row.id);
      byDay.set(date, ids);
    }

    return {
      days: [...byDay.entries()].map(([date, eventIds]) => ({
        date,
        count: eventIds.length,
        eventIds,
      })),
    };
  }

  async nearby(query: EventsNearbyQueryDto) {
    const radiusKm = query.radiusKm ?? 25;
    const candidates = await this.prisma.event.findMany({
      where: {
        ...this.buildPublicWhere({}),
        latitude: { not: null },
        longitude: { not: null },
      },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
      },
      take: 200,
      orderBy: { startsAt: 'asc' },
    });

    const filtered = candidates
      .map((event) => ({
        event,
        distanceKm: this.haversineKm(
          query.lat,
          query.lng,
          event.latitude!,
          event.longitude!,
        ),
      }))
      .filter((item) => item.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 50);

    return {
      data: filtered.map((item) => this.toListItem(item.event)),
      meta: {
        page: 1,
        limit: filtered.length,
        total: filtered.length,
        totalPages: 1,
      },
    };
  }

  async findOne(id: string) {
    const event = await this.findPublicEventOrThrow(id);
    const [confirmedCount, confirmedAthletes] = await Promise.all([
      this.prisma.registration.count({
        where: {
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
        },
      }),
      this.listConfirmedAthletes(event.id),
    ]);
    const availability = await loadEventAvailability(this.prisma, event);
    return this.toDetail(event, confirmedCount, confirmedAthletes, availability);
  }

  async route(id: string) {
    const event = await this.findPublicEventOrThrow(id);
    return this.toRouteDto(event);
  }

  async distances(id: string) {
    const event = await this.findPublicEventOrThrow(id);
    return event.distances.map((distance) => this.toDistanceDto(distance));
  }

  private async findPublicEventOrThrow(id: string): Promise<EventWithDistances> {
    const event = await this.prisma.event.findFirst({
      where: {
        OR: [{ id }, { slug: id }],
        deletedAt: null,
        status: { in: [EventStatus.PUBLISHED, EventStatus.CANCELLED] },
        visibility: { in: [EventVisibility.PUBLIC, EventVisibility.LINK] },
      },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        route: true,
        checkout: true,
        organization: true,
      },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }

    return event;
  }

  private buildPublicWhere(
    query: Pick<
      EventsQueryDto,
      'city' | 'state' | 'modality' | 'dateFrom' | 'dateTo' | 'q'
    >,
  ): Prisma.EventWhereInput {
    const where: Prisma.EventWhereInput = {
      deletedAt: null,
      status: EventStatus.PUBLISHED,
      visibility: EventVisibility.PUBLIC,
    };

    if (query.city?.trim()) {
      where.city = { contains: query.city.trim(), mode: 'insensitive' };
    }

    if (query.state?.trim()) {
      where.state = { equals: query.state.trim().toUpperCase() };
    }

    if (query.modality) {
      where.modality = query.modality;
    }

    if (query.dateFrom || query.dateTo) {
      where.startsAt = {
        ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
      };
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
        { place: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  private toListItem(event: {
    id: string;
    slug: string;
    title: string;
    modality: EventWithDistances['modality'];
    status: EventWithDistances['status'];
    startsAt: Date;
    startTime: string | null;
    city: string;
    state: string;
    place: string | null;
    coverUrl: string | null;
    priceFromCents: number;
    distances?: Array<{ label: string }>;
  }) {
    return {
      id: event.id,
      slug: event.slug,
      title: event.title,
      modality: event.modality,
      status: event.status,
      startsAt: event.startsAt.toISOString(),
      startTime: event.startTime,
      city: event.city,
      state: event.state,
      place: event.place,
      coverUrl: event.coverUrl,
      priceFromCents: event.priceFromCents,
      distanceLabels: (event.distances ?? []).map((d) => d.label),
    };
  }

  private async listConfirmedAthletes(eventId: string) {
    const rows = await this.prisma.registration.findMany({
      where: {
        eventId,
        status: RegistrationStatus.CONFIRMED,
        user: { deletedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        user: {
          select: {
            profile: {
              select: { name: true, avatarUrl: true, privateProfile: true },
            },
          },
        },
      },
    });

    const athletes: Array<{ name: string; avatarUrl: string | null }> = [];
    for (const row of rows) {
      const profile = row.user.profile;
      if (!profile || profile.privateProfile) continue;
      athletes.push({ name: profile.name, avatarUrl: profile.avatarUrl });
      if (athletes.length === 4) break;
    }
    return athletes;
  }

  private toDetail(
    event: EventWithDistances,
    confirmedCount: number,
    confirmedAthletes: Array<{ name: string; avatarUrl: string | null }>,
    availability: EventAvailability,
  ) {
    // Mesma conta da compra: pendentes no prazo ocupam vaga.
    const remainingSpots = availability.remainingSpots;
    const checkoutToken =
      event.status !== EventStatus.CANCELLED &&
      event.checkout?.active &&
      event.checkout.published
        ? event.checkout.publicToken
        : null;

    return {
      ...this.toListItem(event),
      description: event.description,
      visibility: event.visibility,
      addressStart: event.addressStart,
      addressEnd: event.addressEnd,
      latitude: event.latitude,
      longitude: event.longitude,
      registrationOpensAt: event.registrationOpensAt?.toISOString() ?? null,
      registrationClosesAt: event.registrationClosesAt?.toISOString() ?? null,
      passFeeToAthlete: event.passFeeToAthlete,
      allowCoupons: event.allowCoupons,
      allowTransfer: event.allowTransfer,
      acceptPix: event.acceptPix,
      acceptCard: event.acceptCard,
      acceptBoleto: event.acceptBoleto,
      distances: event.distances.map((distance) => ({
        ...this.toDistanceDto(distance),
        remainingSpots: availability.byDistance.get(distance.id) ?? null,
      })),
      route: this.toRouteDto(event),
      confirmedCount,
      confirmedAthletes,
      remainingSpots,
      checkoutToken,
      organizationName: event.organization.name,
      organizationVerified: event.organization.kycStatus === KycStatus.APPROVED,
      lots: event.lots.map((lot) => ({
        id: lot.id,
        number: lot.number,
        name: lot.name,
        priceCents: lot.priceCents,
        startsAt: lot.startsAt?.toISOString() ?? null,
        endsAt: lot.endsAt?.toISOString() ?? null,
        totalVacancies: lot.totalVacancies,
        soldCount: lot.soldCount,
        status: lot.status,
      })),
    };
  }

  private toDistanceDto(distance: EventWithDistances['distances'][number]) {
    return {
      id: distance.id,
      label: distance.label,
      distanceKm: distance.distanceKm,
      priceCents: distance.priceCents,
      totalVacancies: distance.totalVacancies,
      waypoints: this.parseJsonArray(distance.waypoints),
      coordinates: this.parseJsonArray(distance.coordinates),
    };
  }

  private toRouteDto(event: EventWithDistances) {
    const route = event.route;
    const primaryDistance = event.distances[0];
    const waypoints =
      this.parseJsonArray(primaryDistance?.waypoints) ??
      this.parseJsonArray(route?.waypoints);
    const coordinates =
      this.parseJsonArray(primaryDistance?.coordinates) ??
      this.parseJsonArray(route?.coordinates);

    if (!route && !waypoints && !coordinates) {
      return null;
    }

    return {
      distanceLabel: route?.distanceLabel ?? primaryDistance?.label ?? null,
      elevationGain: route?.elevationGain ?? null,
      eta: route?.eta ?? null,
      startLabel: route?.startLabel ?? null,
      endLabel: route?.endLabel ?? null,
      gpxUrl: route?.gpxUrl ?? null,
      polyline: route?.polyline ?? null,
      elevationProfile: this.parseNumberArray(route?.elevationProfile),
      coordinates,
      waypoints,
    };
  }

  private parseJsonArray(value: Prisma.JsonValue | null | undefined): unknown[] | null {
    if (value == null) return null;
    if (Array.isArray(value)) return value;
    return null;
  }

  private parseNumberArray(
    value: Prisma.JsonValue | null | undefined,
  ): number[] | null {
    if (!Array.isArray(value)) return null;
    return value.filter((item): item is number => typeof item === 'number');
  }

  private haversineKm(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number,
  ): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}
