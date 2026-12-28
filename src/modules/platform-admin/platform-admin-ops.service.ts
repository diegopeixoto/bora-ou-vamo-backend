import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DisputeStatus,
  EventStatus,
  KycStatus,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  Role,
  SupportTicketStatus,
  SystemLogLevel,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PayoutsService } from '../payouts/payouts.service';
import { SystemLogsService } from '../system-logs/system-logs.service';
import {
  FinanceGroupBy,
  FinanceQueryDto,
  ListOrganizersQueryDto,
  OrganizerListStatusFilter,
  SearchQueryDto,
  SetFeeDto,
  SuspendOrganizerDto,
  UpdateDisputeDto,
  UpdateSettingsDto,
  UpdateSupportDto,
} from './dto/platform-admin-ops.dto';

type OpsListQuery = {
  page?: number;
  limit?: number;
  status?: string;
  q?: string;
};

type OrgMetrics = {
  eventCount: number;
  registrationCount: number;
  gmvCents: number;
  feeCents: number;
};

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

@Injectable()
export class PlatformAdminOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly systemLogs: SystemLogsService,
    private readonly payoutsService: PayoutsService,
  ) {}

  async getOverview() {
    const now = new Date();
    const monthStart = this.startOfMonth(now);
    const nextMonthStart = this.addMonths(monthStart, 1);
    const prevMonthStart = this.addMonths(monthStart, -1);
    const revenueSince = this.addMonths(monthStart, -11);

    const [
      currentPaid,
      previousPaid,
      activeOrganizers,
      publishedEvents,
      kycQueueTotal,
      kycQueueRows,
      feePayments,
      recentLogs,
    ] = await Promise.all([
      this.prisma.payment.aggregate({
        where: this.paidInRange(monthStart, nextMonthStart),
        _sum: { amountCents: true, feeCents: true },
      }),
      this.prisma.payment.aggregate({
        where: this.paidInRange(prevMonthStart, monthStart),
        _sum: { amountCents: true, feeCents: true },
      }),
      this.prisma.organization.count({
        where: {
          deletedAt: null,
          kycStatus: KycStatus.APPROVED,
          suspendedAt: null,
        },
      }),
      this.prisma.event.count({
        where: { deletedAt: null, status: EventStatus.PUBLISHED },
      }),
      this.prisma.organization.count({
        where: { deletedAt: null, kycStatus: KycStatus.IN_REVIEW },
      }),
      this.prisma.organization.findMany({
        where: { deletedAt: null, kycStatus: KycStatus.IN_REVIEW },
        orderBy: { kycSubmittedAt: 'asc' },
        take: 4,
        select: {
          id: true,
          name: true,
          cnpj: true,
          kycSubmittedAt: true,
        },
      }),
      this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          registration: { paidAt: { gte: revenueSince } },
        },
        select: {
          feeCents: true,
          registration: { select: { paidAt: true } },
        },
      }),
      this.prisma.systemLog.findMany({
        where: { category: 'audit' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const gmvCents = currentPaid._sum.amountCents ?? 0;
    const feeRevenueCents = currentPaid._sum.feeCents ?? 0;
    const prevGmv = previousPaid._sum.amountCents ?? 0;
    const prevFee = previousPaid._sum.feeCents ?? 0;

    const revenueByMonth = this.buildRevenueByMonth(
      feePayments,
      revenueSince,
    );

    return {
      periodLabel: this.formatPeriodLabel(now),
      kpis: {
        gmvCents,
        feeRevenueCents,
        activeOrganizers,
        publishedEvents,
        gmvDeltaPct: this.deltaPercent(gmvCents, prevGmv),
        feeDeltaPct: this.deltaPercent(feeRevenueCents, prevFee),
      },
      revenueByMonth,
      kycQueue: kycQueueRows.map((org) => {
        const wait = this.waitFrom(org.kycSubmittedAt);
        return {
          organizationId: org.id,
          name: org.name,
          docType: this.docTypeFromCnpj(org.cnpj),
          waitLabel: wait.label,
          waitTone: wait.tone,
        };
      }),
      kycQueueTotal,
      recentActions: recentLogs.map((log) => ({
        when: this.formatRelative(log.createdAt),
        who: log.actorEmail ?? 'Sistema',
        action: log.action ?? log.message,
        target: this.extractLogTarget(log),
        origin: log.ip ?? 'automático',
      })),
    };
  }

  async listOrganizers(query: ListOrganizersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.organizerWhere(query.status, query.q);

    const [total, rows] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const metrics = await this.metricsForOrganizations(rows.map((row) => row.id));

    return {
      data: rows.map((org) => {
        const m = metrics.get(org.id) ?? {
          eventCount: 0,
          registrationCount: 0,
          gmvCents: 0,
          feeCents: 0,
        };
        return {
          id: org.id,
          name: org.name,
          document: org.cnpj,
          email: org.email,
          kycStatus: org.kycStatus,
          status: this.mapOrganizerStatus(org),
          suspendedAt: org.suspendedAt?.toISOString() ?? null,
          suspendReason: org.suspendReason,
          platformFeePercent: Number(org.platformFeePercent),
          eventCount: m.eventCount,
          registrationCount: m.registrationCount,
          gmvCents: m.gmvCents,
          feeCents: m.feeCents,
          createdAt: org.createdAt.toISOString(),
        };
      }),
      meta: this.meta(page, limit, total),
    };
  }

  async getOrganizer(id: string) {
    const org = await this.prisma.organization.findFirst({
      where: { id, deletedAt: null },
      include: { bankAccount: true },
    });

    if (!org) {
      throw new NotFoundException('Organização não encontrada');
    }

    const metrics = await this.metricsForOrganizations([org.id]);
    const m = metrics.get(org.id) ?? {
      eventCount: 0,
      registrationCount: 0,
      gmvCents: 0,
      feeCents: 0,
    };

    return {
      id: org.id,
      name: org.name,
      document: org.cnpj,
      email: org.email,
      phone: org.phone,
      site: org.site,
      description: org.description,
      logoUrl: org.logoUrl,
      kycStatus: org.kycStatus,
      status: this.mapOrganizerStatus(org),
      suspendedAt: org.suspendedAt?.toISOString() ?? null,
      suspendReason: org.suspendReason,
      verifiedAt: org.verifiedAt?.toISOString() ?? null,
      platformFeePercent: Number(org.platformFeePercent),
      eventCount: m.eventCount,
      registrationCount: m.registrationCount,
      gmvCents: m.gmvCents,
      feeCents: m.feeCents,
      bankAccount: org.bankAccount
        ? {
            bankName: org.bankAccount.bankName,
            agency: org.bankAccount.agency,
            accountNumber: org.bankAccount.accountNumber,
            accountDigit: org.bankAccount.accountDigit,
            holderName: org.bankAccount.holderName,
            holderDocument: org.bankAccount.holderDocument,
          }
        : null,
      createdAt: org.createdAt.toISOString(),
    };
  }

  async suspendOrganizer(
    id: string,
    dto: SuspendOrganizerDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const org = await this.requireOrganization(id);

    if (org.suspendedAt) {
      throw new BadRequestException('Organização já está suspensa');
    }

    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        suspendedAt: new Date(),
        suspendReason: dto.reason.trim(),
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'SUSPENDEU_ORGANIZADOR',
      message: `Organizador suspenso: ${org.name}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Organization',
      resourceId: id,
      metadata: {
        organizationName: org.name,
        reason: dto.reason.trim(),
      },
    });

    return {
      id: updated.id,
      status: this.mapOrganizerStatus(updated),
      suspendedAt: updated.suspendedAt?.toISOString() ?? null,
      suspendReason: updated.suspendReason,
    };
  }

  async unsuspendOrganizer(
    id: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const org = await this.requireOrganization(id);

    if (!org.suspendedAt) {
      throw new BadRequestException('Organização não está suspensa');
    }

    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        suspendedAt: null,
        suspendReason: null,
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'REATIVOU_ORGANIZADOR',
      message: `Organizador reativado: ${org.name}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Organization',
      resourceId: id,
      metadata: { organizationName: org.name },
    });

    return {
      id: updated.id,
      status: this.mapOrganizerStatus(updated),
      suspendedAt: null,
      suspendReason: null,
    };
  }

  async setOrganizerFee(
    id: string,
    dto: SetFeeDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const org = await this.requireOrganization(id);
    const previous = Number(org.platformFeePercent);
    const percent = dto.percent;

    if (percent < 0 || percent > 100) {
      throw new BadRequestException('Taxa deve estar entre 0 e 100');
    }

    const updated = await this.prisma.organization.update({
      where: { id },
      data: { platformFeePercent: new Prisma.Decimal(percent) },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'MUDOU_TAXA',
      message: `Taxa alterada: ${org.name} (${previous}% → ${percent}%)`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Organization',
      resourceId: id,
      metadata: {
        organizationName: org.name,
        previousPercent: previous,
        percent,
      },
    });

    return {
      id: updated.id,
      platformFeePercent: Number(updated.platformFeePercent),
    };
  }

  async listEvents(query: OpsListQuery) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 20;
    const where: Prisma.EventWhereInput = { deletedAt: null };

    if (query.status) {
      where.status = query.status as EventStatus;
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
        { organization: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        orderBy: { startsAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          organization: { select: { id: true, name: true } },
          _count: { select: { registrations: true } },
        },
      }),
    ]);

    const eventIds = rows.map((row) => row.id);
    const gmvByEvent = await this.gmvByEventIds(eventIds);

    return {
      data: rows.map((event) => ({
        id: event.id,
        title: event.title,
        status: event.status,
        city: event.city,
        state: event.state,
        startsAt: event.startsAt.toISOString(),
        organizationId: event.organization.id,
        organizationName: event.organization.name,
        registrationCount: event._count.registrations,
        gmvCents: gmvByEvent.get(event.id) ?? 0,
        rejectionReason: event.rejectionReason,
      })),
      meta: this.meta(page, limit, total),
    };
  }

  async getEvent(id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, deletedAt: null },
      include: {
        organization: {
          select: { id: true, name: true, email: true, cnpj: true },
        },
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
        route: true,
        payouts: { orderBy: { scheduledFor: 'asc' } },
        checkout: {
          select: {
            publicToken: true,
            active: true,
            publishedVersionId: true,
          },
        },
        _count: { select: { registrations: true } },
      },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }

    const gmvByEvent = await this.gmvByEventIds([event.id]);
    const feeByEvent = await this.feeByEventIds([event.id]);
    const waypointCount = (value: Prisma.JsonValue | null) =>
      Array.isArray(value) ? value.length : 0;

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
      latitude: event.latitude,
      longitude: event.longitude,
      coverUrl: event.coverUrl,
      priceFromCents: event.priceFromCents,
      registrationOpensAt: event.registrationOpensAt?.toISOString() ?? null,
      registrationClosesAt: event.registrationClosesAt?.toISOString() ?? null,
      passFeeToAthlete: event.passFeeToAthlete,
      allowCoupons: event.allowCoupons,
      allowTransfer: event.allowTransfer,
      acceptPix: event.acceptPix,
      acceptCard: event.acceptCard,
      acceptBoleto: event.acceptBoleto,
      maxCardInstallments: event.maxCardInstallments,
      rejectionReason: event.rejectionReason,
      bibEnabled: event.bibEnabled,
      bibMode: event.bibMode,
      bibStartNumber: event.bibStartNumber,
      bibNextNumber: event.bibNextNumber,
      organizationId: event.organization.id,
      organizationName: event.organization.name,
      organizationEmail: event.organization.email,
      organizationDocument: event.organization.cnpj,
      registrationCount: event._count.registrations,
      gmvCents: gmvByEvent.get(event.id) ?? 0,
      feeCents: feeByEvent.get(event.id) ?? 0,
      distances: event.distances.map((distance) => ({
        id: distance.id,
        label: distance.label,
        distanceKm: distance.distanceKm,
        priceCents: distance.priceCents,
        totalVacancies: distance.totalVacancies,
        waypointCount: waypointCount(distance.waypoints),
        hasCoordinates: waypointCount(distance.coordinates) > 0,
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
      route: event.route
        ? {
            distanceLabel: event.route.distanceLabel,
            elevationGain: event.route.elevationGain,
            eta: event.route.eta,
            startLabel: event.route.startLabel,
            endLabel: event.route.endLabel,
            gpxUrl: event.route.gpxUrl,
          }
        : null,
      // Resumo dos lotes de repasse do evento (um lote por data).
      payout: this.summarizePayouts(event.payouts),
      payouts: event.payouts.map((payout) => ({
        id: payout.id,
        status: payout.status,
        grossCents: payout.grossCents,
        feesCents: payout.feesCents,
        deductionsCents: payout.deductionsCents,
        netCents: payout.netCents,
        scheduledFor: payout.scheduledFor?.toISOString() ?? null,
        paidAt: payout.paidAt?.toISOString() ?? null,
        blockedReason: payout.blockedReason,
      })),
      checkout: event.checkout
        ? {
            publicToken: event.checkout.publicToken,
            active: event.checkout.active,
            publishedVersionId: event.checkout.publishedVersionId,
          }
        : null,
      createdAt: event.createdAt.toISOString(),
      updatedAt: event.updatedAt.toISOString(),
    };
  }

  async approveEvent(
    eventId: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      include: { organization: { select: { id: true, name: true } } },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (event.status !== EventStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Somente eventos aguardando aprovação podem ser aprovados',
      );
    }

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: { status: EventStatus.PUBLISHED, rejectionReason: null },
      include: {
        organization: { select: { id: true, name: true } },
        _count: { select: { registrations: true } },
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'EVENT_APPROVE',
      message: `Evento aprovado: ${updated.title}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Event',
      resourceId: updated.id,
      metadata: {
        organizationId: updated.organization.id,
        organizationName: updated.organization.name,
        previousStatus: EventStatus.PENDING_APPROVAL,
        status: EventStatus.PUBLISHED,
      },
    });

    return {
      id: updated.id,
      title: updated.title,
      status: updated.status,
      city: updated.city,
      state: updated.state,
      startsAt: updated.startsAt.toISOString(),
      organizationId: updated.organization.id,
      organizationName: updated.organization.name,
      registrationCount: updated._count.registrations,
    };
  }

  async rejectEvent(
    eventId: string,
    reason: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      throw new BadRequestException(
        'Informe o motivo da rejeição (mínimo 5 caracteres)',
      );
    }

    const event = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      include: { organization: { select: { id: true, name: true } } },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (event.status !== EventStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Somente eventos aguardando aprovação podem ser rejeitados',
      );
    }

    const updated = await this.prisma.event.update({
      where: { id: eventId },
      data: {
        status: EventStatus.DRAFT,
        rejectionReason: trimmedReason,
      },
      include: {
        organization: { select: { id: true, name: true } },
        _count: { select: { registrations: true } },
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'EVENT_REJECT',
      message: `Evento rejeitado: ${updated.title}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Event',
      resourceId: updated.id,
      metadata: {
        organizationId: updated.organization.id,
        organizationName: updated.organization.name,
        previousStatus: EventStatus.PENDING_APPROVAL,
        status: EventStatus.DRAFT,
        reason: trimmedReason,
      },
    });

    return {
      id: updated.id,
      title: updated.title,
      status: updated.status,
      city: updated.city,
      state: updated.state,
      startsAt: updated.startsAt.toISOString(),
      organizationId: updated.organization.id,
      organizationName: updated.organization.name,
      registrationCount: updated._count.registrations,
      rejectionReason: updated.rejectionReason,
    };
  }

  async listRegistrations(query: OpsListQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.RegistrationWhereInput = {};

    if (query.status) {
      where.status = query.status as Prisma.EnumRegistrationStatusFilter;
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { qrCode: { contains: q, mode: 'insensitive' } },
        { bib: { contains: q, mode: 'insensitive' } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
        { user: { profile: { name: { contains: q, mode: 'insensitive' } } } },
        { event: { title: { contains: q, mode: 'insensitive' } } },
        {
          event: {
            organization: { name: { contains: q, mode: 'insensitive' } },
          },
        },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.registration.count({ where }),
      this.prisma.registration.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          payment: true,
          user: { include: { profile: true } },
          event: {
            include: {
              organization: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    return {
      data: rows.map((reg) => ({
        id: reg.id,
        status: reg.status,
        qrCode: reg.qrCode,
        bib: reg.bib,
        pricePaidCents: reg.pricePaidCents,
        paidAt: reg.paidAt?.toISOString() ?? null,
        createdAt: reg.createdAt.toISOString(),
        payment: reg.payment
          ? {
              id: reg.payment.id,
              status: reg.payment.status,
              method: reg.payment.method,
              amountCents: reg.payment.amountCents,
              feeCents: reg.payment.feeCents,
            }
          : null,
        athlete: {
          id: reg.user.id,
          name: reg.user.profile?.name ?? '',
          email: reg.user.email,
        },
        event: {
          id: reg.event.id,
          title: reg.event.title,
        },
        organization: {
          id: reg.event.organization.id,
          name: reg.event.organization.name,
        },
      })),
      meta: this.meta(page, limit, total),
    };
  }

  async listFinance(query: FinanceQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const groupBy = query.groupBy;

    if (groupBy === FinanceGroupBy.ORGANIZATION) {
      const where: Prisma.OrganizationWhereInput = { deletedAt: null };
      const [total, orgs] = await Promise.all([
        this.prisma.organization.count({ where }),
        this.prisma.organization.findMany({
          where,
          orderBy: { name: 'asc' },
          skip: (page - 1) * limit,
          take: limit,
          select: { id: true, name: true },
        }),
      ]);

      const ids = orgs.map((org) => org.id);
      const [metrics, payouts, disputes] = await Promise.all([
        this.metricsForOrganizations(ids),
        this.payoutTotalsByOrganization(ids),
        this.disputeTotalsByOrganization(ids),
      ]);

      return {
        data: orgs.map((org) => {
          const m = metrics.get(org.id);
          return {
            id: org.id,
            name: org.name,
            gmvCents: m?.gmvCents ?? 0,
            feeCents: m?.feeCents ?? 0,
            payoutsCents: payouts.get(org.id) ?? 0,
            disputesCents: disputes.get(org.id) ?? 0,
          };
        }),
        meta: this.meta(page, limit, total),
      };
    }

    const where: Prisma.EventWhereInput = { deletedAt: null };
    const [total, events] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        orderBy: { startsAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          title: true,
          organizationId: true,
        },
      }),
    ]);

    const eventIds = events.map((event) => event.id);
    const [gmvMap, feeMap, payouts, disputes] = await Promise.all([
      this.gmvByEventIds(eventIds),
      this.feeByEventIds(eventIds),
      this.payoutTotalsByEvent(eventIds),
      this.disputeTotalsByEvent(eventIds),
    ]);

    return {
      data: events.map((event) => ({
        id: event.id,
        name: event.title,
        organizationId: event.organizationId,
        gmvCents: gmvMap.get(event.id) ?? 0,
        feeCents: feeMap.get(event.id) ?? 0,
        payoutsCents: payouts.get(event.id) ?? 0,
        disputesCents: disputes.get(event.id) ?? 0,
      })),
      meta: this.meta(page, limit, total),
    };
  }

  private summarizePayouts(
    payouts: Array<{
      status: PayoutStatus;
      grossCents: number;
      feesCents: number;
      netCents: number;
      scheduledFor: Date | null;
      paidAt: Date | null;
      blockedReason: string | null;
    }>,
  ) {
    if (payouts.length === 0) return null;
    const open = payouts.filter((p) => p.status !== PayoutStatus.PAID);
    const blocked = payouts.find((p) => p.status === PayoutStatus.BLOCKED);
    const lastPaid = payouts
      .map((p) => p.paidAt)
      .filter((d): d is Date => d != null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    return {
      status: blocked
        ? PayoutStatus.BLOCKED
        : open.length > 0
          ? PayoutStatus.SCHEDULED
          : PayoutStatus.PAID,
      grossCents: payouts.reduce((sum, p) => sum + p.grossCents, 0),
      feesCents: payouts.reduce((sum, p) => sum + p.feesCents, 0),
      netCents: payouts.reduce((sum, p) => sum + p.netCents, 0),
      // Próximo lote a liberar.
      scheduledFor: open[0]?.scheduledFor?.toISOString() ?? null,
      paidAt: lastPaid?.toISOString() ?? null,
      blockedReason: blocked?.blockedReason ?? null,
    };
  }

  async listPayouts(query: OpsListQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.EventPayoutWhereInput = {};

    if (query.status) {
      where.status = query.status as PayoutStatus;
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { event: { title: { contains: q, mode: 'insensitive' } } },
        { organization: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.eventPayout.count({ where }),
      this.prisma.eventPayout.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          organization: { select: { id: true, name: true } },
          event: { select: { id: true, title: true } },
        },
      }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        status: row.status,
        grossCents: row.grossCents,
        feesCents: row.feesCents,
        deductionsCents: row.deductionsCents,
        paidCount: row.paidCount,
        netCents: row.netCents,
        scheduledFor: row.scheduledFor?.toISOString() ?? null,
        paidAt: row.paidAt?.toISOString() ?? null,
        blockedReason: row.blockedReason,
        organization: row.organization,
        event: row.event,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: this.meta(page, limit, total),
    };
  }

  async releasePayout(
    id: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const payout = await this.prisma.eventPayout.findUnique({
      where: { id },
      include: {
        organization: { select: { name: true } },
        event: { select: { title: true } },
      },
    });

    if (!payout) {
      throw new NotFoundException('Repasse não encontrado');
    }

    if (payout.status === PayoutStatus.PAID) {
      throw new BadRequestException('Repasse já liberado');
    }

    // Recalcula com os pagamentos de agora e confere prazo, reembolsos em
    // aberto, verificação e conta do organizador.
    const fresh = await this.payoutsService.assertReleasable(id);

    const released = await this.prisma.eventPayout.updateMany({
      where: { id, status: { not: PayoutStatus.PAID } },
      data: {
        status: PayoutStatus.PAID,
        paidAt: new Date(),
        blockedReason: null,
      },
    });
    if (released.count === 0) {
      throw new BadRequestException('Repasse já liberado');
    }
    const updated = await this.prisma.eventPayout.findUniqueOrThrow({
      where: { id },
    });
    void this.payoutsService.notifyReleased(id);

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'REPASSE_LIBERADO',
      message: `Repasse liberado: ${payout.event.title}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'EventPayout',
      resourceId: id,
      metadata: {
        organizationName: payout.organization.name,
        eventTitle: payout.event.title,
        netCents: fresh.netCents,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      paidAt: updated.paidAt?.toISOString() ?? null,
    };
  }

  async blockPayout(
    id: string,
    reason: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      throw new BadRequestException('Motivo deve ter ao menos 5 caracteres');
    }

    const payout = await this.prisma.eventPayout.findUnique({
      where: { id },
      include: {
        organization: { select: { name: true } },
        event: { select: { title: true } },
      },
    });

    if (!payout) {
      throw new NotFoundException('Repasse não encontrado');
    }

    const updated = await this.prisma.eventPayout.update({
      where: { id },
      data: {
        status: PayoutStatus.BLOCKED,
        blockedReason: trimmed,
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.WARN,
      category: 'audit',
      action: 'REPASSE_BLOQUEADO',
      message: `Repasse bloqueado: ${payout.event.title}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'EventPayout',
      resourceId: id,
      metadata: {
        organizationName: payout.organization.name,
        eventTitle: payout.event.title,
        reason: trimmed,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      blockedReason: updated.blockedReason,
    };
  }

  async listDisputes(query: OpsListQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.DisputeWhereInput = {};

    if (query.status) {
      where.status = query.status as DisputeStatus;
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { orderCode: { contains: q, mode: 'insensitive' } },
        { athleteName: { contains: q, mode: 'insensitive' } },
        { eventTitle: { contains: q, mode: 'insensitive' } },
        { reason: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.dispute.count({ where }),
      this.prisma.dispute.findMany({
        where,
        orderBy: { openedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        orderCode: row.orderCode,
        athleteName: row.athleteName,
        eventTitle: row.eventTitle,
        reason: row.reason,
        amountCents: row.amountCents,
        status: row.status,
        resolutionNote: row.resolutionNote,
        openedAt: row.openedAt.toISOString(),
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
        organizationId: row.organizationId,
      })),
      meta: this.meta(page, limit, total),
    };
  }

  async updateDisputeStatus(
    id: string,
    dto: UpdateDisputeDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id } });

    if (!dispute) {
      throw new NotFoundException('Disputa não encontrada');
    }

    const updated = await this.prisma.dispute.update({
      where: { id },
      data: {
        status: dto.status,
        resolutionNote: dto.note?.trim() || dispute.resolutionNote,
        resolvedAt:
          dto.status === DisputeStatus.RESOLVED
            ? new Date()
            : dto.status === DisputeStatus.OPEN
              ? null
              : dispute.resolvedAt,
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'ATUALIZOU_DISPUTA',
      message: `Disputa ${dispute.orderCode}: ${dto.status}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Dispute',
      resourceId: id,
      metadata: {
        orderCode: dispute.orderCode,
        status: dto.status,
        note: dto.note?.trim() ?? null,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      resolutionNote: updated.resolutionNote,
      resolvedAt: updated.resolvedAt?.toISOString() ?? null,
    };
  }

  async listSupportTickets(query: OpsListQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.SupportTicketWhereInput = {};

    if (query.status) {
      where.status = query.status as SupportTicketStatus;
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { subject: { contains: q, mode: 'insensitive' } },
        { fromName: { contains: q, mode: 'insensitive' } },
        { fromEmail: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.supportTicket.count({ where }),
      this.prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          organization: { select: { id: true, name: true } },
          assignedAdmin: {
            select: {
              id: true,
              email: true,
              profile: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        subject: row.subject,
        fromName: row.fromName,
        fromEmail: row.fromEmail,
        channel: row.channel,
        priority: row.priority,
        status: row.status,
        body: row.body,
        organization: row.organization,
        assignedAdmin: row.assignedAdmin
          ? {
              id: row.assignedAdmin.id,
              email: row.assignedAdmin.email,
              name: row.assignedAdmin.profile?.name ?? '',
            }
          : null,
        closedAt: row.closedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      meta: this.meta(page, limit, total),
    };
  }

  async updateSupportTicket(
    id: string,
    dto: UpdateSupportDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket não encontrado');
    }

    const nextStatus = dto.status ?? ticket.status;
    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data: {
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.assignedAdminId !== undefined
          ? { assignedAdminId: dto.assignedAdminId }
          : {}),
        closedAt:
          nextStatus === SupportTicketStatus.CLOSED
            ? (ticket.closedAt ?? new Date())
            : null,
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'ATUALIZOU_SUPORTE',
      message: `Ticket atualizado: ${ticket.subject}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'SupportTicket',
      resourceId: id,
      metadata: {
        status: dto.status ?? null,
        priority: dto.priority ?? null,
        assignedAdminId: dto.assignedAdminId ?? null,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      priority: updated.priority,
      assignedAdminId: updated.assignedAdminId,
      closedAt: updated.closedAt?.toISOString() ?? null,
    };
  }

  async getSettings() {
    const settings = await this.prisma.platformSettings.upsert({
      where: { id: 'default' },
      create: { id: 'default' },
      update: {},
    });

    return this.toSettingsDto(settings);
  }

  async updateSettings(
    dto: UpdateSettingsDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const settings = await this.prisma.platformSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        ...(dto.require2fa !== undefined ? { require2fa: dto.require2fa } : {}),
        ...(dto.sessionHours !== undefined
          ? { sessionHours: dto.sessionHours }
          : {}),
        ...(dto.lockoutAfterFailures !== undefined
          ? { lockoutAfterFailures: dto.lockoutAfterFailures }
          : {}),
        ...(dto.adminEmailDomainOnly !== undefined
          ? { adminEmailDomainOnly: dto.adminEmailDomainOnly }
          : {}),
        ...(dto.adminEmailDomain !== undefined
          ? { adminEmailDomain: dto.adminEmailDomain.trim() }
          : {}),
        ...(dto.notifyNewDeviceEmail !== undefined
          ? { notifyNewDeviceEmail: dto.notifyNewDeviceEmail }
          : {}),
      },
      update: {
        ...(dto.require2fa !== undefined ? { require2fa: dto.require2fa } : {}),
        ...(dto.sessionHours !== undefined
          ? { sessionHours: dto.sessionHours }
          : {}),
        ...(dto.lockoutAfterFailures !== undefined
          ? { lockoutAfterFailures: dto.lockoutAfterFailures }
          : {}),
        ...(dto.adminEmailDomainOnly !== undefined
          ? { adminEmailDomainOnly: dto.adminEmailDomainOnly }
          : {}),
        ...(dto.adminEmailDomain !== undefined
          ? { adminEmailDomain: dto.adminEmailDomain.trim() }
          : {}),
        ...(dto.notifyNewDeviceEmail !== undefined
          ? { notifyNewDeviceEmail: dto.notifyNewDeviceEmail }
          : {}),
      },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'ATUALIZOU_CONFIGURACOES',
      message: 'Configurações da plataforma atualizadas',
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'PlatformSettings',
      resourceId: 'default',
      metadata: { ...dto } as Prisma.InputJsonValue,
    });

    return this.toSettingsDto(settings);
  }

  async globalSearch(query: SearchQueryDto | string) {
    const q = (typeof query === 'string' ? query : query.q).trim();
    if (!q) {
      return { hits: [] as Array<{
        id: string;
        type: string;
        title: string;
        subtitle: string;
        href: string;
      }> };
    }

    const take = 5;

    const [organizers, events, registrations, athletes] = await Promise.all([
      this.prisma.organization.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { cnpj: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        take,
        orderBy: { name: 'asc' },
      }),
      this.prisma.event.findMany({
        where: {
          deletedAt: null,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
          ],
        },
        take,
        orderBy: { startsAt: 'desc' },
      }),
      this.prisma.registration.findMany({
        where: {
          OR: [
            { qrCode: { contains: q, mode: 'insensitive' } },
            { bib: { contains: q, mode: 'insensitive' } },
            {
              user: {
                OR: [
                  { email: { contains: q, mode: 'insensitive' } },
                  { profile: { name: { contains: q, mode: 'insensitive' } } },
                ],
              },
            },
          ],
        },
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          payment: true,
          user: { include: { profile: true } },
        },
      }),
      this.prisma.user.findMany({
        where: {
          deletedAt: null,
          role: Role.ATHLETE,
          OR: [
            { email: { contains: q, mode: 'insensitive' } },
            { profile: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take,
        include: { profile: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const hits = [
      ...organizers.map((org) => ({
        id: org.id,
        type: 'Organizador',
        title: org.name,
        subtitle: `CNPJ ${org.cnpj}`,
        href: `/admin/organizadores/${org.id}`,
      })),
      ...events.map((event) => ({
        id: event.id,
        type: 'Evento',
        title: event.title,
        subtitle: `${event.city} · ${event.status}`,
        href: `/admin/eventos`,
      })),
      ...registrations.map((reg) => ({
        id: reg.id,
        type: 'Pedido',
        title: `Pedido ${reg.qrCode}`,
        subtitle: `${reg.user.profile?.name ?? reg.user.email} · ${formatCents(
          reg.payment?.amountCents ?? reg.pricePaidCents,
        )}`,
        href: `/admin/inscricoes`,
      })),
      ...athletes.map((user) => ({
        id: user.id,
        type: 'Atleta',
        title: user.profile?.name ?? user.email,
        subtitle: user.email,
        href: `/admin/inscricoes`,
      })),
    ].slice(0, 20);

    return { hits };
  }

  private async requireOrganization(id: string) {
    const org = await this.prisma.organization.findFirst({
      where: { id, deletedAt: null },
    });
    if (!org) {
      throw new NotFoundException('Organização não encontrada');
    }
    return org;
  }

  private organizerWhere(
    status?: OrganizerListStatusFilter,
    q?: string,
  ): Prisma.OrganizationWhereInput {
    const where: Prisma.OrganizationWhereInput = { deletedAt: null };

    switch (status) {
      case OrganizerListStatusFilter.ACTIVE:
        where.kycStatus = KycStatus.APPROVED;
        where.suspendedAt = null;
        break;
      case OrganizerListStatusFilter.IN_REVIEW:
        where.kycStatus = KycStatus.IN_REVIEW;
        break;
      case OrganizerListStatusFilter.SUSPENDED:
        where.suspendedAt = { not: null };
        break;
      case OrganizerListStatusFilter.REJECTED:
        where.kycStatus = KycStatus.REJECTED;
        break;
      case OrganizerListStatusFilter.ALL:
      default:
        break;
    }

    if (q?.trim()) {
      const term = q.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { cnpj: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  private mapOrganizerStatus(org: {
    kycStatus: KycStatus;
    suspendedAt: Date | null;
  }): 'ACTIVE' | 'IN_REVIEW' | 'SUSPENDED' | 'REJECTED' | 'DRAFT' {
    if (org.suspendedAt) {
      return 'SUSPENDED';
    }
    if (org.kycStatus === KycStatus.APPROVED) {
      return 'ACTIVE';
    }
    if (org.kycStatus === KycStatus.IN_REVIEW) {
      return 'IN_REVIEW';
    }
    if (org.kycStatus === KycStatus.REJECTED) {
      return 'REJECTED';
    }
    return 'DRAFT';
  }

  private async metricsForOrganizations(
    organizationIds: string[],
  ): Promise<Map<string, OrgMetrics>> {
    const map = new Map<string, OrgMetrics>();
    for (const id of organizationIds) {
      map.set(id, {
        eventCount: 0,
        registrationCount: 0,
        gmvCents: 0,
        feeCents: 0,
      });
    }

    if (organizationIds.length === 0) {
      return map;
    }

    const events = await this.prisma.event.findMany({
      where: { organizationId: { in: organizationIds }, deletedAt: null },
      select: {
        id: true,
        organizationId: true,
        _count: { select: { registrations: true } },
      },
    });

    const eventToOrg = new Map<string, string>();
    for (const event of events) {
      eventToOrg.set(event.id, event.organizationId);
      const current = map.get(event.organizationId);
      if (!current) continue;
      current.eventCount += 1;
      current.registrationCount += event._count.registrations;
    }

    const eventIds = events.map((event) => event.id);
    if (eventIds.length === 0) {
      return map;
    }

    const payments = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.PAID,
        registration: { eventId: { in: eventIds } },
      },
      select: {
        amountCents: true,
        feeCents: true,
        registration: { select: { eventId: true } },
      },
    });

    for (const payment of payments) {
      const orgId = eventToOrg.get(payment.registration.eventId);
      if (!orgId) continue;
      const current = map.get(orgId);
      if (!current) continue;
      current.gmvCents += payment.amountCents;
      current.feeCents += payment.feeCents;
    }

    return map;
  }

  private async gmvByEventIds(eventIds: string[]) {
    const map = new Map<string, number>();
    if (eventIds.length === 0) return map;

    const payments = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.PAID,
        registration: { eventId: { in: eventIds } },
      },
      select: {
        amountCents: true,
        registration: { select: { eventId: true } },
      },
    });

    for (const payment of payments) {
      const eventId = payment.registration.eventId;
      map.set(eventId, (map.get(eventId) ?? 0) + payment.amountCents);
    }
    return map;
  }

  private async feeByEventIds(eventIds: string[]) {
    const map = new Map<string, number>();
    if (eventIds.length === 0) return map;

    const payments = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.PAID,
        registration: { eventId: { in: eventIds } },
      },
      select: {
        feeCents: true,
        registration: { select: { eventId: true } },
      },
    });

    for (const payment of payments) {
      const eventId = payment.registration.eventId;
      map.set(eventId, (map.get(eventId) ?? 0) + payment.feeCents);
    }
    return map;
  }

  private async payoutTotalsByOrganization(organizationIds: string[]) {
    const map = new Map<string, number>();
    if (organizationIds.length === 0) return map;

    const rows = await this.prisma.eventPayout.groupBy({
      by: ['organizationId'],
      where: {
        organizationId: { in: organizationIds },
        status: PayoutStatus.PAID,
      },
      _sum: { netCents: true },
    });

    for (const row of rows) {
      map.set(row.organizationId, row._sum.netCents ?? 0);
    }
    return map;
  }

  private async payoutTotalsByEvent(eventIds: string[]) {
    const map = new Map<string, number>();
    if (eventIds.length === 0) return map;

    const rows = await this.prisma.eventPayout.findMany({
      where: { eventId: { in: eventIds }, status: PayoutStatus.PAID },
      select: { eventId: true, netCents: true },
    });

    for (const row of rows) {
      map.set(row.eventId, (map.get(row.eventId) ?? 0) + row.netCents);
    }
    return map;
  }

  private async disputeTotalsByOrganization(organizationIds: string[]) {
    const map = new Map<string, number>();
    if (organizationIds.length === 0) return map;

    const rows = await this.prisma.dispute.groupBy({
      by: ['organizationId'],
      where: { organizationId: { in: organizationIds } },
      _sum: { amountCents: true },
    });

    for (const row of rows) {
      if (!row.organizationId) continue;
      map.set(row.organizationId, row._sum.amountCents ?? 0);
    }
    return map;
  }

  private async disputeTotalsByEvent(eventIds: string[]) {
    const map = new Map<string, number>();
    if (eventIds.length === 0) return map;

    const rows = await this.prisma.dispute.findMany({
      where: { eventId: { in: eventIds } },
      select: { eventId: true, amountCents: true },
    });

    for (const row of rows) {
      if (!row.eventId) continue;
      map.set(row.eventId, (map.get(row.eventId) ?? 0) + row.amountCents);
    }
    return map;
  }

  private paidInRange(
    from: Date,
    to: Date,
  ): Prisma.PaymentWhereInput {
    return {
      status: PaymentStatus.PAID,
      registration: { paidAt: { gte: from, lt: to } },
    };
  }

  private buildRevenueByMonth(
    payments: Array<{
      feeCents: number;
      registration: { paidAt: Date | null };
    }>,
    from: Date,
  ) {
    const buckets = new Map<string, number>();
    for (let i = 0; i < 12; i += 1) {
      const month = this.addMonths(from, i);
      buckets.set(this.monthKey(month), 0);
    }

    for (const payment of payments) {
      const paidAt = payment.registration.paidAt;
      if (!paidAt) continue;
      const key = this.monthKey(paidAt);
      if (!buckets.has(key)) continue;
      buckets.set(key, (buckets.get(key) ?? 0) + payment.feeCents);
    }

    const result: Array<{ label: string; feeCents: number }> = [];
    for (let i = 0; i < 12; i += 1) {
      const month = this.addMonths(from, i);
      result.push({
        label: month
          .toLocaleDateString('pt-BR', { month: 'short' })
          .replace('.', '')
          .toUpperCase()
          .slice(0, 3),
        feeCents: buckets.get(this.monthKey(month)) ?? 0,
      });
    }

    return result;
  }

  private monthKey(date: Date) {
    return `${date.getFullYear()}-${date.getMonth()}`;
  }

  private startOfMonth(date: Date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  private addMonths(date: Date, amount: number) {
    return new Date(date.getFullYear(), date.getMonth() + amount, 1);
  }

  private formatPeriodLabel(date: Date) {
    const label = date.toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  private deltaPercent(current: number, previous: number): number {
    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }
    return Math.round(((current - previous) / previous) * 1000) / 10;
  }

  private docTypeFromCnpj(cnpj: string): 'CNPJ' | 'CPF' {
    const digits = cnpj.replace(/\D/g, '');
    return digits.length === 11 ? 'CPF' : 'CNPJ';
  }

  private waitFrom(submittedAt: Date | null): {
    label: string;
    tone: 'danger' | 'warning' | 'info';
  } {
    if (!submittedAt) {
      return { label: '—', tone: 'info' };
    }

    const ms = Date.now() - submittedAt.getTime();
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (days >= 2) {
      return { label: `${days} dias`, tone: 'danger' };
    }
    if (days >= 1) {
      return { label: '1 dia', tone: 'warning' };
    }
    if (hours >= 1) {
      return { label: `${hours} h`, tone: 'info' };
    }

    const minutes = Math.max(1, Math.floor(ms / (1000 * 60)));
    return { label: `${minutes} min`, tone: 'info' };
  }

  private formatRelative(date: Date): string {
    const ms = Date.now() - date.getTime();
    const minutes = Math.floor(ms / (1000 * 60));
    if (minutes < 1) return 'agora';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours} h`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'ontem';
    return `há ${days} dias`;
  }

  private extractLogTarget(log: {
    message: string;
    resource: string | null;
    resourceId: string | null;
    metadata: Prisma.JsonValue;
  }): string {
    if (
      log.metadata &&
      typeof log.metadata === 'object' &&
      !Array.isArray(log.metadata)
    ) {
      const meta = log.metadata as Record<string, Prisma.JsonValue>;
      if (typeof meta.organizationName === 'string') {
        return meta.organizationName;
      }
      if (typeof meta.eventTitle === 'string') {
        return meta.eventTitle;
      }
      if (typeof meta.orderCode === 'string') {
        return meta.orderCode;
      }
    }
    if (log.resource && log.resourceId) {
      return `${log.resource} ${log.resourceId}`;
    }
    return log.message;
  }

  private toSettingsDto(settings: {
    id: string;
    require2fa: boolean;
    sessionHours: number;
    lockoutAfterFailures: number;
    adminEmailDomainOnly: boolean;
    adminEmailDomain: string;
    notifyNewDeviceEmail: boolean;
    updatedAt: Date;
  }) {
    return {
      id: settings.id,
      require2fa: settings.require2fa,
      sessionHours: settings.sessionHours,
      lockoutAfterFailures: settings.lockoutAfterFailures,
      adminEmailDomainOnly: settings.adminEmailDomainOnly,
      adminEmailDomain: settings.adminEmailDomain,
      notifyNewDeviceEmail: settings.notifyNewDeviceEmail,
      updatedAt: settings.updatedAt.toISOString(),
    };
  }

  private meta(page: number, limit: number, total: number) {
    return {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }
}
