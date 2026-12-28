import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import {
  CampaignChannel,
  EventStatus,
  EventVisibility,
  KycStatus,
  LotStatus,
  OrgMemberRole,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  RefundStatus,
  RegistrationStatus,
} from '@prisma/client';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { EmailService } from '../email/email.service';
import { RefundsService } from '../payments/refunds/refunds.service';
import { resolveBibConfigForWrite } from '../registrations/bib-assignment';
import {
  OCCUPYING_STATUSES,
  ReservationService,
} from '../reservations/reservation.service';
import {
  KYC_DOC_ORDER,
  parseKycDocuments,
  parseKycRejectedDocuments,
} from '../platform-admin/kyc-documents';
import {
  CheckInManualDto,
  CheckInQrDto,
  CreateCampaignDto,
  CreateCouponDto,
  CreateOrganizerEventDto,
  InviteMemberDto,
  OrganizerEventsQueryDto,
  OrganizerRegistrationsQueryDto,
  SetRegistrationBibDto,
  SubmitKycDto,
  UpdateBankAccountDto,
  UpdateCouponDto,
  UpdateMemberDto,
  UpdateOrganizationDto,
  UpdateOrganizerEventDto,
} from './dto/organizer.dto';

type StoredKycDocument = {
  type: string;
  fileName: string;
  url: string;
};

@Injectable()
export class OrganizerService {
  private readonly logger = new Logger(OrganizerService.name);
  private static readonly MAX_CAMPAIGN_RECIPIENTS = 200;
  private static readonly MAX_SLUG_ATTEMPTS = 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly reservations: ReservationService,
    private readonly refundsService: RefundsService,
  ) {}

  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Organizer.${operation} ainda não implementado`,
    );
  }

  async submitKyc(user: AuthenticatedUser, dto: SubmitKycDto) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    const org = membership.organization;
    if (org.deletedAt) {
      throw new NotFoundException('Organização não encontrada');
    }

    if (org.kycStatus === KycStatus.APPROVED) {
      throw new BadRequestException('KYC já aprovado');
    }

    const incoming = this.normalizeIncomingDocuments(dto);
    if (incoming.length === 0) {
      throw new BadRequestException('Envie ao menos um documento');
    }

    const rejected = parseKycRejectedDocuments(org.kycRejectedDocuments);
    let nextDocuments: StoredKycDocument[];

    if (org.kycStatus === KycStatus.REJECTED && rejected.length > 0) {
      const rejectedTypes = new Set(rejected.map((item) => item.type));
      const incomingTypes = new Set(incoming.map((item) => item.type));
      const missing = [...rejectedTypes].filter((type) => !incomingTypes.has(type));
      if (missing.length > 0) {
        throw new BadRequestException(
          `Reenvie os documentos reprovados: ${missing.join(', ')}`,
        );
      }

      const current = this.toStoredDocuments(org.kycDocumentUrls);
      const byType = new Map(current.map((item) => [item.type, item]));
      for (const doc of incoming) {
        byType.set(doc.type, doc);
      }
      nextDocuments = this.orderStoredDocuments([...byType.values()]);
    } else {
      nextDocuments = this.orderStoredDocuments(incoming);
    }

    const updated = await this.prisma.organization.update({
      where: { id: org.id },
      data: {
        kycStatus: KycStatus.IN_REVIEW,
        kycDocumentUrls: nextDocuments,
        kycSubmittedAt: new Date(),
        kycRejectionReason: null,
        kycRejectedDocuments: Prisma.DbNull,
        verifiedAt: null,
      },
    });

    return this.toKycStatusResponse(updated);
  }

  async kycStatus(user: AuthenticatedUser) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    return this.toKycStatusResponse(membership.organization);
  }

  async findAllEvents(user: AuthenticatedUser, query: OrganizerEventsQueryDto) {
    const organizationId = await this.requireOrganizationId(user);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const q = query.q?.trim();

    const where: Prisma.EventWhereInput = {
      organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } },
              { slug: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        include: {
          distances: { orderBy: { createdAt: 'asc' } },
          lots: { orderBy: { number: 'asc' } },
          _count: { select: { registrations: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((event) => this.toOrganizerEventDto(event)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async createEvent(user: AuthenticatedUser, dto: CreateOrganizerEventDto) {
    const organizationId = await this.requireOrganizationId(user);
    const title = dto.title.trim() || 'Rascunho sem título';
    const slug = await this.uniqueEventSlug(dto.slug?.trim() || title);

    const priceFromCents = this.resolvePriceFromCents(dto);
    const bibConfig = resolveBibConfigForWrite({
      bibEnabled: dto.bibEnabled,
      bibMode: dto.bibMode,
      bibStartNumber: dto.bibStartNumber,
    });

    const event = await this.prisma.event.create({
      data: {
        organizationId,
        slug,
        title,
        description: dto.description?.trim() || null,
        modality: dto.modality,
        status: EventStatus.DRAFT,
        visibility: dto.visibility ?? EventVisibility.PUBLIC,
        startsAt: new Date(dto.startsAt),
        startTime: dto.startTime?.trim() || null,
        city: dto.city.trim() || 'A definir',
        state: dto.state.trim() || '--',
        place: dto.place?.trim() || null,
        addressStart: dto.addressStart?.trim() || null,
        addressEnd: dto.addressEnd?.trim() || null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        coverUrl: dto.coverUrl?.trim() || null,
        priceFromCents,
        registrationOpensAt: dto.registrationOpensAt
          ? new Date(dto.registrationOpensAt)
          : null,
        registrationClosesAt: dto.registrationClosesAt
          ? new Date(dto.registrationClosesAt)
          : null,
        passFeeToAthlete: dto.passFeeToAthlete ?? false,
        allowCoupons: dto.allowCoupons ?? true,
        allowTransfer: dto.allowTransfer ?? false,
        acceptPix: dto.acceptPix ?? true,
        acceptCard: dto.acceptCard ?? true,
        acceptBoleto: dto.acceptBoleto ?? false,
        maxCardInstallments: this.clampCardInstallments(dto.maxCardInstallments),
        bibEnabled: bibConfig.bibEnabled,
        bibMode: bibConfig.bibMode,
        bibStartNumber: bibConfig.bibStartNumber,
        bibNextNumber: bibConfig.bibNextNumber,
        distances: {
          create: (dto.distances ?? []).map((distance) => ({
            label: distance.label.trim(),
            distanceKm: distance.distanceKm,
            priceCents: distance.priceCents,
            totalVacancies: distance.totalVacancies,
            waypoints: distance.waypoints ?? undefined,
            coordinates: distance.coordinates ?? undefined,
          })),
        },
        lots: {
          create: (dto.lots ?? []).map((lot) => ({
            number: lot.number,
            name: lot.name?.trim() || null,
            priceCents: lot.priceCents,
            startsAt: lot.startsAt ? new Date(lot.startsAt) : null,
            endsAt: lot.endsAt ? new Date(lot.endsAt) : null,
            totalVacancies: lot.totalVacancies,
            status: lot.status ?? LotStatus.SCHEDULED,
          })),
        },
      },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        _count: { select: { registrations: true } },
      },
    });

    return this.toOrganizerEventDto(event);
  }

  async updateEvent(
    user: AuthenticatedUser,
    eventId: string,
    dto: UpdateOrganizerEventDto,
  ) {
    const organizationId = await this.requireOrganizationId(user);
    const existing = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (existing.organizationId !== organizationId) {
      throw new ForbiddenException('Evento não pertence à sua organização');
    }

    const title = dto.title?.trim();
    let slug = existing.slug;
    if (dto.slug?.trim()) {
      slug = await this.uniqueEventSlug(dto.slug.trim(), existing.id);
    } else if (title && title !== existing.title) {
      slug = await this.uniqueEventSlug(title, existing.id);
    }

    const priceFromCents =
      dto.lots !== undefined || dto.distances !== undefined
        ? this.resolvePriceFromCents({
            lots: dto.lots,
            distances: dto.distances ?? [],
          })
        : existing.priceFromCents;

    const bibTouched =
      dto.bibEnabled !== undefined ||
      dto.bibMode !== undefined ||
      dto.bibStartNumber !== undefined;
    const bibConfig = bibTouched
      ? resolveBibConfigForWrite({
          bibEnabled: dto.bibEnabled,
          bibMode: dto.bibMode,
          bibStartNumber: dto.bibStartNumber,
          existing: {
            bibEnabled: existing.bibEnabled,
            bibMode: existing.bibMode,
            bibStartNumber: existing.bibStartNumber,
            bibNextNumber: existing.bibNextNumber,
          },
        })
      : null;

    const event = await this.prisma.$transaction(async (tx) => {
      // Percursos e lotes são atualizados no lugar: apagar e recriar soltava as
      // inscrições (distanceId/lotId viravam null) e zerava a contagem de vagas.
      await this.reservations.lockEvent(tx, eventId);
      if (dto.distances !== undefined) {
        await this.replaceEventDistances(tx, eventId, dto.distances);
      }
      if (dto.lots !== undefined) {
        await this.replaceEventLots(tx, eventId, dto.lots);
      }
      if (dto.distances !== undefined || dto.lots !== undefined) {
        await this.reservations.syncLots(tx, eventId);
      }

      return tx.event.update({
        where: { id: eventId },
        data: {
          slug,
          ...(title !== undefined
            ? {
                title:
                  title ||
                  (existing.status === EventStatus.PUBLISHED
                    ? existing.title
                    : 'Rascunho sem título'),
              }
            : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.modality !== undefined ? { modality: dto.modality } : {}),
          ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
          ...(dto.startsAt !== undefined ? { startsAt: new Date(dto.startsAt) } : {}),
          ...(dto.startTime !== undefined
            ? { startTime: dto.startTime?.trim() || null }
            : {}),
          ...(dto.city !== undefined
            ? { city: dto.city.trim() || 'A definir' }
            : {}),
          ...(dto.state !== undefined
            ? { state: dto.state.trim() || '--' }
            : {}),
          ...(dto.place !== undefined ? { place: dto.place?.trim() || null } : {}),
          ...(dto.addressStart !== undefined
            ? { addressStart: dto.addressStart?.trim() || null }
            : {}),
          ...(dto.addressEnd !== undefined
            ? { addressEnd: dto.addressEnd?.trim() || null }
            : {}),
          ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
          ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
          ...(dto.coverUrl !== undefined
            ? { coverUrl: dto.coverUrl?.trim() || null }
            : {}),
          ...(dto.registrationOpensAt !== undefined
            ? {
                registrationOpensAt: dto.registrationOpensAt
                  ? new Date(dto.registrationOpensAt)
                  : null,
              }
            : {}),
          ...(dto.registrationClosesAt !== undefined
            ? {
                registrationClosesAt: dto.registrationClosesAt
                  ? new Date(dto.registrationClosesAt)
                  : null,
              }
            : {}),
          ...(dto.passFeeToAthlete !== undefined
            ? { passFeeToAthlete: dto.passFeeToAthlete }
            : {}),
          ...(dto.allowCoupons !== undefined
            ? { allowCoupons: dto.allowCoupons }
            : {}),
          ...(dto.allowTransfer !== undefined
            ? { allowTransfer: dto.allowTransfer }
            : {}),
          ...(dto.acceptPix !== undefined ? { acceptPix: dto.acceptPix } : {}),
          ...(dto.acceptCard !== undefined ? { acceptCard: dto.acceptCard } : {}),
          ...(dto.acceptBoleto !== undefined
            ? { acceptBoleto: dto.acceptBoleto }
            : {}),
          ...(dto.maxCardInstallments !== undefined
            ? { maxCardInstallments: this.clampCardInstallments(dto.maxCardInstallments) }
            : {}),
          ...(bibConfig
            ? {
                bibEnabled: bibConfig.bibEnabled,
                bibMode: bibConfig.bibMode,
                bibStartNumber: bibConfig.bibStartNumber,
                bibNextNumber: bibConfig.bibNextNumber,
              }
            : {}),
          priceFromCents,
        },
        include: {
          distances: { orderBy: { createdAt: 'asc' } },
          lots: { orderBy: { number: 'asc' } },
          _count: { select: { registrations: true } },
        },
      });
    });

    return this.toOrganizerEventDto(event);
  }

  async publishEvent(user: AuthenticatedUser, eventId: string) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    const org = membership.organization;
    if (org.kycStatus !== KycStatus.APPROVED) {
      throw new BadRequestException(
        'Complete a verificação KYC antes de publicar um evento',
      );
    }

    const existing = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      include: {
        lots: true,
        distances: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (existing.organizationId !== org.id) {
      throw new ForbiddenException('Evento não pertence à sua organização');
    }
    if (existing.status === EventStatus.CANCELLED) {
      throw new BadRequestException('Evento cancelado não pode ser publicado');
    }
    if (existing.status === EventStatus.PUBLISHED) {
      const already = await this.prisma.event.findFirst({
        where: { id: eventId },
        include: {
          distances: { orderBy: { createdAt: 'asc' } },
          lots: { orderBy: { number: 'asc' } },
          _count: { select: { registrations: true } },
        },
      });
      return this.toOrganizerEventDto(already!);
    }
    if (existing.status === EventStatus.PENDING_APPROVAL) {
      const already = await this.prisma.event.findFirst({
        where: { id: eventId },
        include: {
          distances: { orderBy: { createdAt: 'asc' } },
          lots: { orderBy: { number: 'asc' } },
          _count: { select: { registrations: true } },
        },
      });
      return this.toOrganizerEventDto(already!);
    }

    if (!existing.title.trim()) {
      throw new BadRequestException('Informe o nome do evento antes de publicar');
    }
    if (!existing.addressStart?.trim()) {
      throw new BadRequestException(
        'Informe o endereço do local (ou largada) antes de publicar',
      );
    }
    if (existing.lots.length === 0) {
      throw new BadRequestException('Adicione ao menos um lote antes de publicar');
    }
    if (existing.distances.length === 0) {
      throw new BadRequestException(
        'Adicione ao menos um percurso ou categoria antes de publicar',
      );
    }

    const event = await this.prisma.event.update({
      where: { id: eventId },
      data: { status: EventStatus.PENDING_APPROVAL, rejectionReason: null },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        _count: { select: { registrations: true } },
      },
    });

    return this.toOrganizerEventDto(event);
  }

  async findOneEvent(user: AuthenticatedUser, idOrSlug: string) {
    const organizationId = await this.requireOrganizationId(user);
    const event = await this.prisma.event.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        _count: { select: { registrations: true } },
      },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }

    return this.toOrganizerEventDto(event);
  }

  async cancelEvent(user: AuthenticatedUser, id: string) {
    const organizationId = await this.requireOrganizationId(user);
    const existing = await this.prisma.event.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (existing.organizationId !== organizationId) {
      throw new ForbiddenException('Evento não pertence à sua organização');
    }
    if (existing.status === EventStatus.CANCELLED) {
      throw new BadRequestException('Evento já está cancelado');
    }

    // Estornos entram na fila antes de o evento virar cancelado: se isto
    // falhar, o organizador pode tentar de novo. O e-mail que promete o
    // reembolso só sai depois.
    const refunds = await this.refundsService.refundCancelledEvent(id, user.id);

    const event = await this.prisma.event.update({
      where: { id },
      data: { status: EventStatus.CANCELLED },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        _count: { select: { registrations: true } },
      },
    });

    await this.notifyEventCancelled(event.id, refunds.refundedRegistrationIds);

    return this.toOrganizerEventDto(event);
  }

  async listRegistrations(
    user: AuthenticatedUser,
    eventId: string,
    query: OrganizerRegistrationsQueryDto,
  ) {
    await this.requireEventInOrganization(user, eventId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const q = query.q?.trim();

    const where: Prisma.RegistrationWhereInput = {
      eventId,
      ...(q
        ? {
            OR: [
              { bib: { contains: q, mode: 'insensitive' } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
              {
                user: {
                  profile: { name: { contains: q, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.RegistrationOrderByWithRelationInput =
      query.orderBy === 'bib'
        ? { bib: query.order === 'asc' ? 'asc' : 'desc' }
        : { createdAt: query.order === 'asc' ? 'asc' : 'desc' };

    const [total, rows] = await Promise.all([
      this.prisma.registration.count({ where }),
      this.prisma.registration.findMany({
        where,
        include: {
          user: { include: { profile: true } },
          distance: true,
          lot: true,
          payment: true,
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.toOrganizerRegistrationRow(row)),
      meta: this.buildPaginationMeta(page, limit, total),
    };
  }

  async setRegistrationBib(
    user: AuthenticatedUser,
    eventId: string,
    registrationId: string,
    dto: SetRegistrationBibDto,
  ) {
    await this.requireEventInOrganization(user, eventId);
    const bib = dto.bib.trim();
    if (!bib) {
      throw new BadRequestException('Informe o número de peito');
    }

    const event = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: { id: true, bibEnabled: true },
    });
    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (!event.bibEnabled) {
      throw new BadRequestException(
        'Este evento não utiliza número de peito',
      );
    }

    const registration = await this.prisma.registration.findFirst({
      where: { id: registrationId, eventId },
      include: {
        user: { include: { profile: true } },
        distance: true,
        lot: true,
        payment: true,
      },
    });
    if (!registration) {
      throw new NotFoundException('Inscrição não encontrada');
    }

    const duplicate = await this.prisma.registration.findFirst({
      where: {
        eventId,
        bib,
        NOT: { id: registrationId },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(
        'Este número de peito já está em uso neste evento',
      );
    }

    try {
      const updated = await this.prisma.registration.update({
        where: { id: registrationId },
        data: { bib },
        include: {
          user: { include: { profile: true } },
          distance: true,
          lot: true,
          payment: true,
        },
      });

      return this.toOrganizerRegistrationRow(updated);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Este número de peito já está em uso neste evento',
        );
      }
      throw error;
    }
  }

  async exportRegistrations(user: AuthenticatedUser, eventId: string) {
    await this.requireEventInOrganization(user, eventId);

    const rows = await this.prisma.registration.findMany({
      where: { eventId },
      include: {
        user: { include: { profile: true } },
        distance: true,
        lot: true,
        payment: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const headers = [
      'id',
      'nome',
      'email',
      'percurso',
      'lote',
      'status_inscricao',
      'status_pagamento',
      'check_in',
      'peito',
      'valor_pago_centavos',
      'inscrito_em',
    ];

    const csvRows = rows.map((row) => {
      const dto = this.toOrganizerRegistrationRow(row);
      return [
        dto.id,
        dto.name,
        dto.email,
        dto.distanceLabel ?? '',
        dto.lotNumber ?? '',
        dto.registrationStatus,
        dto.paymentStatus ?? '',
        dto.checkedIn ? 'sim' : 'nao',
        dto.bib ?? '',
        dto.amountPaidCents,
        dto.registeredAt,
      ]
        .map((value) => this.escapeCsvValue(String(value)))
        .join(',');
    });

    const csv = [headers.join(','), ...csvRows].join('\n');
    const base64 = Buffer.from(csv, 'utf-8').toString('base64');

    return {
      downloadUrl: `data:text/csv;base64,${base64}`,
      contentType: 'text/csv',
      rowCount: rows.length,
    };
  }

  async dashboardSummary(user: AuthenticatedUser) {
    const organizationId = await this.requireOrganizationId(user);
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const eventFilter: Prisma.EventWhereInput = {
      organizationId,
      deletedAt: null,
    };

    const registrationEventFilter = {
      event: eventFilter,
    };

    const [
      currentRegistrations,
      previousRegistrations,
      currentRevenueAgg,
      previousRevenueAgg,
      activeEventsCount,
      previousActiveEventsCount,
      currentConversion,
      previousConversion,
    ] = await Promise.all([
      this.prisma.registration.count({
        where: {
          ...registrationEventFilter,
          createdAt: { gte: thirtyDaysAgo },
        },
      }),
      this.prisma.registration.count({
        where: {
          ...registrationEventFilter,
          createdAt: { gte: sixtyDaysAgo, lt: thirtyDaysAgo },
        },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.PAID,
          registration: {
            ...registrationEventFilter,
            paidAt: { gte: thirtyDaysAgo },
          },
        },
        _sum: { amountCents: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.PAID,
          registration: {
            ...registrationEventFilter,
            paidAt: { gte: sixtyDaysAgo, lt: thirtyDaysAgo },
          },
        },
        _sum: { amountCents: true },
      }),
      this.prisma.event.count({
        where: { ...eventFilter, status: EventStatus.PUBLISHED },
      }),
      this.prisma.event.count({
        where: {
          ...eventFilter,
          status: EventStatus.PUBLISHED,
          createdAt: { lt: thirtyDaysAgo },
        },
      }),
      this.computeConversionRate(organizationId, thirtyDaysAgo, now),
      this.computeConversionRate(organizationId, sixtyDaysAgo, thirtyDaysAgo),
    ]);

    const grossRevenueCents = currentRevenueAgg._sum.amountCents ?? 0;
    const previousGrossRevenueCents = previousRevenueAgg._sum.amountCents ?? 0;

    return {
      periodLabel: 'Últimos 30 dias',
      registrationsCount: currentRegistrations,
      registrationsDeltaPercent: this.deltaPercent(
        currentRegistrations,
        previousRegistrations,
      ),
      grossRevenueCents,
      revenueDeltaPercent: this.deltaPercent(
        grossRevenueCents,
        previousGrossRevenueCents,
      ),
      activeEventsCount,
      activeEventsDelta: activeEventsCount - previousActiveEventsCount,
      conversionRate: currentConversion,
      conversionDelta: currentConversion - previousConversion,
    };
  }

  async createOrganization() {
    throw new BadRequestException(
      'Crie a organização pelo cadastro de produtor (auth/register)',
    );
  }

  async getMyOrganization(user: AuthenticatedUser) {
    const org = await this.requireOrganization(user);
    return this.toOrganizationDto(org);
  }

  async updateMyOrganization(user: AuthenticatedUser, dto: UpdateOrganizationDto) {
    const org = await this.requireOrganization(user);

    const updated = await this.prisma.organization.update({
      where: { id: org.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.cnpj !== undefined ? { cnpj: dto.cnpj.trim() } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
        ...(dto.site !== undefined ? { site: dto.site?.trim() || null } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.logoUrl !== undefined
          ? { logoUrl: dto.logoUrl?.trim() || null }
          : {}),
      },
    });

    return this.toOrganizationDto(updated);
  }

  async listMembers(user: AuthenticatedUser) {
    const organizationId = await this.requireOrganizationId(user);
    const members = await this.prisma.organizationMember.findMany({
      where: { organizationId },
      include: {
        user: { include: { profile: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return members.map((member) => this.toOrgMemberDto(member));
  }

  async inviteMember(user: AuthenticatedUser, dto: InviteMemberDto) {
    const organizationId = await this.requireOrganizationId(user);
    const email = dto.email.trim().toLowerCase();

    const targetUser = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });

    if (!targetUser) {
      throw new NotFoundException('Usuário não encontrado com este e-mail');
    }

    const existing = await this.prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId,
          userId: targetUser.id,
        },
      },
    });

    if (existing) {
      throw new ConflictException('Usuário já faz parte da equipe');
    }

    const member = await this.prisma.organizationMember.create({
      data: {
        organizationId,
        userId: targetUser.id,
        role: dto.role,
      },
      include: {
        user: { include: { profile: true } },
      },
    });

    return this.toOrgMemberDto(member);
  }

  async updateMember(
    user: AuthenticatedUser,
    memberId: string,
    dto: UpdateMemberDto,
  ) {
    const organizationId = await this.requireOrganizationId(user);
    const existing = await this.prisma.organizationMember.findFirst({
      where: { id: memberId, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('Membro não encontrado');
    }

    if (existing.role === OrgMemberRole.OWNER && dto.role !== OrgMemberRole.OWNER) {
      const owners = await this.prisma.organizationMember.count({
        where: { organizationId, role: OrgMemberRole.OWNER },
      });
      if (owners <= 1) {
        throw new BadRequestException(
          'A organização precisa de ao menos um proprietário',
        );
      }
    }

    const member = await this.prisma.organizationMember.update({
      where: { id: memberId },
      data: { role: dto.role },
      include: {
        user: { include: { profile: true } },
      },
    });

    return this.toOrgMemberDto(member);
  }

  async getBankAccount(user: AuthenticatedUser) {
    const organizationId = await this.requireOrganizationId(user);
    const account = await this.prisma.organizationBankAccount.findUnique({
      where: { organizationId },
    });

    if (!account) {
      throw new NotFoundException('Conta de repasse não cadastrada');
    }

    return this.toBankAccountDto(account);
  }

  async updateBankAccount(user: AuthenticatedUser, dto: UpdateBankAccountDto) {
    const organizationId = await this.requireOrganizationId(user);

    const account = await this.prisma.organizationBankAccount.upsert({
      where: { organizationId },
      create: {
        organizationId,
        bankName: dto.bankName.trim(),
        agency: dto.agency.trim(),
        accountNumber: dto.accountNumber.trim(),
        accountDigit: dto.accountDigit?.trim() || null,
        holderName: dto.holderName.trim(),
        holderDocument: dto.holderDocument.trim(),
      },
      update: {
        bankName: dto.bankName.trim(),
        agency: dto.agency.trim(),
        accountNumber: dto.accountNumber.trim(),
        accountDigit: dto.accountDigit?.trim() || null,
        holderName: dto.holderName.trim(),
        holderDocument: dto.holderDocument.trim(),
      },
    });

    return this.toBankAccountDto(account);
  }

  async listCoupons(user: AuthenticatedUser, pagination: PaginationQueryDto) {
    const organizationId = await this.requireOrganizationId(user);
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 20;

    const where: Prisma.CouponWhereInput = { organizationId };

    const [total, rows] = await Promise.all([
      this.prisma.coupon.count({ where }),
      this.prisma.coupon.findMany({
        where,
        include: { event: { select: { title: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((coupon) => this.toCouponDto(coupon)),
      meta: this.buildPaginationMeta(page, limit, total),
    };
  }

  async createCoupon(user: AuthenticatedUser, dto: CreateCouponDto) {
    const organizationId = await this.requireOrganizationId(user);

    if (dto.eventId) {
      await this.requireEventInOrganization(user, dto.eventId);
    }

    const code = dto.code.trim().toUpperCase();
    const existingCode = await this.prisma.coupon.findUnique({
      where: { code },
    });
    if (existingCode) {
      throw new ConflictException('Código de cupom já existe');
    }

    const coupon = await this.prisma.coupon.create({
      data: {
        organizationId,
        eventId: dto.eventId ?? null,
        code,
        type: dto.type,
        value: dto.value,
        maxUses: dto.maxUses ?? null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        active: dto.active ?? true,
      },
      include: { event: { select: { title: true } } },
    });

    return this.toCouponDto(coupon);
  }

  async updateCoupon(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateCouponDto,
  ) {
    const organizationId = await this.requireOrganizationId(user);
    const existing = await this.prisma.coupon.findFirst({
      where: { id, organizationId },
    });

    if (!existing) {
      throw new NotFoundException('Cupom não encontrado');
    }

    if (dto.eventId) {
      await this.requireEventInOrganization(user, dto.eventId);
    }

    let code = existing.code;
    if (dto.code?.trim()) {
      code = dto.code.trim().toUpperCase();
      if (code !== existing.code) {
        const duplicate = await this.prisma.coupon.findUnique({
          where: { code },
        });
        if (duplicate) {
          throw new ConflictException('Código de cupom já existe');
        }
      }
    }

    const coupon = await this.prisma.coupon.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.value !== undefined ? { value: dto.value } : {}),
        ...(dto.eventId !== undefined ? { eventId: dto.eventId ?? null } : {}),
        ...(dto.maxUses !== undefined ? { maxUses: dto.maxUses ?? null } : {}),
        ...(dto.startsAt !== undefined
          ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null }
          : {}),
        ...(dto.expiresAt !== undefined
          ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
          : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
      },
      include: { event: { select: { title: true } } },
    });

    return this.toCouponDto(coupon);
  }

  async financeSummary(user: AuthenticatedUser) {
    const organizationId = await this.requireOrganizationId(user);

    const [pendingAgg, paidAgg, feesAgg, grossAgg, refundedAgg, debtAgg] = await Promise.all([
      this.prisma.eventPayout.aggregate({
        where: { organizationId, status: PayoutStatus.SCHEDULED },
        _sum: { netCents: true },
      }),
      this.prisma.eventPayout.aggregate({
        where: { organizationId, status: PayoutStatus.PAID },
        _sum: { netCents: true },
      }),
      this.prisma.eventPayout.aggregate({
        where: { organizationId },
        _sum: { feesCents: true },
      }),
      this.prisma.eventPayout.aggregate({
        where: { organizationId },
        _sum: { grossCents: true },
      }),
      this.prisma.paymentRefund.aggregate({
        where: {
          status: RefundStatus.SUCCEEDED,
          payment: { registration: { event: { organizationId } } },
        },
        _sum: { amountCents: true },
      }),
      this.prisma.paymentRefund.aggregate({
        where: {
          status: RefundStatus.SUCCEEDED,
          organizerDebitCents: { gt: 0 },
          debitPayoutId: null,
          payment: { registration: { event: { organizationId } } },
        },
        _sum: { organizerDebitCents: true },
      }),
    ]);

    return {
      pendingCents: pendingAgg._sum.netCents ?? 0,
      paidCents: paidAgg._sum.netCents ?? 0,
      feesCents: feesAgg._sum.feesCents ?? 0,
      grossCents: grossAgg._sum.grossCents ?? 0,
      refundedCents: refundedAgg._sum.amountCents ?? 0,
      debtCents: debtAgg._sum.organizerDebitCents ?? 0,
    };
  }

  async listPayouts(user: AuthenticatedUser, pagination: PaginationQueryDto) {
    const organizationId = await this.requireOrganizationId(user);
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 20;

    const where: Prisma.EventPayoutWhereInput = { organizationId };

    const [total, rows] = await Promise.all([
      this.prisma.eventPayout.count({ where }),
      this.prisma.eventPayout.findMany({
        where,
        include: { event: { select: { title: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((payout) => ({
        id: payout.id,
        eventId: payout.eventId,
        eventTitle: payout.event.title,
        grossCents: payout.grossCents,
        feesCents: payout.feesCents,
        netCents: payout.netCents,
        status: payout.status,
        scheduledFor: payout.scheduledFor?.toISOString() ?? null,
        paidAt: payout.paidAt?.toISOString() ?? null,
      })),
      meta: this.buildPaginationMeta(page, limit, total),
    };
  }

  async checkInProgress(user: AuthenticatedUser, eventId: string) {
    await this.requireEventInOrganization(user, eventId);

    const eligibleWhere: Prisma.RegistrationWhereInput = {
      eventId,
      status: {
        in: [
          RegistrationStatus.CONFIRMED,
          RegistrationStatus.COMPLETED,
          RegistrationStatus.PAST,
        ],
      },
      payment: { status: PaymentStatus.PAID },
    };

    const [checkedInCount, totalConfirmed, recentRows] = await Promise.all([
      this.prisma.registration.count({
        where: {
          ...eligibleWhere,
          checkedInAt: { not: null },
        },
      }),
      this.prisma.registration.count({
        where: eligibleWhere,
      }),
      this.prisma.registration.findMany({
        where: {
          ...eligibleWhere,
          checkedInAt: { not: null },
        },
        include: {
          user: { include: { profile: true } },
          distance: true,
        },
        orderBy: { checkedInAt: 'desc' },
        take: 20,
      }),
    ]);

    const percent =
      totalConfirmed > 0
        ? Math.round((checkedInCount / totalConfirmed) * 10000) / 100
        : 0;

    return {
      checkedInCount,
      totalConfirmed,
      percent,
      recent: recentRows.map((row) => ({
        success: true,
        registrationId: row.id,
        athleteName: row.user.profile?.name ?? row.user.email,
        bib: row.bib,
        distanceLabel: row.distance?.label ?? null,
        avatarUrl: row.user.profile?.avatarUrl ?? null,
        checkedInAt: row.checkedInAt!.toISOString(),
        message: null,
      })),
    };
  }

  async checkInByQr(
    user: AuthenticatedUser,
    eventId: string,
    dto: CheckInQrDto,
  ) {
    await this.requireEventInOrganization(user, eventId);

    const qrCode = dto.qrCode.trim();
    const registration = await this.prisma.registration.findFirst({
      where: {
        eventId,
        qrCode,
      },
      include: {
        user: { include: { profile: true } },
        payment: true,
        distance: true,
      },
    });

    if (!registration) {
      throw new NotFoundException('Inscrição não encontrada para este QR');
    }

    this.assertRegistrationEligibleForCheckIn(registration);

    return this.performCheckIn(registration);
  }

  async checkInManual(
    user: AuthenticatedUser,
    eventId: string,
    dto: CheckInManualDto,
  ) {
    await this.requireEventInOrganization(user, eventId);

    const name = dto.name?.trim();
    const bib = dto.bib?.trim();
    const cpf = dto.cpf?.trim();

    if (!name && !bib && !cpf) {
      throw new BadRequestException(
        'Informe nome, CPF ou número de peito para o check-in',
      );
    }

    let registration = null;

    if (bib) {
      registration = await this.prisma.registration.findFirst({
        where: {
          eventId,
          bib,
        },
        include: {
          user: { include: { profile: true } },
          payment: true,
          distance: true,
        },
      });
    } else if (name) {
      registration = await this.prisma.registration.findFirst({
        where: {
          eventId,
          user: {
            profile: {
              name: { contains: name, mode: 'insensitive' },
            },
          },
        },
        include: {
          user: { include: { profile: true } },
          payment: true,
          distance: true,
        },
      });
    } else if (cpf) {
      throw new BadRequestException(
        'Busca por CPF não disponível no cadastro atual',
      );
    }

    if (!registration) {
      throw new NotFoundException('Inscrição não encontrada');
    }

    this.assertRegistrationEligibleForCheckIn(registration);

    return this.performCheckIn(registration);
  }

  async listCampaigns(user: AuthenticatedUser, pagination: PaginationQueryDto) {
    const organizationId = await this.requireOrganizationId(user);
    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 20;

    const where: Prisma.CampaignWhereInput = { organizationId };

    const [total, rows] = await Promise.all([
      this.prisma.campaign.count({ where }),
      this.prisma.campaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((campaign) => this.toCampaignDto(campaign)),
      meta: this.buildPaginationMeta(page, limit, total),
    };
  }

  async createCampaign(user: AuthenticatedUser, dto: CreateCampaignDto) {
    const organizationId = await this.requireOrganizationId(user);

    if (dto.eventId) {
      await this.requireEventInOrganization(user, dto.eventId);
    }

    const scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
    const sendNow = !scheduledFor;

    const campaign = await this.prisma.campaign.create({
      data: {
        organizationId,
        eventId: dto.eventId ?? null,
        subject: dto.subject.trim(),
        body: dto.body.trim(),
        channel: dto.channel,
        audience: dto.audience.trim(),
        scheduledFor,
        sentAt: null,
        totalSent: 0,
        deliveryRate: null,
      },
    });

    if (sendNow) {
      return this.dispatchCampaign(campaign.id);
    }

    return this.toCampaignDto(campaign);
  }

  async processDueCampaigns(): Promise<number> {
    const due = await this.prisma.campaign.findMany({
      where: {
        sentAt: null,
        scheduledFor: { lte: new Date() },
      },
      select: { id: true },
      take: 25,
      orderBy: { scheduledFor: 'asc' },
    });

    for (const campaign of due) {
      await this.dispatchCampaign(campaign.id);
    }

    return due.length;
  }

  private async requireOrganizationId(user: AuthenticatedUser): Promise<string> {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    return membership.organizationId;
  }

  private async uniqueEventSlug(raw: string, excludeId?: string): Promise<string> {
    const base = this.slugify(raw);
    let candidate = base;
    let suffix = 2;

    for (let attempt = 0; attempt < OrganizerService.MAX_SLUG_ATTEMPTS; attempt += 1) {
      const found = await this.prisma.event.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!found || found.id === excludeId) {
        return candidate;
      }
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }

    throw new ConflictException('Não foi possível gerar um slug único para o evento');
  }

  private slugify(value: string): string {
    const slug = value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    return slug || 'evento';
  }

  private async replaceEventDistances(
    tx: Prisma.TransactionClient,
    eventId: string,
    incoming: NonNullable<UpdateOrganizerEventDto['distances']>,
  ) {
    const existing = await tx.eventDistance.findMany({
      where: { eventId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const free = new Map(existing.map((row) => [row.id, row]));
    const matched = new Map<number, string>();

    // 1) pelo id, 2) pelo rótulo, 3) pela posição quando sobra a mesma quantidade.
    incoming.forEach((item, index) => {
      if (item.id && free.has(item.id)) {
        matched.set(index, item.id);
        free.delete(item.id);
      }
    });
    incoming.forEach((item, index) => {
      if (matched.has(index)) return;
      const label = item.label.trim().toLowerCase();
      const hit = [...free.values()].find(
        (row) => row.label.trim().toLowerCase() === label,
      );
      if (hit) {
        matched.set(index, hit.id);
        free.delete(hit.id);
      }
    });
    const pending = incoming
      .map((_, index) => index)
      .filter((index) => !matched.has(index));
    if (pending.length === free.size) {
      const rest = [...free.keys()];
      pending.forEach((index, position) => {
        matched.set(index, rest[position]);
        free.delete(rest[position]);
      });
    }

    if (free.size > 0) {
      const inUse = await tx.registration.findFirst({
        where: {
          distanceId: { in: [...free.keys()] },
          status: { in: OCCUPYING_STATUSES },
        },
        select: { distance: { select: { label: true } } },
      });
      if (inUse) {
        throw new BadRequestException(
          `O percurso "${inUse.distance?.label ?? ''}" já tem inscrições e não pode ser removido`,
        );
      }
      await tx.eventDistance.deleteMany({ where: { id: { in: [...free.keys()] } } });
    }

    for (const [index, item] of incoming.entries()) {
      const data = {
        label: item.label.trim(),
        distanceKm: item.distanceKm ?? null,
        priceCents: item.priceCents,
        totalVacancies: item.totalVacancies ?? null,
      };
      const id = matched.get(index);
      if (id) {
        await tx.eventDistance.update({
          where: { id },
          data: {
            ...data,
            waypoints: item.waypoints ?? Prisma.DbNull,
            coordinates: item.coordinates ?? Prisma.DbNull,
          },
        });
      } else {
        await tx.eventDistance.create({
          data: {
            eventId,
            ...data,
            waypoints: item.waypoints ?? undefined,
            coordinates: item.coordinates ?? undefined,
          },
        });
      }
    }
  }

  private async replaceEventLots(
    tx: Prisma.TransactionClient,
    eventId: string,
    incoming: NonNullable<UpdateOrganizerEventDto['lots']>,
  ) {
    const existing = await tx.eventLot.findMany({ where: { eventId } });
    const free = new Map(existing.map((row) => [row.id, row]));
    const matched = new Map<number, string>();

    incoming.forEach((item, index) => {
      if (item.id && free.has(item.id)) {
        matched.set(index, item.id);
        free.delete(item.id);
      }
    });
    incoming.forEach((item, index) => {
      if (matched.has(index)) return;
      const hit = [...free.values()].find((row) => row.number === item.number);
      if (hit) {
        matched.set(index, hit.id);
        free.delete(hit.id);
      }
    });

    if (free.size > 0) {
      const inUse = await tx.registration.findFirst({
        where: {
          lotId: { in: [...free.keys()] },
          status: { in: OCCUPYING_STATUSES },
        },
        select: { lot: { select: { number: true } } },
      });
      if (inUse) {
        throw new BadRequestException(
          `O lote ${inUse.lot?.number ?? ''} já tem inscrições e não pode ser removido`,
        );
      }
      await tx.eventLot.deleteMany({ where: { id: { in: [...free.keys()] } } });
    }

    // Dois passos na numeração: (eventId, number) é único e os lotes podem trocar de ordem.
    const kept = [...matched.values()];
    for (const [position, id] of kept.entries()) {
      await tx.eventLot.update({
        where: { id },
        data: { number: -(position + 1) },
      });
    }

    for (const [index, item] of incoming.entries()) {
      const data = {
        number: item.number,
        name: item.name?.trim() || null,
        priceCents: item.priceCents,
        startsAt: item.startsAt ? new Date(item.startsAt) : null,
        endsAt: item.endsAt ? new Date(item.endsAt) : null,
        totalVacancies: item.totalVacancies ?? null,
      };
      const id = matched.get(index);
      if (id) {
        await tx.eventLot.update({
          where: { id },
          data: { ...data, ...(item.status ? { status: item.status } : {}) },
        });
      } else {
        await tx.eventLot.create({
          data: { eventId, ...data, status: item.status ?? LotStatus.SCHEDULED },
        });
      }
    }
  }

  private resolvePriceFromCents(dto: {
    lots?: Array<{ priceCents: number }> | null;
    distances?: Array<{ priceCents: number }> | null;
  }): number {
    const lotPrices = (dto.lots ?? []).map((lot) => lot.priceCents);
    if (lotPrices.length > 0) {
      return Math.min(...lotPrices);
    }
    const distancePrices = (dto.distances ?? []).map((distance) => distance.priceCents);
    if (distancePrices.length > 0) {
      return Math.min(...distancePrices);
    }
    return 0;
  }

  private clampCardInstallments(value?: number) {
    if (value == null || !Number.isFinite(value)) return 3;
    return Math.min(12, Math.max(1, Math.round(value)));
  }

  private async notifyEventCancelled(
    eventId: string,
    refundedRegistrationIds: string[],
  ) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { organization: { select: { name: true } } },
    });
    if (!event) return;

    if (refundedRegistrationIds.length === 0) return;

    // Só quem tinha pagamento confirmado: é para quem o reembolso foi aberto.
    const registrations = await this.prisma.registration.findMany({
      where: { eventId, id: { in: refundedRegistrationIds } },
      include: {
        user: { include: { profile: { select: { name: true } } } },
      },
    });

    const webUrl = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3001';
    const dateLong = new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'America/Sao_Paulo',
    }).format(event.startsAt);
    const dateShort = new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'short',
      timeZone: 'America/Sao_Paulo',
    }).format(event.startsAt);
    const cancelledAt = new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'long',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date());
    const local = [event.place, event.city, event.state].filter(Boolean).join(', ');

    for (const registration of registrations) {
      const to = registration.user.email;
      const valorReembolso = (registration.pricePaidCents / 100).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      });
      try {
        await this.emailService.sendByKey({
          key: 'event-cancelled',
          to,
          variables: {
            nome: registration.user.profile?.name ?? 'atleta',
            evento: event.title,
            data: dateLong,
            dataCurta: dateShort,
            dataCancelamento: cancelledAt,
            local,
            mensagemOrganizacao:
              'O organizador cancelou esta prova. O reembolso integral (com a taxa) é automático.',
            organizacao: event.organization.name,
            valorReembolso,
            hintReembolso:
              'valor integral — quando o organizador cancela, a taxa também volta',
            obsReembolso:
              'Volta pelo mesmo meio de pagamento em até 5 dias úteis. Você não precisa fazer nada — a gente avisa quando cair.',
            link: `${webUrl}/cancelamento`,
            linkEventos: `${webUrl}/eventos`,
            coverUrl: event.coverUrl ?? '',
          },
        });
      } catch (error) {
        this.logger.warn(
          `Falha ao enviar evento cancelado para ${to}: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      }
    }
  }

  private toOrganizerEventDto(event: {
    id: string;
    slug: string;
    title: string;
    description: string | null;
    modality: CreateOrganizerEventDto['modality'];
    status: EventStatus;
    visibility: EventVisibility;
    startsAt: Date;
    startTime: string | null;
    city: string;
    state: string;
    place: string | null;
    addressStart: string | null;
    addressEnd: string | null;
    coverUrl: string | null;
    registrationOpensAt: Date | null;
    registrationClosesAt: Date | null;
    rejectionReason: string | null;
    bibEnabled: boolean;
    bibMode: import('@prisma/client').BibAssignmentMode | null;
    bibStartNumber: number | null;
    priceFromCents: number;
    acceptPix: boolean;
    acceptCard: boolean;
    acceptBoleto: boolean;
    maxCardInstallments: number;
    createdAt: Date;
    updatedAt: Date;
    distances: Array<{
      id: string;
      label: string;
      distanceKm: number | null;
      priceCents: number;
      totalVacancies: number | null;
      waypoints: Prisma.JsonValue | null;
      coordinates: Prisma.JsonValue | null;
    }>;
    lots: Array<{
      id: string;
      number: number;
      name: string | null;
      priceCents: number;
      startsAt: Date | null;
      endsAt: Date | null;
      totalVacancies: number | null;
      soldCount: number;
      status: LotStatus;
    }>;
    _count: { registrations: number };
  }) {
    const totalVacancies = event.distances.reduce<number | null>((acc, distance) => {
      if (distance.totalVacancies == null) return acc;
      return (acc ?? 0) + distance.totalVacancies;
    }, null);

    return {
      id: event.id,
      slug: event.slug,
      title: event.title,
      description: event.description,
      modality: event.modality,
      status: event.status,
      visibility: event.visibility,
      startsAt: event.startsAt.toISOString(),
      startTime: event.startTime,
      city: event.city,
      state: event.state,
      place: event.place,
      addressStart: event.addressStart,
      addressEnd: event.addressEnd,
      coverUrl: event.coverUrl,
      registrationOpensAt: event.registrationOpensAt?.toISOString() ?? null,
      registrationClosesAt: event.registrationClosesAt?.toISOString() ?? null,
      rejectionReason: event.rejectionReason,
      bibEnabled: event.bibEnabled,
      bibMode: event.bibMode,
      bibStartNumber: event.bibStartNumber,
      priceFromCents: event.priceFromCents,
      acceptPix: event.acceptPix,
      acceptCard: event.acceptCard,
      acceptBoleto: event.acceptBoleto,
      maxCardInstallments: event.maxCardInstallments,
      registrationsCount: event._count.registrations,
      revenueCents: 0,
      totalVacancies,
      distances: event.distances.map((distance) => ({
        id: distance.id,
        label: distance.label,
        distanceKm: distance.distanceKm,
        priceCents: distance.priceCents,
        totalVacancies: distance.totalVacancies,
        waypoints: (distance.waypoints as Array<{
          km: number;
          name: string;
          lat: number;
          lng: number;
        }> | null) ?? null,
        coordinates: (distance.coordinates as Array<{
          lat: number;
          lng: number;
        }> | null) ?? null,
      })),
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
      createdAt: event.createdAt.toISOString(),
      updatedAt: event.updatedAt.toISOString(),
    };
  }

  private toKycStatusResponse(org: {
    kycStatus: KycStatus;
    verifiedAt: Date | null;
    kycRejectionReason: string | null;
    kycRejectedDocuments: Prisma.JsonValue | null;
    kycDocumentUrls: Prisma.JsonValue | null;
  }) {
    return {
      status: org.kycStatus,
      verifiedAt: org.verifiedAt?.toISOString() ?? null,
      rejectionReason: org.kycRejectionReason,
      rejectedDocuments: parseKycRejectedDocuments(org.kycRejectedDocuments),
      documents: parseKycDocuments(org.kycDocumentUrls),
    };
  }

  private normalizeIncomingDocuments(dto: SubmitKycDto): StoredKycDocument[] {
    if (dto.documents?.length) {
      return dto.documents
        .map((item) => {
          const type = item.type.trim();
          const url = item.url.trim();
          if (!type || !url) return null;
          return {
            type,
            url,
            fileName:
              item.fileName?.trim() ||
              url.split('/').pop()?.split('?')[0] ||
              `${type}.bin`,
          };
        })
        .filter((item): item is StoredKycDocument => item !== null);
    }

    if (!dto.documentUrls?.length) return [];

    return dto.documentUrls
      .map((raw, index) => {
        const value = raw.trim();
        if (!value) return null;

        if (value.startsWith('local://')) {
          const rest = value.slice('local://'.length);
          const slash = rest.indexOf('/');
          const type = slash >= 0 ? rest.slice(0, slash) : rest;
          const fileName = slash >= 0 ? rest.slice(slash + 1) : rest;
          const url =
            fileName.startsWith('http://') || fileName.startsWith('https://')
              ? fileName
              : value;
          return {
            type: type || KYC_DOC_ORDER[index] || `doc-${index + 1}`,
            fileName:
              url === value
                ? fileName
                : url.split('/').pop()?.split('?')[0] || fileName,
            url,
          };
        }

        return {
          type: KYC_DOC_ORDER[index] || `doc-${index + 1}`,
          fileName: value.split('/').pop()?.split('?')[0] || `documento-${index + 1}`,
          url: value,
        };
      })
      .filter((item): item is StoredKycDocument => item !== null);
  }

  private toStoredDocuments(raw: Prisma.JsonValue | null): StoredKycDocument[] {
    return parseKycDocuments(raw)
      .filter((item) => Boolean(item.url) || Boolean(item.fileName))
      .map((item) => ({
        type: item.type,
        fileName: item.fileName,
        url:
          item.url ||
          (item.fileName.startsWith('http')
            ? item.fileName
            : `local://${item.type}/${item.fileName}`),
      }));
  }

  private orderStoredDocuments(docs: StoredKycDocument[]): StoredKycDocument[] {
    const order = new Map(
      KYC_DOC_ORDER.map((type, index) => [type, index] as const),
    );
    return [...docs].sort((a, b) => {
      const ai = order.get(a.type as (typeof KYC_DOC_ORDER)[number]) ?? 99;
      const bi = order.get(b.type as (typeof KYC_DOC_ORDER)[number]) ?? 99;
      return ai - bi;
    });
  }

  private async requireOrganization(user: AuthenticatedUser) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership || membership.organization.deletedAt) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    return membership.organization;
  }

  private async requireEventInOrganization(
    user: AuthenticatedUser,
    eventId: string,
  ) {
    const organizationId = await this.requireOrganizationId(user);
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, organizationId, deletedAt: null },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }

    return event;
  }

  private buildPaginationMeta(page: number, limit: number, total: number) {
    return {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private deltaPercent(current: number, previous: number): number {
    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }
    return Math.round(((current - previous) / previous) * 1000) / 10;
  }

  private async computeConversionRate(
    organizationId: string,
    from: Date,
    to: Date,
  ): Promise<number> {
    const periodFilter: Prisma.RegistrationWhereInput = {
      event: { organizationId, deletedAt: null },
      createdAt: { gte: from, lt: to },
    };

    const [confirmed, total] = await Promise.all([
      this.prisma.registration.count({
        where: {
          ...periodFilter,
          status: RegistrationStatus.CONFIRMED,
        },
      }),
      this.prisma.registration.count({
        where: {
          ...periodFilter,
          status: { not: RegistrationStatus.CANCELLED },
        },
      }),
    ]);

    if (total === 0) return 0;
    return Math.round((confirmed / total) * 10000) / 10000;
  }

  private escapeCsvValue(value: string): string {
    if (/[",\n\r]/.test(value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  private toOrganizationDto(org: {
    id: string;
    name: string;
    cnpj: string;
    email: string;
    phone: string | null;
    site: string | null;
    description: string | null;
    logoUrl: string | null;
    kycStatus: KycStatus;
    verifiedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: org.id,
      name: org.name,
      cnpj: org.cnpj,
      email: org.email,
      phone: org.phone,
      site: org.site,
      description: org.description,
      logoUrl: org.logoUrl,
      kycStatus: org.kycStatus,
      verifiedAt: org.verifiedAt?.toISOString() ?? null,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    };
  }

  private toOrgMemberDto(member: {
    id: string;
    userId: string;
    role: OrgMemberRole;
    createdAt: Date;
    user: {
      email: string;
      profile: { name: string; avatarUrl: string | null } | null;
    };
  }) {
    return {
      id: member.id,
      userId: member.userId,
      name: member.user.profile?.name ?? member.user.email,
      email: member.user.email,
      role: member.role,
      avatarUrl: member.user.profile?.avatarUrl ?? null,
      createdAt: member.createdAt.toISOString(),
    };
  }

  private toBankAccountDto(account: {
    id: string;
    bankName: string;
    agency: string;
    accountNumber: string;
    accountDigit: string | null;
    holderName: string;
    holderDocument: string;
  }) {
    return {
      id: account.id,
      bankName: account.bankName,
      agency: account.agency,
      accountNumber: account.accountNumber,
      accountDigit: account.accountDigit,
      holderName: account.holderName,
      holderDocument: account.holderDocument,
    };
  }

  private toCouponDto(coupon: {
    id: string;
    code: string;
    type: CreateCouponDto['type'];
    value: number;
    eventId: string | null;
    maxUses: number | null;
    usedCount: number;
    startsAt: Date | null;
    expiresAt: Date | null;
    active: boolean;
    createdAt: Date;
    event?: { title: string } | null;
  }) {
    return {
      id: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      eventId: coupon.eventId,
      eventTitle: coupon.event?.title ?? null,
      maxUses: coupon.maxUses,
      usedCount: coupon.usedCount,
      startsAt: coupon.startsAt?.toISOString() ?? null,
      expiresAt: coupon.expiresAt?.toISOString() ?? null,
      active: coupon.active,
      createdAt: coupon.createdAt.toISOString(),
    };
  }

  private toCampaignDto(campaign: {
    id: string;
    subject: string;
    body: string;
    channel: CreateCampaignDto['channel'];
    audience: string;
    eventId: string | null;
    scheduledFor: Date | null;
    sentAt: Date | null;
    totalSent: number;
    deliveryRate: number | null;
    createdAt: Date;
  }) {
    return {
      id: campaign.id,
      subject: campaign.subject,
      body: campaign.body,
      channel: campaign.channel,
      audience: campaign.audience,
      eventId: campaign.eventId,
      scheduledFor: campaign.scheduledFor?.toISOString() ?? null,
      sentAt: campaign.sentAt?.toISOString() ?? null,
      totalSent: campaign.totalSent,
      deliveryRate: campaign.deliveryRate,
      createdAt: campaign.createdAt.toISOString(),
    };
  }

  private toOrganizerRegistrationRow(row: {
    id: string;
    eventId: string;
    status: RegistrationStatus;
    bib: string | null;
    qrCode: string;
    pricePaidCents: number;
    checkedInAt: Date | null;
    createdAt: Date;
    user: {
      email: string;
      profile: { name: string } | null;
    };
    distance: { label: string } | null;
    lot: { number: number } | null;
    payment: { status: PaymentStatus } | null;
  }) {
    return {
      id: row.id,
      eventId: row.eventId,
      name: row.user.profile?.name ?? row.user.email,
      email: row.user.email,
      cpf: null as string | null,
      distanceLabel: row.distance?.label ?? null,
      lotNumber: row.lot?.number ?? null,
      registrationStatus: row.status,
      paymentStatus: row.payment?.status ?? null,
      checkedIn: row.checkedInAt != null,
      bib: row.bib,
      qrCode: row.qrCode,
      amountPaidCents: row.pricePaidCents,
      registeredAt: row.createdAt.toISOString(),
    };
  }

  private assertRegistrationEligibleForCheckIn(registration: {
    status: RegistrationStatus;
    payment: { status: PaymentStatus } | null;
  }) {
    if (registration.status === RegistrationStatus.CANCELLED) {
      throw new BadRequestException(
        'Não é possível fazer check-in de inscrição cancelada',
      );
    }

    if (registration.payment?.status === PaymentStatus.REFUNDED) {
      throw new BadRequestException(
        'Não é possível fazer check-in de inscrição estornada',
      );
    }

    if (registration.payment?.status !== PaymentStatus.PAID) {
      throw new BadRequestException(
        'Check-in disponível apenas para inscrições com pagamento confirmado',
      );
    }

    if (
      registration.status !== RegistrationStatus.CONFIRMED &&
      registration.status !== RegistrationStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Inscrição não está elegível para check-in',
      );
    }
  }

  private async performCheckIn(registration: {
    id: string;
    bib: string | null;
    checkedInAt: Date | null;
    user: {
      profile: { name: string; avatarUrl: string | null } | null;
      email: string;
    };
    distance: { label: string } | null;
  }) {
    const athleteName =
      registration.user.profile?.name ?? registration.user.email;
    const distanceLabel = registration.distance?.label ?? null;
    const avatarUrl = registration.user.profile?.avatarUrl ?? null;

    if (registration.checkedInAt) {
      return {
        success: true,
        registrationId: registration.id,
        athleteName,
        bib: registration.bib,
        distanceLabel,
        avatarUrl,
        checkedInAt: registration.checkedInAt.toISOString(),
        message: 'Atleta já realizou check-in',
      };
    }

    const checkedInAt = new Date();
    await this.prisma.registration.update({
      where: { id: registration.id },
      data: { checkedInAt },
    });

    return {
      success: true,
      registrationId: registration.id,
      athleteName,
      bib: registration.bib,
      distanceLabel,
      avatarUrl,
      checkedInAt: checkedInAt.toISOString(),
      message: null,
    };
  }

  private buildCampaignAudienceWhere(
    organizationId: string,
    audience: string,
    eventId?: string | null,
  ): Prisma.RegistrationWhereInput {
    const segment = audience.trim().toLowerCase();
    const eventFilter: Prisma.RegistrationWhereInput = eventId
      ? { eventId }
      : { event: { organizationId, deletedAt: null } };

    switch (segment) {
      case 'confirmed':
        return {
          ...eventFilter,
          status: RegistrationStatus.CONFIRMED,
        };
      case 'pending':
        return {
          ...eventFilter,
          status: RegistrationStatus.PENDING_PAYMENT,
        };
      case 'checked_in':
        return {
          ...eventFilter,
          checkedInAt: { not: null },
        };
      case 'all':
      default:
        return eventFilter;
    }
  }

  private async resolveCampaignRecipients(
    organizationId: string,
    audience: string,
    eventId?: string | null,
  ): Promise<string[]> {
    const rows = await this.prisma.registration.findMany({
      where: this.buildCampaignAudienceWhere(organizationId, audience, eventId),
      select: {
        userId: true,
        user: { select: { email: true } },
      },
      take: OrganizerService.MAX_CAMPAIGN_RECIPIENTS,
      distinct: ['userId'],
      orderBy: { createdAt: 'asc' },
    });

    return [
      ...new Set(
        rows
          .map((row) => row.user.email.trim().toLowerCase())
          .filter((email) => email.length > 0),
      ),
    ];
  }

  private async dispatchCampaign(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
    });

    if (!campaign) {
      throw new NotFoundException('Campanha não encontrada');
    }

    if (campaign.sentAt) {
      return this.toCampaignDto(campaign);
    }

    const recipients = await this.resolveCampaignRecipients(
      campaign.organizationId,
      campaign.audience,
      campaign.eventId,
    );

    let sent = 0;

    if (campaign.channel === CampaignChannel.EMAIL) {
      const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;white-space:pre-wrap">${campaign.body}</div>`;

      for (const to of recipients) {
        try {
          await this.emailService.sendRaw({
            to,
            subject: campaign.subject,
            html,
            templateKey: 'organizer.campaign',
          });
          sent += 1;
        } catch (error) {
          this.logger.warn(
            `Falha ao enviar campanha ${campaignId} para ${to}: ${
              error instanceof Error ? error.message : 'erro desconhecido'
            }`,
          );
        }
      }
    } else {
      this.logger.warn(
        `Canal PUSH sem provedor — campanha ${campaignId} finalizada sem entrega real`,
      );
    }

    const updated = await this.prisma.campaign.update({
      where: { id: campaignId },
      data: {
        sentAt: new Date(),
        totalSent: sent,
        deliveryRate:
          recipients.length > 0 ? Number((sent / recipients.length).toFixed(4)) : null,
      },
    });

    return this.toCampaignDto(updated);
  }
}
