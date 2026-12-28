import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  EventStatus,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RegistrationStatus,
  Role,
} from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CheckoutConfig,
  createDefaultCheckoutConfig,
  normalizeCheckoutConfig,
  toPublicCheckoutConfig,
} from '../organizer/checkout/checkout-config';
import { PaymentsService } from '../payments/payments.service';
import {
  PublicCheckoutPurchaseRequestDto,
  PublicCheckoutQuoteRequestDto,
} from './dto/public-checkout.dto';

type EventForPublicCheckout = Prisma.EventGetPayload<{
  include: {
    distances: true;
    lots: true;
    checkout: true;
  };
}>;

const PURCHASE_INCLUDE = {
  coupon: true,
  registration: {
    include: {
      distance: { select: { label: true, priceCents: true } },
      user: { select: { passwordHash: true } },
      event: {
        select: {
          title: true,
          slug: true,
          checkout: { select: { publicToken: true } },
        },
      },
    },
  },
} satisfies Prisma.PaymentInclude;

type PurchaseRow = Prisma.PaymentGetPayload<{ include: typeof PURCHASE_INCLUDE }>;

const CHECKOUT_LOOKUP_INCLUDE = {
  event: {
    include: {
      distances: { orderBy: { createdAt: 'asc' as const } },
      lots: { orderBy: { number: 'asc' as const } },
      checkout: true,
    },
  },
} satisfies Prisma.EventCheckoutInclude;
const PIX_TTL_MS = 15 * 60 * 1000;
const BOLETO_DUE_DAYS = 3;

type CheckoutUnavailableCode =
  | 'CHECKOUT_INVALID'
  | 'CHECKOUT_NOT_FOUND'
  | 'OFFER_UNAVAILABLE'
  | 'OFFER_CLOSED'
  | 'PRODUCT_UNAVAILABLE'
  | 'REGISTRATION_CLOSED'
  | 'TEMPORARY_UNAVAILABLE';

@Injectable()
export class PublicCheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly config: ConfigService,
  ) {}

  async getByToken(token: string) {
    const ctx = await this.requireAvailableCheckout(token);
    if (ctx.checkout.publishedVersionId) {
      await this.prisma.eventCheckoutVersion.updateMany({
        where: { id: ctx.checkout.publishedVersionId },
        data: { visits: { increment: 1 } },
      });
    }

    return {
      preview: ctx.preview,
      config: toPublicCheckoutConfig(ctx.config),
      payment: this.payments.gatewayPublicInfo(),
      distances: ctx.event.distances.map((distance) => ({
        id: distance.id,
        label: distance.label,
        priceCents: distance.priceCents,
      })),
    };
  }

  async quote(token: string, dto: PublicCheckoutQuoteRequestDto) {
    const ctx = await this.requireAvailableCheckout(token);
    this.assertDistance(ctx.event, dto.distanceId);
    this.assertMethodAccepted(ctx.event, dto.method);
    const extraIds = this.resolveExtraIds(ctx.config, dto.extraIds);
    const quote = await this.payments.computeCheckoutQuote(
      ctx.event.id,
      dto.distanceId,
      dto.method,
      dto.couponCode,
      extraIds,
      dto.installments,
    );
    if (dto.couponCode?.trim() && !quote.coupon) {
      throw new BadRequestException('Cupom inválido ou expirado');
    }

    return {
      inscriptionCents: quote.inscriptionCents,
      extrasCents: quote.extrasCents,
      discountCents: quote.discountCents,
      feeCents: quote.feeCents,
      totalCents: quote.totalCents,
      currency: 'BRL',
    };
  }

  async purchase(
    token: string,
    dto: PublicCheckoutPurchaseRequestDto,
    idempotencyKey?: string,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Header Idempotency-Key é obrigatório');
    }

    const ctx = await this.requireAvailableCheckout(token);
    const buyer = this.validateBuyer(dto, ctx.config);
    this.assertDistance(ctx.event, dto.distanceId);
    this.assertMethodAccepted(ctx.event, dto.method);
    const extraIds = this.resolveExtraIds(ctx.config, dto.extraIds);
    this.assertRequiredAthleteFields(dto, ctx.config);
    if (dto.couponCode?.trim()) {
      const quoted = await this.payments.computeCheckoutQuote(
        ctx.event.id,
        dto.distanceId,
        dto.method,
        dto.couponCode,
        extraIds,
      );
      if (!quoted.coupon) {
        throw new BadRequestException('Cupom inválido ou expirado');
      }
    }

    const existingPayment = await this.prisma.payment.findUnique({
      where: { idempotencyKey: idempotencyKey.trim() },
      include: PURCHASE_INCLUDE,
    });
    if (existingPayment) {
      const existingToken = existingPayment.registration.event.checkout?.publicToken;
      if (existingToken !== ctx.checkout.publicToken) {
        throw new BadRequestException('Idempotency-Key já utilizada');
      }
      return this.toPurchaseDto(existingPayment, ctx.checkout.publicToken, ctx.config);
    }

    const user = await this.findOrCreateGuestBuyer(buyer);
    await this.assertPurchaseLimits(ctx, user.id, buyer.cpf, dto.distanceId);

    const extras = ctx.config.extras
      .filter((extra) => extra.enabled && extraIds.includes(extra.id))
      .map((extra) => ({
        extraId: extra.id,
        title: extra.title,
        priceCents: extra.priceCents,
      }));

    const currentLot =
      ctx.event.lots.find((lot) => lot.status === LotStatus.ACTIVE) ?? null;

    const registration = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${ctx.event.id} FOR UPDATE`;
      await this.assertVacanciesInTx(tx, ctx);

      const candidates = await tx.registration.findMany({
        where: {
          eventId: ctx.event.id,
          status: {
            in: [RegistrationStatus.PENDING_PAYMENT, RegistrationStatus.CONFIRMED],
          },
        },
        select: {
          id: true,
          userId: true,
          status: true,
          athleteProfile: true,
        },
      });
      const duplicate = candidates.find((row) => {
        if (row.userId === user.id) return true;
        const profile = row.athleteProfile;
        if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
          return false;
        }
        return (profile as { cpf?: unknown }).cpf === buyer.cpf;
      });
      if (duplicate) {
        if (duplicate.userId === user.id && duplicate.status === RegistrationStatus.PENDING_PAYMENT) {
          return tx.registration.findUniqueOrThrow({ where: { id: duplicate.id } });
        }
        throw new ConflictException({
          code: 'DUPLICATE_REGISTRATION',
          message: 'Você já possui inscrição neste evento',
        });
      }

      return tx.registration.create({
        data: {
          userId: user.id,
          eventId: ctx.event.id,
          distanceId: dto.distanceId,
          lotId: currentLot?.id,
          status: RegistrationStatus.PENDING_PAYMENT,
          qrCode: `BV-${randomBytes(4).toString('hex').toUpperCase()}`,
          pricePaidCents: 0,
          emergencyName: dto.emergencyName?.trim() || null,
          emergencyPhone: dto.emergencyPhone?.trim() || null,
          athleteProfile: {
            name: buyer.name,
            email: buyer.email,
            cpf: buyer.cpf,
            phone: buyer.phone,
            shirtSize: dto.shirtSize?.trim() || undefined,
            teamName: dto.teamName?.trim() || undefined,
            bloodType: dto.bloodType?.trim() || undefined,
            estimatedTime: dto.estimatedTime?.trim() || undefined,
            birthDate: dto.birthDate?.trim() || undefined,
          } as Prisma.InputJsonValue,
          extras: extras as Prisma.InputJsonValue,
          waiverAcceptedAt: dto.waiverAccepted ? new Date() : null,
          kitInfo: `A retirada do kit do ${ctx.event.title} acontece nos dias anteriores à prova, das 10h às 20h.`,
        },
      });
    });

    const guestUser: AuthenticatedUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      sessionId: 'public-checkout',
    };

    const payment = await this.payments.checkout(
      guestUser,
      {
        registrationId: registration.id,
        method: dto.method,
        couponCode: dto.couponCode,
        extraIds,
      },
      idempotencyKey.trim(),
      {
        customer: {
          name: buyer.name,
          email: buyer.email,
          document: buyer.cpf,
          phone: buyer.phone,
        },
        card: {
          token: dto.cardToken,
          paymentMethodId: dto.cardPaymentMethodId,
          issuerId: dto.cardIssuerId,
          installments: dto.installments,
          billingAddress: dto.billingAddress,
        },
      },
    );

    const stored = await this.prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: PURCHASE_INCLUDE,
    });

    return this.toPurchaseDto(stored, ctx.checkout.publicToken, ctx.config);
  }

  async purchaseStatus(token: string, paymentId: string, accessKey?: string) {
    if (!accessKey?.trim()) {
      throw new NotFoundException({
        code: 'CHECKOUT_NOT_FOUND',
        message: 'Pedido não encontrado',
      });
    }

    const checkout = await this.findCheckoutByRef(token);
    if (!checkout) {
      throw new NotFoundException({
        code: 'CHECKOUT_NOT_FOUND',
        message: 'Checkout não encontrado',
      });
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        registration: { eventId: checkout.eventId },
      },
      include: PURCHASE_INCLUDE,
    });
    if (!payment || !this.accessKeyMatches(payment.id, checkout.publicToken, accessKey)) {
      throw new NotFoundException({
        code: 'CHECKOUT_NOT_FOUND',
        message: 'Pedido não encontrado',
      });
    }

    const config = checkout.published
      ? normalizeCheckoutConfig(checkout.published)
      : createDefaultCheckoutConfig();

    return this.toPurchaseDto(payment, checkout.publicToken, config);
  }

  private async findCheckoutByRef(ref: string) {
    const normalized = ref.trim();
    if (!normalized) return null;
    const byToken = await this.prisma.eventCheckout.findUnique({
      where: { publicToken: normalized },
      include: CHECKOUT_LOOKUP_INCLUDE,
    });
    if (byToken) return byToken;
    return this.prisma.eventCheckout.findFirst({
      where: { event: { slug: normalized, deletedAt: null } },
      include: CHECKOUT_LOOKUP_INCLUDE,
    });
  }

  private async requireAvailableCheckout(token: string) {
    const normalized = token?.trim() ?? '';
    if (!normalized) {
      this.fail('CHECKOUT_INVALID', 'Checkout inválido', HttpStatus.BAD_REQUEST);
    }

    const checkout = await this.findCheckoutByRef(normalized);

    if (!checkout?.event || checkout.event.deletedAt) {
      this.fail('CHECKOUT_NOT_FOUND', 'Checkout não encontrado', HttpStatus.NOT_FOUND);
    }

    const event = checkout.event as EventForPublicCheckout;
    if (!checkout.active) {
      this.fail('OFFER_UNAVAILABLE', 'Oferta indisponível', HttpStatus.NOT_FOUND);
    }
    if (!checkout.published) {
      this.fail('OFFER_CLOSED', 'Oferta encerrada', HttpStatus.NOT_FOUND);
    }
    if (event.status !== EventStatus.PUBLISHED) {
      this.fail('REGISTRATION_CLOSED', 'Inscrições encerradas', HttpStatus.NOT_FOUND);
    }

    const now = new Date();
    if (event.registrationOpensAt && event.registrationOpensAt > now) {
      this.fail('OFFER_UNAVAILABLE', 'Oferta indisponível', HttpStatus.NOT_FOUND);
    }
    const activeLot = event.lots.find((lot) => lot.status === LotStatus.ACTIVE);
    const activeLotHasSpots =
      activeLot != null &&
      (activeLot.totalVacancies == null ||
        activeLot.soldCount < activeLot.totalVacancies);
    if (
      event.registrationClosesAt &&
      event.registrationClosesAt < now &&
      !activeLotHasSpots
    ) {
      this.fail('REGISTRATION_CLOSED', 'Inscrições encerradas', HttpStatus.NOT_FOUND);
    }
    if (event.distances.length === 0) {
      this.fail('PRODUCT_UNAVAILABLE', 'Produto indisponível', HttpStatus.NOT_FOUND);
    }
    if (!event.acceptPix && !event.acceptCard && !event.acceptBoleto) {
      this.fail(
        'PRODUCT_UNAVAILABLE',
        'Produto indisponível',
        HttpStatus.NOT_FOUND,
      );
    }

    const config = normalizeCheckoutConfig(checkout.published);
    const preview = await this.toPreview(event);
    if (preview.remainingSpots === 0) {
      this.fail('PRODUCT_UNAVAILABLE', 'Produto indisponível', HttpStatus.NOT_FOUND);
    }

    return { event, checkout, config, preview };
  }

  private fail(
    code: CheckoutUnavailableCode,
    message: string,
    status: HttpStatus,
  ): never {
    throw new HttpException({ code, message }, status);
  }

  private assertDistance(event: EventForPublicCheckout, distanceId: string) {
    const distance = event.distances.find((item) => item.id === distanceId);
    if (!distance) {
      throw new BadRequestException('Distância inválida para este evento');
    }
  }

  private assertMethodAccepted(
    event: EventForPublicCheckout,
    method: PaymentMethod,
  ) {
    if (method === PaymentMethod.PIX && !event.acceptPix) {
      throw new BadRequestException('PIX não aceito neste evento');
    }
    if (method === PaymentMethod.CARD && !event.acceptCard) {
      throw new BadRequestException('Cartão não aceito neste evento');
    }
    if (method === PaymentMethod.BOLETO && !event.acceptBoleto) {
      throw new BadRequestException('Boleto não aceito neste evento');
    }
  }

  private resolveExtraIds(config: CheckoutConfig, extraIds?: string[]) {
    if (!extraIds?.length) return [];
    const allowed = new Set(
      config.extras.filter((extra) => extra.enabled).map((extra) => extra.id),
    );
    const unique = [...new Set(extraIds)];
    if (unique.some((id) => !allowed.has(id))) {
      throw new BadRequestException('Oferta adicional inválida para este checkout');
    }
    return unique;
  }

  private validateBuyer(dto: PublicCheckoutPurchaseRequestDto, _config: CheckoutConfig) {
    const name = dto.name.trim();
    const email = dto.email.trim().toLowerCase();
    const emailConfirmation = dto.emailConfirmation.trim().toLowerCase();
    const cpf = dto.cpf.replace(/\D/g, '');
    const phone = dto.phone.replace(/\D/g, '');

    if (name.length < 3) {
      throw new BadRequestException('Informe o nome completo');
    }
    if (!this.isEmail(email)) {
      throw new BadRequestException('Informe um e-mail válido');
    }
    if (email !== emailConfirmation) {
      throw new BadRequestException('A confirmação do e-mail não confere');
    }
    if (!this.isCpf(cpf)) {
      throw new BadRequestException('Informe um CPF válido');
    }
    if (phone.length !== 10 && phone.length !== 11) {
      throw new BadRequestException('Informe um telefone válido');
    }

    return { name, email, cpf, phone };
  }

  private assertRequiredAthleteFields(
    dto: PublicCheckoutPurchaseRequestDto,
    config: CheckoutConfig,
  ) {
    if (config.blocks.waiver.enabled && !dto.waiverAccepted) {
      throw new BadRequestException('Aceite o termo de responsabilidade');
    }
    if (config.blocks.emergencyContact.enabled || config.fields.emergencyContact) {
      if (!dto.emergencyName?.trim() || !dto.emergencyPhone?.trim()) {
        throw new BadRequestException('Informe o contato de emergência');
      }
    }
    if (config.blocks.shirtSize.enabled && !dto.shirtSize?.trim()) {
      throw new BadRequestException('Informe o tamanho da camiseta');
    }
  }

  private async findOrCreateGuestBuyer(buyer: {
    name: string;
    email: string;
    phone: string;
  }) {
    const existing = await this.prisma.user.findFirst({
      where: { email: buyer.email, deletedAt: null },
    });
    if (existing) {
      if (existing.passwordHash) {
        throw new ConflictException({
          code: 'IDENTITY_VERIFICATION_REQUIRED',
          message:
            'Este e-mail já possui conta. Use outro e-mail ou entre na sua conta para concluir a inscrição.',
        });
      }
      await this.prisma.user.update({
        where: { id: existing.id },
        data: { phone: existing.phone ?? buyer.phone },
      });
      return existing;
    }

    const username = await this.generateUniqueUsername(buyer.name);
    return this.prisma.user.create({
      data: {
        email: buyer.email,
        phone: buyer.phone,
        role: Role.ATHLETE,
        profile: {
          create: {
            name: buyer.name,
            username,
          },
        },
        prefs: {
          create: {
            onboardingDone: false,
          },
        },
      },
    });
  }

  private async assertPurchaseLimits(
    ctx: {
      event: EventForPublicCheckout;
    },
    userId: string,
    cpf: string,
    distanceId: string,
  ) {
    const distance = ctx.event.distances.find((item) => item.id === distanceId);
    if (!distance) return;

    if (distance.totalVacancies != null) {
      const taken = await this.prisma.registration.count({
        where: {
          distanceId,
          status: {
            in: [RegistrationStatus.PENDING_PAYMENT, RegistrationStatus.CONFIRMED],
          },
        },
      });
      if (taken >= distance.totalVacancies) {
        this.fail('PRODUCT_UNAVAILABLE', 'Produto indisponível', HttpStatus.NOT_FOUND);
      }
    }

    void userId;
    void cpf;
  }

  private async assertVacanciesInTx(
    tx: Prisma.TransactionClient,
    ctx: { event: EventForPublicCheckout },
  ) {
    const totalVacancies = ctx.event.distances.reduce<number | null>((acc, distance) => {
      if (distance.totalVacancies == null) return acc;
      return (acc ?? 0) + distance.totalVacancies;
    }, null);
    if (totalVacancies == null) return;

    const taken = await tx.registration.count({
      where: {
        eventId: ctx.event.id,
        status: {
          in: [RegistrationStatus.PENDING_PAYMENT, RegistrationStatus.CONFIRMED],
        },
      },
    });
    if (taken >= totalVacancies) {
      this.fail('PRODUCT_UNAVAILABLE', 'Produto indisponível', HttpStatus.NOT_FOUND);
    }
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

  private async toPreview(event: EventForPublicCheckout) {
    const [confirmedCount, confirmedAthletes] = await Promise.all([
      this.prisma.registration.count({
        where: {
          eventId: event.id,
          status: RegistrationStatus.CONFIRMED,
        },
      }),
      this.listConfirmedAthletes(event.id),
    ]);

    const totalVacancies = event.distances.reduce<number | null>((acc, distance) => {
      if (distance.totalVacancies == null) return acc;
      return (acc ?? 0) + distance.totalVacancies;
    }, null);

    const currentLot =
      event.lots.find((lot) => lot.status === LotStatus.ACTIVE) ??
      event.lots.find((lot) => lot.status === LotStatus.SCHEDULED) ??
      null;
    const nextLot = currentLot
      ? event.lots.find((lot) => lot.number === currentLot.number + 1) ?? null
      : null;
    const priceCents = currentLot?.priceCents ?? event.priceFromCents;
    const remainingSpots =
      totalVacancies == null ? null : Math.max(totalVacancies - confirmedCount, 0);

    return {
      eventId: event.id,
      slug: event.slug,
      title: event.title,
      coverUrl: event.coverUrl,
      startsAt: event.startsAt.toISOString(),
      startTime: event.startTime,
      city: event.city,
      state: event.state,
      place: event.place,
      priceCents,
      confirmedCount,
      confirmedAthletes,
      remainingSpots,
      allowCoupons: event.allowCoupons,
      acceptPix: event.acceptPix,
      acceptCard: event.acceptCard,
      acceptBoleto: event.acceptBoleto,
      maxCardInstallments: event.maxCardInstallments,
      currentLot: currentLot
        ? {
            id: currentLot.id,
            number: currentLot.number,
            name: currentLot.name,
            priceCents: currentLot.priceCents,
            endsAt: currentLot.endsAt?.toISOString() ?? null,
            totalVacancies: currentLot.totalVacancies,
            soldCount: currentLot.soldCount,
          }
        : null,
      nextLot: nextLot
        ? {
            id: nextLot.id,
            number: nextLot.number,
            name: nextLot.name,
            priceCents: nextLot.priceCents,
            endsAt: nextLot.endsAt?.toISOString() ?? null,
            totalVacancies: nextLot.totalVacancies,
            soldCount: nextLot.soldCount,
          }
        : null,
      distanceLabels: event.distances.map((distance) => distance.label),
    };
  }

  private toPurchaseDto(payment: PurchaseRow, token: string, config: CheckoutConfig) {
    const purchaseStatus = this.mapPurchaseStatus(payment.status);
    const extras = this.readPurchaseExtras(payment.registration.extras);
    const extrasCents = extras.reduce((sum, extra) => sum + extra.priceCents, 0);
    const inscriptionCents =
      payment.registration.distance?.priceCents ??
      Math.max(payment.amountCents - extrasCents - payment.feeCents + payment.discountCents, 0);
    const buyer = this.readPurchaseBuyer(payment.registration.athleteProfile);
    const distanceLabel = payment.registration.distance?.label ?? null;
    const items = [
      {
        title: distanceLabel
          ? `Inscrição · ${distanceLabel}`
          : payment.registration.event.title,
        priceCents: inscriptionCents,
      },
      ...extras,
    ];
    const createdAt = payment.createdAt.toISOString();

    return {
      paymentId: payment.id,
      registrationId: payment.registrationId,
      accessKey: this.buildAccessKey(payment.id, token),
      purchaseStatus,
      method: payment.method,
      amountCents: payment.amountCents,
      feeCents: payment.feeCents,
      discountCents: payment.discountCents,
      inscriptionCents,
      extrasCents,
      items,
      pixPayload: payment.pixPayload,
      boletoUrl: payment.boletoUrl,
      boletoBarcode: payment.boletoBarcode,
      pixExpiresAt:
        payment.method === PaymentMethod.PIX
          ? (
              payment.pixExpiresAt ??
              new Date(payment.createdAt.getTime() + PIX_TTL_MS)
            ).toISOString()
          : null,
      installments: payment.installments,
      failureReason: payment.failureReason,
      boletoDueAt:
        payment.method === PaymentMethod.BOLETO
          ? new Date(
              payment.createdAt.getTime() + BOLETO_DUE_DAYS * 24 * 60 * 60 * 1000,
            ).toISOString()
          : null,
      createdAt,
      eventTitle: payment.registration.event.title,
      eventSlug: payment.registration.event.slug,
      buyerName: buyer.name,
      buyerEmail: buyer.email,
      buyerPhone: buyer.phone,
      thankYouMessage: config.thankYouMessage,
      needsPasswordSetup: !payment.registration.user?.passwordHash,
      redirectUrl:
        purchaseStatus === 'paid' ? this.safeRedirect(config.backRedirectUrl) : null,
    };
  }

  private readPurchaseExtras(value: Prisma.JsonValue | null) {
    if (!Array.isArray(value)) return [] as Array<{ title: string; priceCents: number }>;
    return value.flatMap((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
      const title = 'title' in item && typeof item.title === 'string' ? item.title : null;
      const priceCents =
        'priceCents' in item && typeof item.priceCents === 'number' ? item.priceCents : null;
      if (!title || priceCents == null) return [];
      return [{ title, priceCents }];
    });
  }

  private readPurchaseBuyer(value: Prisma.JsonValue | null) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { name: '', email: '', phone: '' };
    }
    const record = value as Record<string, unknown>;
    return {
      name: typeof record.name === 'string' ? record.name : '',
      email: typeof record.email === 'string' ? record.email : '',
      phone: typeof record.phone === 'string' ? record.phone : '',
    };
  }

  private mapPurchaseStatus(status: PaymentStatus) {
    if (status === PaymentStatus.PAID) return 'paid';
    if (status === PaymentStatus.FAILED) return 'failed';
    if (status === PaymentStatus.CANCELLED) return 'cancelled';
    if (status === PaymentStatus.REFUNDED) return 'refunded';
    return 'pending';
  }

  private safeRedirect(url: string) {
    const trimmed = url.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.toString();
    } catch {
      if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
      return null;
    }
  }

  private buildAccessKey(paymentId: string, token: string) {
    return createHmac('sha256', this.accessSecret())
      .update(`${paymentId}:${token}`)
      .digest('base64url')
      .slice(0, 32);
  }

  private accessKeyMatches(paymentId: string, token: string, key: string) {
    const expected = this.buildAccessKey(paymentId, token);
    const received = key.trim();
    if (expected.length !== received.length) return false;
    return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
  }

  private accessSecret() {
    return this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
  }

  private async generateUniqueUsername(name: string) {
    const base = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 20);
    const prefix = base || 'usuario';

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const username = `${prefix}.${randomBytes(2).toString('hex')}`;
      const exists = await this.prisma.profile.findUnique({ where: { username } });
      if (!exists) return username;
    }
    return `usuario.${randomBytes(4).toString('hex')}`;
  }

  private isEmail(value: string) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  private isCpf(digits: string) {
    if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false;
    const calc = (factor: number) => {
      let sum = 0;
      for (let i = 0; i < factor - 1; i += 1) {
        sum += Number(digits[i]) * (factor - i);
      }
      const rest = (sum * 10) % 11;
      return rest === 10 ? 0 : rest;
    };
    return calc(10) === Number(digits[9]) && calc(11) === Number(digits[10]);
  }
}
