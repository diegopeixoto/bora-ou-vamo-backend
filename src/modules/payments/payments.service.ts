import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CouponType,
  EventStatus,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RegistrationStatus,
} from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentFeesService } from '../payment-fees/payment-fees.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../email/email.service';
import { normalizeCheckoutConfig } from '../organizer/checkout/checkout-config';
import { assignBibIfNeeded } from '../registrations/bib-assignment';
import { ReservationService } from '../reservations/reservation.service';
import {
  GatewayCharge,
  GatewayChargeStatus,
  PAYMENT_GATEWAYS,
  PAYMENT_REFUND_EVENT_HANDLER,
  PaymentGateway,
  PaymentGatewayRegistry,
  PaymentGatewayError,
  PaymentRefundEventHandler,
  WebhookRequest,
} from './gateway/payment-gateway';
import {
  CheckoutBillingAddress,
  CheckoutRequestDto,
  PaymentQuoteRequestDto,
  ValidateCouponRequestDto,
} from './dto/payments.dto';

/** Prefixo de `Payment.failureReason` para pagamento aprovado que não virou inscrição e precisa de estorno. */
export const REFUND_DUE_PREFIX = 'refund_due:';

/** Dados que só quem chama o checkout conhece (comprador e cartão). */
export interface CheckoutGatewayContext {
  customer?: { name: string; email: string; document: string; phone: string };
  card?: {
    token?: string;
    installments?: number;
    billingAddress?: CheckoutBillingAddress;
    /** Bandeira no gateway do cartão (exigida pelo Mercado Pago). */
    paymentMethodId?: string;
    issuerId?: string;
  };
}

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
    private readonly reservations: ReservationService,
    @Inject(PAYMENT_GATEWAYS)
    private readonly gateways: PaymentGatewayRegistry,
    private readonly paymentFees: PaymentFeesService,
    @Optional()
    @Inject(PAYMENT_REFUND_EVENT_HANDLER)
    private readonly refundHandler?: PaymentRefundEventHandler,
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
        dto.installments,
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
      inscriptionCents = distance
        ? await this.resolveInscriptionCents(dto.eventId, distance.priceCents)
        : 0;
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
    context: CheckoutGatewayContext = {},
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
        user: { include: { profile: true } },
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

    if (registration.payment?.status === PaymentStatus.PAID) {
      // Nunca apagar um pagamento já pago para criar outro por cima.
      throw new BadRequestException('Esta inscrição já foi paga');
    }

    if (!registration.distanceId) {
      throw new BadRequestException('Inscrição sem distância');
    }

    const extraIds = dto.extraIds?.length
      ? dto.extraIds
      : this.readStoredExtraIds(registration.extras);

    // A taxa do cartão depende da faixa de parcelas, então as parcelas
    // entram na cotação. A validação do limite fica em resolveCard.
    const installments =
      dto.method === PaymentMethod.CARD
        ? (context.card?.installments ?? dto.installments ?? 1)
        : 1;

    const quote = await this.computeQuote(
      registration.eventId,
      registration.distanceId,
      dto.method,
      dto.couponCode,
      extraIds,
      installments,
      registration.lotId,
    );

    const coupon = dto.couponCode
      ? await this.findValidCoupon(dto.couponCode, registration.eventId)
      : null;

    this.assertMethodAccepted(registration.event, dto.method);

    const gateway = this.gatewayFor(dto.method);
    const real = gateway.provider !== 'sandbox';
    if (real && dto.method === PaymentMethod.BOLETO) {
      throw new BadRequestException(
        'Boleto ainda não está disponível. Pague com Pix ou cartão.',
      );
    }

    const card =
      dto.method === PaymentMethod.CARD
        ? this.resolveCard(
            dto,
            context,
            registration.event.maxCardInstallments,
            gateway.provider,
          )
        : null;
    const customer = this.resolveCustomer(registration, context, real);

    // Todo pagamento nasce PENDING. Só vira PAID por confirmação do
    // gateway: na resposta síncrona do cartão ou no webhook, sempre depois
    // de consultar o pedido direto no gateway.
    const payment = await this.prisma.$transaction(async (tx) => {
      if (registration.payment) {
        await tx.payment.delete({ where: { id: registration.payment.id } });
      }

      const created = await tx.payment.create({
        data: {
          registrationId: registration.id,
          method: dto.method,
          status: PaymentStatus.PENDING,
          amountCents: quote.totalCents,
          feeCents: quote.feeCents,
          discountCents: quote.discountCents,
          gatewayProvider: gateway.provider,
          idempotencyKey: idempotencyKey.trim(),
          installments:
            dto.method === PaymentMethod.CARD
              ? (card?.installments ?? installments)
              : null,
          couponId: coupon?.id,
        },
      });
      // A vaga fica reservada pelo prazo do meio de pagamento escolhido.
      await this.reservations.extendHoldForPayment(tx, registration.id, dto.method);
      return created;
    });

    if (quote.totalCents <= 0) {
      // Cupom de 100%: não há o que cobrar no gateway.
      await this.applyGatewayStatus(payment.id, 'paid');
      return this.toCheckoutDto(await this.loadPaymentRow(payment.id));
    }

    let charge: GatewayCharge;
    try {
      charge = await gateway.createCharge({
        paymentId: payment.id,
        registrationId: registration.id,
        amountCents: quote.totalCents,
        description: `Inscrição ${registration.event.title}${
          registration.distance ? ` · ${registration.distance.label}` : ''
        }`,
        method: dto.method === PaymentMethod.CARD ? 'credit_card' : 'pix',
        customer,
        idempotencyKey: payment.id,
        pix:
          dto.method === PaymentMethod.PIX
            ? { expiresInSeconds: this.pixExpiresInSeconds() }
            : undefined,
        card: card ?? undefined,
      });
    } catch (error) {
      // Sem cobrança criada: remove o registro para a próxima tentativa
      // poder reutilizar a mesma Idempotency-Key.
      await this.prisma.payment
        .delete({ where: { id: payment.id } })
        .catch(() => undefined);
      throw this.toHttpError(error);
    }

    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        gatewayPaymentId: charge.gatewayPaymentId,
        gatewayChargeId: charge.gatewayChargeId,
        pixPayload: charge.pixPayload,
        pixExpiresAt: charge.pixExpiresAt,
        failureReason: charge.failureReason,
        ...(!real && dto.method === PaymentMethod.BOLETO
          ? {
              boletoUrl: `https://boleto.sandbox.boraouvamo.local/${registration.id}`,
              boletoBarcode: this.buildBoletoBarcode(quote.totalCents),
            }
          : {}),
      },
    });

    if (charge.status !== 'pending') {
      await this.applyGatewayStatus(payment.id, charge.status, {
        failureReason: charge.failureReason,
      });
    }

    if (charge.status === 'failed' || charge.status === 'cancelled') {
      throw new HttpException(
        {
          code: 'PAYMENT_DECLINED',
          message:
            dto.method === PaymentMethod.CARD
              ? 'Pagamento recusado pelo banco emissor do cartão.'
              : 'Não foi possível gerar a cobrança. Tente novamente.',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return this.toCheckoutDto(await this.loadPaymentRow(payment.id));
  }

  /** Dados públicos que o front precisa para pagar (ex.: tokenizar cartão). */
  gatewayPublicInfo() {
    const card = this.gateways.forMethod('credit_card');
    return {
      // Provedor do Pix (o padrão) e o do cartão, que pode ser outro.
      provider: this.gateways.forMethod('pix').provider,
      cardProvider: card.provider,
      cardPublicKey: card.publicKey,
      boletoAvailable: this.gateways.sandboxOnly,
    };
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
    headers: Record<string, string | string[] | undefined> = {},
    query: Record<string, unknown> = {},
  ) {
    // Cada provedor real autentica e interpreta o próprio webhook, mesmo
    // que hoje não cobre nenhum meio (pagamentos antigos ainda avisam).
    const gateway = provider !== 'sandbox' ? this.gateways.byProvider(provider) : null;
    if (gateway) {
      return this.gatewayWebhook(gateway, { headers, body, rawBody, query });
    }

    this.verifyWebhookAuthenticity(provider, rawBody, signature);

    const payload = (body ?? {}) as {
      paymentId?: string;
      gatewayPaymentId?: string;
      status?: string;
    };

    const payment = await this.prisma.payment.findFirst({
      where: {
        // Um aviso de provider genérico/sandbox nunca pode confirmar uma
        // cobrança criada no gateway real.
        gatewayProvider: provider,
        OR: [
          payload.paymentId ? { id: payload.paymentId } : undefined,
          payload.gatewayPaymentId
            ? { gatewayPaymentId: payload.gatewayPaymentId }
            : undefined,
        ].filter(Boolean) as Prisma.PaymentWhereInput[],
      },
    });

    if (!payment) {
      throw new NotFoundException('Pagamento não encontrado');
    }

    const nextStatus = this.mapWebhookStatus(payload.status);
    if (!nextStatus) {
      throw new BadRequestException('Status de webhook inválido');
    }

    await this.applyGatewayStatus(
      payment.id,
      nextStatus === PaymentStatus.PAID
        ? 'paid'
        : nextStatus === PaymentStatus.FAILED
          ? 'failed'
          : 'cancelled',
    );
    return { success: true };
  }

  /**
   * Webhook do gateway real. O corpo recebido serve só de gatilho: o estado
   * que vale é o que o gateway devolve quando consultamos o pedido com a
   * nossa chave secreta.
   */
  private async gatewayWebhook(
    gateway: PaymentGateway,
    request: WebhookRequest,
  ) {
    const event = gateway.parseWebhook(request);

    if (event.kind === 'ignored') {
      return { success: true };
    }

    if (event.kind === 'refund') {
      if (this.refundHandler) {
        await this.refundHandler.handleGatewayRefundEvent({
          gatewayPaymentId: event.gatewayPaymentId,
          gatewayChargeId: event.gatewayChargeId,
          status: event.status,
          amountCents: event.amountCents,
          raw: event.raw,
        });
      } else {
        this.logger.warn(
          `Evento de estorno ${event.type} recebido para ${event.gatewayPaymentId}, sem handler registrado`,
        );
      }
      return { success: true };
    }

    await this.syncWithGateway(event.gatewayPaymentId, gateway.provider);
    return { success: true };
  }

  /** Consulta o pedido no gateway e aplica o estado no pagamento local. */
  async syncWithGateway(gatewayPaymentId: string, provider: string) {
    const gateway = this.gateways.byProvider(provider);
    if (!gateway) {
      throw new ServiceUnavailableException(
        `Gateway "${provider}" não está configurado`,
      );
    }
    let charge: GatewayCharge;
    try {
      charge = await gateway.getCharge(gatewayPaymentId);
    } catch (error) {
      throw this.toHttpError(error);
    }

    const payment = await this.prisma.payment.findFirst({
      where: {
        // Um provedor nunca confirma a cobrança criada em outro.
        gatewayProvider: gateway.provider,
        OR: [
          { gatewayPaymentId: charge.gatewayPaymentId },
          // O webhook pode chegar antes de gravarmos o id do pedido.
          ...(charge.paymentId && this.isUuid(charge.paymentId)
            ? [{ id: charge.paymentId, gatewayPaymentId: null }]
            : []),
        ],
      },
    });

    if (!payment) {
      // Pedido que não é nosso (ou de outro ambiente): confirma o
      // recebimento para o gateway não ficar reenviando.
      this.logger.warn(
        `Webhook para pedido desconhecido ${charge.gatewayPaymentId}`,
      );
      return null;
    }

    if (
      charge.status === 'paid' &&
      (charge.amountCents == null || charge.amountCents < payment.amountCents)
    ) {
      this.logger.error(
        `Pedido ${charge.gatewayPaymentId} pago com valor ${charge.amountCents} menor que o esperado ${payment.amountCents}; inscrição não confirmada`,
      );
      return payment.id;
    }

    if (!payment.gatewayPaymentId || !payment.gatewayChargeId) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          gatewayPaymentId: charge.gatewayPaymentId,
          gatewayChargeId: charge.gatewayChargeId,
        },
      });
    }

    await this.applyGatewayStatus(payment.id, charge.status, {
      failureReason: charge.failureReason,
    });
    return payment.id;
  }

  /**
   * Único ponto em que um estado vindo do gateway altera pagamento e
   * inscrição. Idempotente: chamadas repetidas ou concorrentes (resposta
   * síncrona + webhook) confirmam a inscrição uma vez só.
   */
  async applyGatewayStatus(
    paymentId: string,
    status: GatewayChargeStatus,
    details: { failureReason?: string | null } = {},
  ): Promise<{ changed: boolean }> {
    if (status === 'pending') return { changed: false };

    if (status === 'refunded') {
      // Estorno é tratado pelo handler de reembolso, não por aqui.
      return { changed: false };
    }

    if (status === 'paid') {
      const confirmed = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.payment.updateMany({
          where: {
            id: paymentId,
            status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED, PaymentStatus.CANCELLED] },
          },
          data: { status: PaymentStatus.PAID, failureReason: null },
        });
        if (updated.count === 0) return false;

        const payment = await tx.payment.findUniqueOrThrow({
          where: { id: paymentId },
        });

        // A reserva de vagas confirma a inscrição. Se o prazo já tinha
        // vencido, ela só volta se ainda houver vaga; sem vaga o pagamento
        // fica PAID com a inscrição cancelada, marcado para estorno.
        const result = await this.reservations.confirmPaid(
          tx,
          payment.registrationId,
          payment.amountCents,
        );
        if (!result.confirmed) {
          await tx.payment.update({
            where: { id: paymentId },
            data: { failureReason: `${REFUND_DUE_PREFIX}${result.reason}` },
          });
          this.logger.warn(
            `Pagamento ${paymentId} aprovado sem vaga para a inscrição ${payment.registrationId} (${result.reason}): estorno pendente`,
          );
          return false;
        }
        await assignBibIfNeeded(tx, payment.registrationId);
        if (payment.couponId) {
          await tx.coupon.update({
            where: { id: payment.couponId },
            data: { usedCount: { increment: 1 } },
          });
        }
        return true;
      });

      if (confirmed) {
        await this.notifyPaidPurchase(paymentId);
      }
      return { changed: confirmed };
    }

    const nextStatus =
      status === 'failed' ? PaymentStatus.FAILED : PaymentStatus.CANCELLED;
    const changed = await this.prisma.$transaction(async (tx) => {
      // Pagamento já pago nunca volta para falho/cancelado por aqui.
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: PaymentStatus.PENDING },
        data: {
          status: nextStatus,
          failureReason: details.failureReason ?? null,
        },
      });
      return updated.count > 0;
    });
    return { changed };
  }

  private loadPaymentRow(id: string) {
    return this.prisma.payment.findUniqueOrThrow({
      where: { id },
      include: { registration: true, coupon: true },
    });
  }

  private pixExpiresInSeconds() {
    const value = Number(this.config.get('PIX_EXPIRES_IN_SECONDS') ?? 900);
    return Number.isFinite(value) && value >= 60 ? Math.floor(value) : 900;
  }

  private isUuid(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  private resolveCard(
    dto: CheckoutRequestDto,
    context: CheckoutGatewayContext,
    maxInstallments: number,
    provider: string,
  ) {
    const real = provider !== 'sandbox';
    const installments = context.card?.installments ?? dto.installments ?? 1;
    if (
      !Number.isInteger(installments) ||
      installments < 1 ||
      installments > Math.max(1, maxInstallments)
    ) {
      throw new BadRequestException('Número de parcelas inválido');
    }

    const token = context.card?.token ?? dto.cardToken;
    const billingAddress = context.card?.billingAddress ?? dto.billingAddress;

    if (!real) {
      return token && billingAddress
        ? { token, installments, billingAddress: this.toGatewayAddress(billingAddress) }
        : null;
    }

    if (!token?.trim()) {
      throw new BadRequestException('Dados do cartão ausentes');
    }
    if (!billingAddress) {
      throw new BadRequestException('Informe o endereço de cobrança do cartão');
    }
    const paymentMethodId = (
      context.card?.paymentMethodId ?? dto.cardPaymentMethodId
    )?.trim();
    const issuerId = (context.card?.issuerId ?? dto.cardIssuerId)?.trim();
    if (provider === 'mercadopago' && !paymentMethodId) {
      // O Mercado Pago só aceita o token junto com a bandeira do cartão.
      throw new BadRequestException('Bandeira do cartão não identificada');
    }
    return {
      token: token.trim(),
      installments,
      billingAddress: this.toGatewayAddress(billingAddress),
      ...(paymentMethodId ? { paymentMethodId } : {}),
      ...(issuerId ? { issuerId } : {}),
    };
  }

  private toGatewayAddress(address: CheckoutBillingAddress) {
    const state = address.state.trim().toUpperCase();
    const zipCode = address.zipCode.replace(/\D/g, '');
    if (zipCode.length !== 8) {
      throw new BadRequestException('CEP de cobrança inválido');
    }
    if (!/^[A-Z]{2}$/.test(state)) {
      throw new BadRequestException('UF de cobrança inválida');
    }
    return {
      line1: [address.number, address.street, address.neighborhood]
        .map((part) => part.trim().replace(/,/g, ' '))
        .join(', ')
        .slice(0, 256),
      line2: address.complement?.trim() || undefined,
      zipCode,
      city: address.city.trim(),
      state,
      country: 'BR',
    };
  }

  private resolveCustomer(
    registration: {
      athleteProfile: Prisma.JsonValue | null;
      user: {
        email: string;
        phone: string | null;
        profile: { name: string } | null;
      };
    },
    context: CheckoutGatewayContext,
    real: boolean,
  ) {
    const stored =
      registration.athleteProfile &&
      typeof registration.athleteProfile === 'object' &&
      !Array.isArray(registration.athleteProfile)
        ? (registration.athleteProfile as Record<string, unknown>)
        : {};
    const text = (value: unknown) =>
      typeof value === 'string' && value.trim() ? value.trim() : null;

    const name =
      context.customer?.name ??
      text(stored.name) ??
      registration.user.profile?.name ??
      '';
    const email =
      context.customer?.email ?? text(stored.email) ?? registration.user.email;
    const document = (
      context.customer?.document ??
      text(stored.cpf) ??
      ''
    ).replace(/\D/g, '');
    let phone = (
      context.customer?.phone ??
      text(stored.phone) ??
      registration.user.phone ??
      ''
    ).replace(/\D/g, '');
    if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);

    if (real) {
      if (document.length !== 11 && document.length !== 14) {
        throw new BadRequestException('Informe o CPF para concluir o pagamento');
      }
      if (phone.length !== 10 && phone.length !== 11) {
        throw new BadRequestException(
          'Informe um telefone com DDD para concluir o pagamento',
        );
      }
      if (name.length < 3) {
        throw new BadRequestException('Informe o nome completo');
      }
    }

    return { name, email, document, phone };
  }

  /** Gateway que cobra o meio; boleto segue o provedor padrão (o do Pix). */
  private gatewayFor(method: PaymentMethod): PaymentGateway {
    return this.gateways.forMethod(
      method === PaymentMethod.CARD ? 'credit_card' : 'pix',
    );
  }

  private toHttpError(error: unknown) {
    if (error instanceof HttpException) return error;
    if (error instanceof PaymentGatewayError) {
      if (
        error.statusCode != null &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 401 &&
        error.statusCode !== 403 &&
        error.statusCode !== 429
      ) {
        // Dados recusados pelo gateway (cartão/token inválido, CPF etc.).
        return new HttpException(
          {
            code: 'PAYMENT_REJECTED',
            message:
              'Não foi possível processar o pagamento. Confira os dados e tente de novo.',
          },
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      return new ServiceUnavailableException(
        'Pagamento temporariamente indisponível. Tente novamente em instantes.',
      );
    }
    this.logger.error(
      `Erro inesperado no gateway: ${error instanceof Error ? error.message : 'erro'}`,
    );
    return new ServiceUnavailableException(
      'Pagamento temporariamente indisponível. Tente novamente em instantes.',
    );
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
    // Recibo: o valor da inscrição (já com cupom e extras) e a taxa do meio
    // de pagamento aparecem separados.
    const valorInscricao = this.formatBrl(
      Math.max(payment.amountCents - payment.feeCents, 0),
    );
    const taxaPagamento = this.formatBrl(payment.feeCents);
    const parcelas = payment.installments ?? 1;
    const pagamento =
      payment.method === PaymentMethod.CARD && parcelas > 1
        ? `Cartão · ${parcelas}x de ${this.formatBrl(
            Math.round(payment.amountCents / parcelas),
          )}`
        : this.methodLabel(payment.method);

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
          valorInscricao,
          taxaPagamento,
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
    installments?: number,
    lotId?: string | null,
  ) {
    const distance = await this.prisma.eventDistance.findFirst({
      where: { id: distanceId, eventId },
      include: { event: true },
    });

    if (!distance) {
      throw new NotFoundException('Distância não encontrada');
    }

    const inscriptionCents = await this.resolveInscriptionCents(
      eventId,
      distance.priceCents,
      lotId,
    );
    const extrasCents = await this.sumPublishedExtras(eventId, extraIds);
    const coupon = couponCode
      ? await this.findValidCoupon(couponCode, eventId)
      : null;

    if (coupon && !distance.event.allowCoupons) {
      throw new BadRequestException('Cupons não são aceitos neste evento');
    }

    const discountCents = coupon ? this.calcDiscount(coupon, inscriptionCents) : 0;
    // O custo do gateway para este meio e parcelas é pago pelo comprador,
    // conforme a tabela do provedor configurada no admin (PaymentFeeRule).
    const baseCents = Math.max(inscriptionCents - discountCents, 0) + extrasCents;
    const feeCents = await this.paymentFees.buyerFeeCents({
      // Taxa do provedor que vai cobrar este meio, não a do padrão.
      provider: this.gatewayFor(method).provider,
      method,
      installments,
      baseCents,
    });
    const totalCents = baseCents + feeCents;

    return { inscriptionCents, discountCents, feeCents, totalCents, coupon, extrasCents };
  }

  /**
   * Valor da inscrição: o preço do lote. Inscrição já criada paga o lote em
   * que entrou; cotação antes da inscrição usa o lote aberto. O preço do
   * percurso só vale para evento sem lote à venda.
   */
  async resolveInscriptionCents(
    eventId: string,
    distancePriceCents: number,
    lotId?: string | null,
  ): Promise<number> {
    const lot = lotId
      ? await this.prisma.eventLot.findFirst({
          where: { id: lotId, eventId },
          select: { priceCents: true },
        })
      : await this.prisma.eventLot.findFirst({
          where: { eventId, status: LotStatus.ACTIVE },
          orderBy: { number: 'asc' },
          select: { priceCents: true },
        });
    return lot?.priceCents ?? distancePriceCents;
  }

  computeCheckoutQuote(
    eventId: string,
    distanceId: string,
    method: PaymentMethod,
    couponCode?: string,
    extraIds?: string[],
    installments?: number,
  ) {
    return this.computeQuote(
      eventId,
      distanceId,
      method,
      couponCode,
      extraIds,
      installments,
    );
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
      pixExpiresAt: payment.pixExpiresAt?.toISOString() ?? null,
      installments: payment.installments,
      failureReason: payment.failureReason,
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
