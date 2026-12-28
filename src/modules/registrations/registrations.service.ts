import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EventStatus,
  PaymentStatus,
  Prisma,
  RefundReason,
  RegistrationStatus,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RefundsService } from '../payments/refunds/refunds.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { normalizeCheckoutConfig } from '../organizer/checkout/checkout-config';
import {
  OCCUPYING_STATUSES,
  ReservationService,
  VacancyUnavailableError,
} from '../reservations/reservation.service';
import {
  CancelRegistrationDto,
  CreateRegistrationDto,
  RegistrationsQueryDto,
} from './dto/registrations.dto';

const registrationInclude = {
  distance: true,
  event: {
    include: {
      distances: { orderBy: { createdAt: 'asc' as const } },
      organization: { select: { name: true } },
    },
  },
};

type RegistrationWithRelations = Prisma.RegistrationGetPayload<{
  include: typeof registrationInclude;
}>;

@Injectable()
export class RegistrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationService,
    private readonly refundsService: RefundsService,
  ) {}

  async findAll(user: AuthenticatedUser, query: RegistrationsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const statusFilter = query.status ?? 'upcoming';
    const now = new Date();

    const where: Prisma.RegistrationWhereInput = {
      userId: user.id,
      ...(statusFilter === 'upcoming'
        ? {
            status: {
              in: [
                RegistrationStatus.PENDING_PAYMENT,
                RegistrationStatus.CONFIRMED,
              ],
            },
            event: { startsAt: { gte: now } },
          }
        : statusFilter === 'past'
          ? {
              OR: [
                { status: { in: [RegistrationStatus.COMPLETED, RegistrationStatus.PAST] } },
                {
                  status: RegistrationStatus.CONFIRMED,
                  event: { startsAt: { lt: now } },
                },
              ],
            }
          : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.registration.count({ where }),
      this.prisma.registration.findMany({
        where,
        include: registrationInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async byEvent(user: AuthenticatedUser, eventId: string) {
    const row = await this.prisma.registration.findFirst({
      where: {
        userId: user.id,
        eventId,
        status: {
          notIn: [RegistrationStatus.CANCELLED],
        },
      },
      include: registrationInclude,
      orderBy: { createdAt: 'desc' },
    });

    if (!row) {
      throw new NotFoundException('Inscrição não encontrada para este evento');
    }

    return this.toDto(row);
  }

  async findOne(user: AuthenticatedUser, id: string) {
    const row = await this.getOwned(user.id, id);
    return this.toDto(row);
  }

  async create(user: AuthenticatedUser, dto: CreateRegistrationDto) {
    const event = await this.prisma.event.findUnique({
      where: { id: dto.eventId },
      include: { distances: true },
    });

    if (!event || event.status !== EventStatus.PUBLISHED) {
      throw new NotFoundException('Evento não disponível para inscrição');
    }

    const now = new Date();
    if (event.registrationOpensAt && event.registrationOpensAt > now) {
      throw new BadRequestException('Inscrições ainda não estão abertas');
    }
    if (event.registrationClosesAt && event.registrationClosesAt < now) {
      throw new BadRequestException('Inscrições encerradas para este evento');
    }

    const distance = event.distances.find((item) => item.id === dto.distanceId);
    if (!distance) {
      throw new BadRequestException('Distância inválida para este evento');
    }

    const extras = await this.resolveExtras(event.id, dto.extraIds);
    const athleteProfile = this.buildAthleteProfile(dto);

    // O lote enviado pelo app é ignorado: quem define o lote é a virada
    // automática, com o evento travado, junto do limite por percurso.
    const created = await this.prisma.$transaction(async (tx) => {
      await this.reservations.lockEvent(tx, event.id);

      const existing = await tx.registration.findFirst({
        where: {
          userId: user.id,
          eventId: event.id,
          status: { in: OCCUPYING_STATUSES },
        },
      });
      if (existing) {
        throw new ConflictException('Você já possui inscrição ativa neste evento');
      }

      let lotId: string | null;
      try {
        ({ lotId } = await this.reservations.claimVacancy(tx, {
          eventId: event.id,
          distanceId: distance.id,
        }));
      } catch (error) {
        if (error instanceof VacancyUnavailableError) {
          throw new ConflictException({
            code: error.reason,
            message: error.message,
          });
        }
        throw error;
      }

      const row = await tx.registration.create({
        data: {
          userId: user.id,
          eventId: event.id,
          distanceId: distance.id,
          lotId,
          status: RegistrationStatus.PENDING_PAYMENT,
          expiresAt: this.reservations.holdExpiresAt(null),
          qrCode: this.generateQrCode(),
          pricePaidCents: 0,
          emergencyName: dto.emergencyName,
          emergencyPhone: dto.emergencyPhone,
          emergencyRelation: dto.emergencyRelation,
          athleteProfile: athleteProfile as Prisma.InputJsonValue,
          extras: extras as Prisma.InputJsonValue,
          waiverAcceptedAt: dto.waiverAccepted ? new Date() : null,
          kitInfo: `A retirada do kit do ${event.title} acontece nos dias anteriores à prova, das 10h às 20h.`,
        },
        include: registrationInclude,
      });
      await this.reservations.syncLots(tx, event.id);
      return row;
    });

    return this.toDto(created);
  }

  async cancel(
    user: AuthenticatedUser,
    id: string,
    dto: CancelRegistrationDto,
  ) {
    const row = await this.getOwned(user.id, id);

    if (row.status === RegistrationStatus.CANCELLED) {
      return this.toDto(row);
    }

    if (
      row.status !== RegistrationStatus.PENDING_PAYMENT &&
      row.status !== RegistrationStatus.CONFIRMED
    ) {
      throw new BadRequestException('Inscrição não pode ser cancelada');
    }

    const payment = await this.prisma.payment.findUnique({
      where: { registrationId: row.id },
      select: { id: true, status: true },
    });

    // Inscrição paga: cancelar é pedir o dinheiro de volta. Vale a regra da
    // política de cancelamento (prazo e taxa de serviço retida).
    if (payment?.status === PaymentStatus.PAID) {
      this.refundsService.assertAthleteCanCancel(row.event.startsAt);
      await this.refundsService.requestRefund({
        paymentId: payment.id,
        reason: RefundReason.ATHLETE_REQUEST,
        policy: 'RETAIN_SERVICE_FEE',
        requestedByUserId: user.id,
        note: dto.reason,
      });
      return this.toDto(await this.getOwned(user.id, row.id));
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.reservations.lockEvent(tx, row.eventId);
      const cancelled = await tx.registration.update({
        where: { id: row.id },
        data: {
          status: RegistrationStatus.CANCELLED,
          cancelledAt: new Date(),
        },
        include: registrationInclude,
      });
      // Cobrança em aberto não pode confirmar uma inscrição cancelada.
      await tx.payment.updateMany({
        where: { registrationId: row.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELLED },
      });
      // Libera a vaga no lote na hora, sem esperar o job.
      await this.reservations.syncLots(tx, row.eventId);
      return cancelled;
    });

    return this.toDto(updated);
  }

  private async getOwned(userId: string, id: string) {
    const row = await this.prisma.registration.findFirst({
      where: { id, userId },
      include: registrationInclude,
    });

    if (!row) {
      throw new NotFoundException('Inscrição não encontrada');
    }

    return row;
  }

  private generateQrCode(): string {
    return `BV-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private buildAthleteProfile(dto: CreateRegistrationDto) {
    const profile: Record<string, string> = {};
    if (dto.shirtSize?.trim()) profile.shirtSize = dto.shirtSize.trim();
    if (dto.teamName?.trim()) profile.teamName = dto.teamName.trim();
    if (dto.bloodType?.trim()) profile.bloodType = dto.bloodType.trim();
    if (dto.estimatedTime?.trim()) profile.estimatedTime = dto.estimatedTime.trim();
    if (dto.athletePhone?.trim()) profile.phone = dto.athletePhone.trim();
    if (dto.birthDate?.trim()) profile.birthDate = dto.birthDate.trim();
    return profile;
  }

  private async resolveExtras(eventId: string, extraIds?: string[]) {
    if (!extraIds?.length) return [];
    const checkout = await this.prisma.eventCheckout.findUnique({
      where: { eventId },
    });
    if (!checkout?.published) return [];
    const config = normalizeCheckoutConfig(checkout.published);
    const wanted = new Set(extraIds);
    return config.extras
      .filter((extra) => extra.enabled && wanted.has(extra.id))
      .map((extra) => ({
        extraId: extra.id,
        title: extra.title,
        priceCents: extra.priceCents,
      }));
  }

  private toDto(row: RegistrationWithRelations) {
    return {
      id: row.id,
      eventId: row.eventId,
      distanceId: row.distanceId,
      distanceLabel: row.distance?.label ?? null,
      lotId: row.lotId,
      status: row.status,
      pricePaidCents: row.pricePaidCents,
      qrCode: row.qrCode,
      bib: row.bib,
      kitInfo: row.kitInfo,
      emergencyName: row.emergencyName,
      emergencyPhone: row.emergencyPhone,
      emergencyRelation: row.emergencyRelation,
      checkedInAt: row.checkedInAt?.toISOString() ?? null,
      paidAt: row.paidAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      event: {
        id: row.event.id,
        slug: row.event.slug,
        title: row.event.title,
        modality: row.event.modality,
        status: row.event.status,
        startsAt: row.event.startsAt.toISOString(),
        startTime: row.event.startTime,
        city: row.event.city,
        state: row.event.state,
        place: row.event.place,
        coverUrl: row.event.coverUrl,
        priceFromCents: row.event.priceFromCents,
        distanceLabels: row.event.distances.map((d) => d.label),
        organizationName: row.event.organization.name,
      },
    };
  }
}
