import { Logger, UnauthorizedException } from "@nestjs/common";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import {
  CreateChargeInput,
  GatewayCharge,
  GatewayChargeStatus,
  GatewayWebhookEvent,
  PaymentGateway,
  PaymentGatewayError,
  RefundChargeInput,
  RefundChargeResult,
  WebhookRequest,
} from "./payment-gateway";

export interface MercadoPagoOptions {
  /** Access Token da aplicação (`APP_USR-...`). Só no backend. */
  accessToken: string;
  /** Public Key usada pelo MercadoPago.js para tokenizar o cartão. */
  publicKey: string | null;
  /** Assinatura secreta do webhook, gerada no painel da aplicação. */
  webhookSecret: string;
  /** Nome na fatura do cartão. */
  statementDescriptor: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

type Json = Record<string, unknown>;

/**
 * Cliente da API de Orders do Mercado Pago (Checkout Transparente):
 * https://api.mercadopago.com/v1/orders. Um pedido com um único pagamento
 * de cartão de crédito por inscrição, em modo automático (autoriza e
 * captura na mesma chamada).
 */
export class MercadoPagoGateway implements PaymentGateway {
  readonly provider = "mercadopago";
  readonly publicKey: string | null;

  private readonly logger = new Logger(MercadoPagoGateway.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: MercadoPagoOptions) {
    this.publicKey = options.publicKey;
    this.baseUrl = (options.baseUrl ?? "https://api.mercadopago.com").replace(
      /\/$/,
      "",
    );
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createCharge(input: CreateChargeInput): Promise<GatewayCharge> {
    if (input.method !== "credit_card") {
      throw new PaymentGatewayError(
        "Mercado Pago está ligado só para cartão de crédito",
        null,
        null,
      );
    }
    if (!input.card?.token || !input.card.paymentMethodId) {
      // Sem a bandeira (`payment_method.id`) o Mercado Pago recusa o pedido.
      throw new PaymentGatewayError("Dados do cartão ausentes", 400, null);
    }

    const amount = this.toDecimal(input.amountCents);
    const document = input.customer.document.replace(/\D/g, "");
    const [firstName, ...rest] = input.customer.name.trim().split(/\s+/);

    const body: Json = {
      type: "online",
      processing_mode: "automatic",
      total_amount: amount,
      external_reference: input.paymentId,
      description: input.description.slice(0, 150),
      payer: {
        email: input.customer.email,
        first_name: firstName,
        ...(rest.length ? { last_name: rest.join(" ") } : {}),
        ...(document
          ? {
              identification: {
                type: document.length > 11 ? "CNPJ" : "CPF",
                number: document,
              },
            }
          : {}),
      },
      transactions: {
        payments: [
          {
            amount,
            payment_method: {
              id: input.card.paymentMethodId,
              type: "credit_card",
              token: input.card.token,
              installments: input.card.installments,
              statement_descriptor: this.options.statementDescriptor.slice(
                0,
                13,
              ),
            },
          },
        ],
      },
    };

    try {
      const order = await this.request("POST", "/v1/orders", body, {
        "X-Idempotency-Key": input.idempotencyKey,
      });
      return this.toCharge(order);
    } catch (error) {
      // Cartão recusado volta como 402 com o pedido em `data`: é uma
      // cobrança que falhou, não um erro de comunicação.
      if (error instanceof PaymentGatewayError && error.statusCode === 402) {
        const data = this.obj(this.obj(error.raw).data);
        if (this.str(data.id)) {
          return { ...this.toCharge(data), status: "failed" };
        }
      }
      throw error;
    }
  }

  async getCharge(gatewayPaymentId: string): Promise<GatewayCharge> {
    const order = await this.request(
      "GET",
      `/v1/orders/${encodeURIComponent(gatewayPaymentId)}`,
    );
    return this.toCharge(order);
  }

  async refundCharge(input: RefundChargeInput): Promise<RefundChargeResult> {
    if (!input.gatewayPaymentId) {
      throw new PaymentGatewayError(
        "Estorno no Mercado Pago exige o id do pedido",
        null,
        null,
      );
    }
    // Corpo vazio = estorno total do pedido. Parcial informa a transação.
    const body: Json =
      input.amountCents != null
        ? {
            transactions: [
              {
                id: input.gatewayChargeId,
                amount: this.toDecimal(input.amountCents),
              },
            ],
          }
        : {};

    const order = await this.request(
      "POST",
      `/v1/orders/${encodeURIComponent(input.gatewayPaymentId)}/refund`,
      body,
      { "X-Idempotency-Key": input.idempotencyKey ?? randomUUID() },
    );

    const refunds = this.refundsOf(order);
    const last = this.obj(refunds[refunds.length - 1]);
    const refundStatus = this.str(last.status);
    const orderStatus = this.str(order.status);
    const detail = this.str(order.status_detail);

    let status: RefundChargeResult["status"];
    if (refundStatus === "failed" || refundStatus === "rejected") {
      status = "failed";
    } else if (
      refundStatus === "processed" ||
      (!refundStatus &&
        (orderStatus === "refunded" || detail === "partially_refunded"))
    ) {
      status = "refunded";
    } else {
      // Em processamento: o webhook do pedido conclui o estorno.
      status = "pending";
    }

    return {
      status,
      gatewayRefundId: this.str(last.id) ?? undefined,
      raw: order,
    };
  }

  parseWebhook(request: WebhookRequest): GatewayWebhookEvent {
    const payload = this.obj(request.body);
    const data = this.obj(payload.data);
    const query = request.query ?? {};
    const queryId = this.str(query["data.id"]) ?? this.str(query.data_id);
    const dataId = queryId ?? this.str(data.id);

    this.assertSignature(request, dataId);

    const type = this.str(payload.type) ?? this.str(query.type) ?? "";
    const action = this.str(payload.action) ?? type;
    if (type !== "order" || !dataId) {
      return { kind: "ignored", type: action };
    }

    const status = this.str(data.status);
    const detail = this.str(data.status_detail);
    const refunded = status === "refunded" || action === "order.refunded";
    const partial = detail === "partially_refunded";
    if (refunded || partial) {
      const payments = this.paymentsOf(data);
      const refundedCents = this.refundsOf(data).reduce<number>(
        (sum, refund) => sum + (this.cents(this.obj(refund).amount) ?? 0),
        0,
      );
      return {
        kind: "refund",
        gatewayPaymentId: dataId,
        gatewayChargeId: this.str(this.obj(payments[0]).id) ?? "",
        status: partial && !refunded ? "partially_refunded" : "refunded",
        amountCents: refundedCents > 0 ? refundedCents : null,
        type: action,
        raw: payload,
      };
    }

    return { kind: "charge", gatewayPaymentId: dataId, type: action };
  }

  /**
   * Confere o header `x-signature` (`ts=...,v1=...`): HMAC-SHA256 em hex da
   * assinatura secreta sobre `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`.
   * Partes ausentes na notificação saem do modelo.
   */
  private assertSignature(request: WebhookRequest, dataId: string | null) {
    const header = this.header(request.headers["x-signature"]);
    const requestId = this.header(request.headers["x-request-id"]);
    const parts = new Map<string, string>();
    for (const piece of (header ?? "").split(",")) {
      const index = piece.indexOf("=");
      if (index > 0) {
        parts.set(piece.slice(0, index).trim(), piece.slice(index + 1).trim());
      }
    }
    const ts = parts.get("ts");
    const v1 = parts.get("v1");
    if (!ts || !v1 || !/^[0-9a-f]+$/i.test(v1)) {
      throw new UnauthorizedException("Webhook não autorizado");
    }

    const manifest = (id: string | null) =>
      `${id ? `id:${id};` : ""}${
        requestId ? `request-id:${requestId};` : ""
      }ts:${ts};`;
    const received = Buffer.from(v1.toLowerCase(), "hex");
    // O id alfanumérico entra em minúsculas no modelo assinado; aceitar as
    // duas formas não enfraquece a verificação, porque ambas exigem a chave.
    const candidates = new Set([manifest(dataId)]);
    if (dataId) candidates.add(manifest(dataId.toLowerCase()));

    for (const candidate of candidates) {
      const expected = createHmac("sha256", this.options.webhookSecret)
        .update(candidate)
        .digest();
      if (
        expected.length === received.length &&
        timingSafeEqual(expected, received)
      ) {
        return;
      }
    }
    throw new UnauthorizedException("Webhook não autorizado");
  }

  private toCharge(order: Json): GatewayCharge {
    const payments = this.paymentsOf(order);
    const payment = this.obj(payments[payments.length - 1]);
    const status = this.mapStatus(
      this.str(order.status),
      this.str(order.status_detail),
    );
    const reference = this.str(order.external_reference);

    return {
      gatewayPaymentId: this.str(order.id) ?? "",
      gatewayChargeId: this.str(payment.id),
      status,
      amountCents:
        this.cents(order.total_paid_amount) ??
        this.cents(payment.paid_amount) ??
        this.cents(order.total_amount),
      pixPayload: null,
      pixExpiresAt: null,
      failureReason:
        status === "failed"
          ? this.failureReason(
              this.str(payment.status_detail) ?? this.str(order.status_detail),
            )
          : null,
      paymentId: reference,
      raw: order,
    };
  }

  private mapStatus(
    status: string | null,
    detail: string | null,
  ): GatewayChargeStatus {
    switch (status) {
      case "processed":
        // Reembolso parcial mantém o pedido em `processed`.
        return detail === "refunded" ? "refunded" : "paid";
      case "refunded":
        return "refunded";
      case "failed":
        return "failed";
      case "canceled":
      case "cancelled":
      case "expired":
        return "cancelled";
      default:
        // created, processing, action_required, in_review...: o webhook
        // conclui quando o pedido mudar de estado.
        return "pending";
    }
  }

  private failureReason(detail: string | null): string {
    switch (detail) {
      case "insufficient_amount":
      case "cc_rejected_insufficient_amount":
        return "Cartão sem limite disponível";
      case "bad_filled_security_code":
      case "cc_rejected_bad_filled_security_code":
        return "Código de segurança inválido";
      case "bad_filled_date":
      case "cc_rejected_bad_filled_date":
        return "Validade do cartão inválida";
      case "bad_filled_card_number":
      case "cc_rejected_bad_filled_card_number":
        return "Número do cartão inválido";
      case "call_for_authorize":
      case "cc_rejected_call_for_authorize":
        return "O banco pede que você autorize a compra antes de tentar de novo";
      case "max_attempts_exceeded":
      case "cc_rejected_max_attempts":
        return "Limite de tentativas atingido. Use outro cartão";
      default:
        return "Pagamento recusado";
    }
  }

  private paymentsOf(order: Json): unknown[] {
    const payments = this.obj(order.transactions).payments;
    return Array.isArray(payments) ? payments : [];
  }

  private refundsOf(order: Json): unknown[] {
    const refunds = this.obj(order.transactions).refunds;
    return Array.isArray(refunds) ? refunds : [];
  }

  private async request(
    method: "GET" | "POST",
    path: string,
    body?: Json,
    headers?: Record<string, string>,
  ): Promise<Json> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.options.accessToken}`,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      this.logger.error(
        `Mercado Pago ${method} ${path} sem resposta: ${
          error instanceof Error ? error.message : "erro"
        }`,
      );
      throw new PaymentGatewayError(
        "Gateway de pagamento indisponível",
        null,
        null,
      );
    }

    const text = await response.text();
    let json: Json = {};
    try {
      json = text ? (JSON.parse(text) as Json) : {};
    } catch {
      json = { raw: text };
    }

    if (!response.ok) {
      const errors = Array.isArray(json.errors) ? json.errors : [];
      const message =
        this.str(this.obj(errors[0]).message) ??
        this.str(json.message) ??
        `HTTP ${response.status}`;
      // Nunca logar o corpo enviado: contém token de cartão e CPF.
      this.logger.warn(
        `Mercado Pago ${method} ${path} respondeu ${response.status}: ${message}`,
      );
      throw new PaymentGatewayError(message, response.status, json);
    }

    return json;
  }

  /** Centavos para o decimal em texto que a API pede ("129.90"). */
  private toDecimal(cents: number): string {
    return (cents / 100).toFixed(2);
  }

  /** Valor da API (texto ou número em reais) para centavos. */
  private cents(value: unknown): number | null {
    const parsed =
      typeof value === "number"
        ? value
        : typeof value === "string" && value.trim()
          ? Number(value)
          : NaN;
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
  }

  private header(value: string | string[] | undefined): string | null {
    const first = Array.isArray(value) ? value[0] : value;
    return first && first.length > 0 ? first : null;
  }

  private obj(value: unknown): Json {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Json)
      : {};
  }

  private str(value: unknown): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
  }
}
