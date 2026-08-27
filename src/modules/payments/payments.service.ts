import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CouponType,
  EventStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RegistrationStatus,
} from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../email/email.service';
import { normalizeCheckoutConfig } from '../organizer/checkout/checkout-config';
import { assignBibIfNeeded } from '../registrations/bib-assignment';
import {
  CheckoutRequestDto,
  PaymentQuoteRequestDto,
  ValidateCouponRequestDto,
} from './dto/payments.dto';

const CARD_BOLETO_FEE_CENTS = 800;

type PaymentRow = Prisma.PaymentGetPayload<{
  include: {
    registration: true;
    coupon: true;
  };
}>;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly emailService: EmailService,
    private readonly authService: AuthService,
  ) {}

  async quote(user: AuthenticatedUser, dto: PaymentQuoteRequestDto) {
    void user;
    const { inscriptionCents, discountCents, feeCents, totalCents } =
      await this.computeQuote(
        dto.eventId,
        dto.distanceId,
        dto.method,
        dto.couponCode,
        dto.extraIds,
      );

    return {
      inscriptionCents,
      discountCents,
      feeCents,
      totalCents,
      currency: 'BRL',
    };
  }

  async validateCoupon(user: AuthenticatedUser, dto: ValidateCouponRequestDto) {
    void user;
    const coupon = await this.findValidCoupon(dto.code, dto.eventId);
    if (!coupon) {
      return {
        ok: false,
        code: dto.code.trim().toUpperCase(),
        type: null,
        discountCents: 0,
        message: 'Cupom inválido ou expirado',
      };
    }

    let inscriptionCents = 0;
    if (dto.distanceId) {
      const distance = await this.prisma.eventDistance.findFirst({
        where: { id: dto.distanceId, eventId: dto.eventId },
      });
      inscriptionCents = distance?.priceCents ?? 0;
    } else {
      const event = await this.prisma.event.findUnique({
        where: { id: dto.eventId },
      });
      inscriptionCents = event?.priceFromCents ?? 0;
    }

    const discountCents = this.calcDiscount(coupon, inscriptionCents);

    return {
      ok: true,
      code: coupon.code,
      type: coupon.type,
      discountCents,
      message: 'Cupom aplicado',
    };
  }

  async checkout(
    user: AuthenticatedUser,
    dto: CheckoutRequestDto,
    idempotencyKey?: string,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Header Idempotency-Key é obrigatório');
    }

    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: idempotencyKey.trim() },
      include: { registration: true, coupon: true },
    });
    if (existing) {
      if (existing.registration.userId !== user.id) {
        throw new BadRequestException('Idempotency-Key já utilizada');
      }
      return this.toCheckoutDto(existing);
    }

    const registration = await this.prisma.registration.findFirst({
      where: { id: dto.registrationId, userId: user.id },
      include: {
        distance: true,
        event: true,
        payment: true,
      },
    });

    if (!registration) {
      throw new NotFoundException('Inscrição não encontrada');
    }

    if (registration.status === RegistrationStatus.CANCELLED) {
      throw new BadRequestException('Inscrição cancelada');
    }

    if (registration.status === RegistrationStatus.CONFIRMED && registration.payment?.status === PaymentStatus.PAID) {
      return this.toCheckoutDto(
        await this.prisma.payment.findUniqueOrThrow({
          where: { id: registration.payment.id },
          include: { registration: true, coupon: true },
        }),
      );
    }

    if (!registration.distanceId) {
      throw new BadRequestException('Inscrição sem distância');
    }

    const extraIds = dto.extraIds?.length
      ? dto.extraIds
      : this.readStoredExtraIds(registration.extras);

    const quote = await this.computeQuote(
      registration.eventId,
      registration.distanceId,
      dto.method,
      dto.couponCode,
      extraIds,
    );

    const coupon = dto.couponCode
      ? await this.findValidCoupon(dto.couponCode, registration.eventId)
      : null;

    this.assertMethodAccepted(registration.event, dto.method);

    const pixPayload =
      dto.method === PaymentMethod.PIX
        ? this.buildPixPayload(registration.qrCode, quote.totalCents)
        : null;
    const boletoBarcode =
      dto.method === PaymentMethod.BOLETO
        ? this.buildBoletoBarcode(quote.totalCents)
        : null;
    const boletoUrl =
      dto.method === PaymentMethod.BOLETO
        ? `https://boleto.sandbox.boraouvamo.local/${registration.id}`
        : null;

    // Todo método nasce PENDING — confirmação sempre passa pelo webhook
    // assinado (real gateway em produção, provider "sandbox" em dev/QA).
    // CARD já confirmou instantaneamente aqui antes, sem nenhum gateway
    // validar nada: qualquer usuário autenticado virava PAID de graça.
    const payment = await this.prisma.$transaction(async (tx) => {
      if (registration.payment) {
        await tx.payment.delete({ where: { id: registration.payment.id } });
      }

      return tx.payment.create({
        data: {
          registrationId: registration.id,
          method: dto.method,
          status: PaymentStatus.PENDING,
          amountCents: quote.totalCents,
          feeCents: quote.feeCents,
          discountCents: quote.discountCents,
          gatewayProvider: 'sandbox',
          gatewayPaymentId: `sandbox_${randomBytes(6).toString('hex')}`,
          idempotencyKey: idempotencyKey.trim(),
          pixPayload,
          boletoUrl,
          boletoBarcode,
          couponId: coupon?.id,
        },
        include: { registration: true, coupon: true },
      });
    });

    return this.toCheckoutDto(payment);
  }

  async status(user: AuthenticatedUser, id: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, registration: { userId: user.id } },
      include: { registration: true, coupon: true },
    });

    if (!payment) {
      throw new NotFoundException('Pagamento não encontrado');
    }

    return this.toStatusDto(payment);
  }

  async webhook(
    provider: string,
    body: unknown,
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    this.verifyWebhookAuthenticity(provider, rawBody, signature);

    const payload = (body ?? {}) as {
      paymentId?: string;
      gatewayPaymentId?: string;
      status?: string;
    };

    const payment = await this.prisma.payment.findFirst({
      where: {
        OR: [
          payload.paymentId ? { id: payload.paymentId } : undefined,
          payload.gatewayPaymentId
            ? { gatewayPaymentId: payload.gatewayPaymentId }
            : undefined,
        ].filter(Boolean) as Prisma.PaymentWhereInput[],
      },
      include: { registration: true, coupon: true },
    });

    if (!payment) {
      throw new NotFoundException('Pagamento não encontrado');
    }

    const nextStatus = this.mapWebhookStatus(payload.status);
    if (!nextStatus) {
      throw new BadRequestException('Status de webhook inválido');
    }

    if (payment.status === PaymentStatus.PAID && nextStatus === PaymentStatus.PAID) {
      return { success: true };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: nextStatus },
      });

      if (nextStatus === PaymentStatus.PAID) {
        await tx.registration.update({
          where: { id: payment.registrationId },
          data: {
            status: RegistrationStatus.CONFIRMED,
            pricePaidCents: payment.amountCents,
            paidAt: new Date(),
          },
        });
        await assignBibIfNeeded(tx, payment.registrationId);
        if (payment.couponId) {
          await tx.coupon.update({
            where: { id: payment.couponId },
            data: { usedCount: { increment: 1 } },
          });
        }
      }

      if (
        nextStatus === PaymentStatus.FAILED ||
        nextStatus === PaymentStatus.CANCELLED
      ) {
        await tx.registration.update({
          where: { id: payment.registrationId },
          data: {
            status: RegistrationStatus.PENDING_PAYMENT,
          },
        });
      }
    });

    if (nextStatus === PaymentStatus.PAID) {
      await this.notifyPaidPurchase(payment.id);
    }

    return { success: true };
  }

  private async notifyPaidPurchase(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        registration: {
          include: {
            user: { include: { profile: true } },
            event: true,
            distance: true,
          },
        },
      },
    });
    if (!payment) return;

    const registration = payment.registration;
    const user = registration.user;
    const event = registration.event;
    const web = this.authService.webOrigin();
    const to = user.email;
    const nome = user.profile?.name ?? 'atleta';
    let ticketLink = `${web}/ingressos`;

    if (!user.passwordHash) {
      try {
        ticketLink = await this.authService.sendPasswordSetupEmail(user.id);
      } catch (error) {
        this.logger.warn(
          `Falha ao enviar e-mail de criar senha para ${to}: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
        ticketLink = `${web}/recuperar-senha`;
      }
    }

    const startsAt = event.startsAt;
    const data = this.formatDateLong(startsAt);
    const dataCurta = this.formatDayMonth(startsAt);
    const dataCompra = this.formatDateTime(payment.updatedAt);
    const valor = this.formatBrl(payment.amountCents);
    const pagamento = this.methodLabel(payment.method);

    try {
      await this.emailService.sendByKey({
        key: 'registration-confirmed',
        to,
        variables: {
          nome,
          evento: event.title,
          data,
          dataCurta,
          horarioLargada: event.startTime ?? '—',
          local: [event.place, event.city, event.state].filter(Boolean).join(', '),
          percurso: registration.distance?.label ?? '—',
          numeroPeito: registration.bib ?? '—',
          pedido: `#${payment.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`,
          valor,
          pagamento,
          emailCompra: to,
          dataCompra,
          qrCode: registration.qrCode,
          kitLocal: registration.kitInfo ?? 'Confira a retirada do kit na página do evento',
          kitEndereco: '',
          kitHorario: '',
          kitAviso: 'Leve um documento com foto.',
          link: ticketLink,
          linkCarteiraApple: ticketLink,
          linkCarteiraGoogle: ticketLink,
          coverUrl: event.coverUrl ?? '',
        },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar inscrição confirmada para ${to}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
    }
  }

  private formatBrl(cents: number) {
    return (cents / 100).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
  }

  private formatDateLong(date: Date) {
    return new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'America/Sao_Paulo',
    }).format(date);
  }

  private formatDayMonth(date: Date) {
    return new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'short',
      timeZone: 'America/Sao_Paulo',
    }).format(date);
  }

  private formatDateTime(date: Date) {
    return new Intl.DateTimeFormat('pt-BR', {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    }).format(date);
  }

  private methodLabel(method: PaymentMethod) {
    if (method === PaymentMethod.PIX) return 'Pix';
    if (method === PaymentMethod.BOLETO) return 'Boleto';
    return 'Cartão';
  }

  private verifyWebhookAuthenticity(
    provider: string,
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';
    const sandboxEnabled = this.config.get<boolean>(
      'PAYMENTS_SANDBOX_ENABLED',
      false,
    );

    if (provider === 'sandbox') {
      // Provider de simulação usado pelo app/QA local para confirmar
      // pagamento sem gateway real. Nunca deve responder em produção.
      if (isProduction || !sandboxEnabled) {
        throw new ForbiddenException('Provider sandbox desabilitado');
      }
      return;
    }

    const secret = this.config.get<string>('PAYMENT_WEBHOOK_SECRET', '');
    if (!secret) {
      // Sem segredo configurado, nenhum provider real pode ser validado —
      // falha fechado em vez de aceitar o payload sem verificação.
      throw new UnauthorizedException(
        'Webhook não configurado para este ambiente',
      );
    }

    if (!signature || !rawBody) {
      throw new UnauthorizedException('Assinatura do webhook ausente');
    }

    const expected = createHmac('sha256', secret).update(rawBody).digest();
    let provided: Buffer;
    try {
      provided = Buffer.from(signature, 'hex');
    } catch {
      throw new UnauthorizedException('Assinatura do webhook inválida');
    }

    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      throw new UnauthorizedException('Assinatura do webhook inválida');
    }
  }

  private mapWebhookStatus(status?: string): PaymentStatus | null {
    const normalized = (status ?? '').toUpperCase();
    if (normalized === 'PAID' || normalized === 'APPROVED') return PaymentStatus.PAID;
    if (normalized === 'FAILED') return PaymentStatus.FAILED;
    if (normalized === 'CANCELLED' || normalized === 'CANCELED') {
      return PaymentStatus.CANCELLED;
    }
    return null;
  }

  private assertMethodAccepted(
    event: {
      acceptPix: boolean;
      acceptCard: boolean;
      acceptBoleto: boolean;
      status: EventStatus;
    },
    method: PaymentMethod,
  ) {
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Evento não disponível');
    }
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

  private async computeQuote(
    eventId: string,
    distanceId: string,
    method: PaymentMethod,
    couponCode?: string,
    extraIds?: string[],
  ) {
    const distance = await this.prisma.eventDistance.findFirst({
      where: { id: distanceId, eventId },
      include: { event: true },
    });

    if (!distance) {
      throw new NotFoundException('Distância não encontrada');
    }

    const inscriptionCents = distance.priceCents;
    const extrasCents = await this.sumPublishedExtras(eventId, extraIds);
    const coupon = couponCode
      ? await this.findValidCoupon(couponCode, eventId)
      : null;

    if (coupon && !distance.event.allowCoupons) {
      throw new BadRequestException('Cupons não são aceitos neste evento');
    }

    const discountCents = coupon ? this.calcDiscount(coupon, inscriptionCents) : 0;
    const feeCents = method === PaymentMethod.PIX ? 0 : CARD_BOLETO_FEE_CENTS;
    const totalCents =
      Math.max(inscriptionCents - discountCents, 0) + extrasCents + feeCents;

    return { inscriptionCents, discountCents, feeCents, totalCents, coupon, extrasCents };
  }

  computeCheckoutQuote(
    eventId: string,
    distanceId: string,
    method: PaymentMethod,
    couponCode?: string,
    extraIds?: string[],
  ) {
    return this.computeQuote(eventId, distanceId, method, couponCode, extraIds);
  }

  private async sumPublishedExtras(eventId: string, extraIds?: string[]) {
    if (!extraIds?.length) return 0;
    const checkout = await this.prisma.eventCheckout.findUnique({
      where: { eventId },
    });
    if (!checkout?.published) return 0;
    const config = normalizeCheckoutConfig(checkout.published);
    const wanted = new Set(extraIds);
    return config.extras
      .filter((extra) => extra.enabled && wanted.has(extra.id))
      .reduce((sum, extra) => sum + extra.priceCents, 0);
  }

  private readStoredExtraIds(value: Prisma.JsonValue | null): string[] {
    if (!Array.isArray(value)) return [];
    return value
      .map((item) => {
        if (item && typeof item === 'object' && 'extraId' in item) {
          const extraId = (item as { extraId?: unknown }).extraId;
          return typeof extraId === 'string' ? extraId : null;
        }
        return typeof item === 'string' ? item : null;
      })
      .filter((id): id is string => Boolean(id));
  }

  private calcDiscount(
    coupon: { type: CouponType; value: number },
    inscriptionCents: number,
  ): number {
    if (coupon.type === CouponType.PERCENT) {
      return Math.min(
        inscriptionCents,
        Math.round((inscriptionCents * coupon.value) / 100),
      );
    }
    return Math.min(inscriptionCents, coupon.value);
  }

  private async findValidCoupon(code: string, eventId: string) {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return null;

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { organizationId: true, allowCoupons: true },
    });
    if (!event?.allowCoupons) return null;

    const now = new Date();
    const coupon = await this.prisma.coupon.findFirst({
      where: {
        code: normalized,
        active: true,
        AND: [
          {
            OR: [
              { eventId },
              { eventId: null, organizationId: event.organizationId },
              { eventId: null, organizationId: null },
            ],
          },
          {
            OR: [{ startsAt: null }, { startsAt: { lte: now } }],
          },
          {
            OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
          },
        ],
      },
    });

    if (!coupon) return null;
    if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) {
      return null;
    }

    return coupon;
  }

  private buildPixPayload(qrCode: string, amountCents: number): string {
    const amount = (amountCents / 100).toFixed(2);
    return `00020126580014BR.GOV.BCB.PIX0136${qrCode}52040000530398654${String(amount.length).padStart(2, '0')}${amount}5802BR5913BORA OU VAMO6009SALVADOR62070503***6304ABCD`;
  }

  private buildBoletoBarcode(amountCents: number): string {
    const padded = String(amountCents).padStart(10, '0');
    return `23793.38128 60000.000003 00000.000400 1 8434${padded}`;
  }

  private toStatusDto(payment: PaymentRow) {
    return {
      id: payment.id,
      registrationId: payment.registrationId,
      method: payment.method,
      status: payment.status,
      amountCents: payment.amountCents,
      feeCents: payment.feeCents,
      discountCents: payment.discountCents,
      pixPayload: payment.pixPayload,
      boletoUrl: payment.boletoUrl,
      boletoBarcode: payment.boletoBarcode,
      createdAt: payment.createdAt.toISOString(),
      updatedAt: payment.updatedAt.toISOString(),
    };
  }

  private toCheckoutDto(payment: PaymentRow) {
    return {
      ...this.toStatusDto(payment),
      redirectUrl: null,
    };
  }
}
