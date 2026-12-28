import { MercadoPagoGateway } from "./mercadopago.gateway";
import { PagarmeGateway } from "./pagarme.gateway";
import {
  GatewayMethod,
  PaymentGateway,
  PaymentGatewayRegistry,
} from "./payment-gateway";
import { SandboxGateway } from "./sandbox.gateway";

export const PAYMENT_PROVIDERS = ["sandbox", "pagarme", "mercadopago"] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];

/** Meios que cada provedor cobra hoje. */
export const PROVIDER_METHODS: Record<PaymentProviderName, GatewayMethod[]> = {
  sandbox: ["pix", "credit_card"],
  pagarme: ["pix", "credit_card"],
  mercadopago: ["credit_card"],
};

type Env = (key: string) => string | undefined;

const read = (env: Env, key: string) => (env(key) ?? "").trim();

/**
 * Provedor de cada meio: `PAYMENT_PROVIDER_PIX` / `PAYMENT_PROVIDER_CARD`
 * quando definidos, senão `PAYMENT_PROVIDER` (padrão `sandbox`).
 */
export function resolvePaymentRoutes(env: Env): Record<GatewayMethod, string> {
  const fallback = read(env, "PAYMENT_PROVIDER") || "sandbox";
  return {
    pix: read(env, "PAYMENT_PROVIDER_PIX") || fallback,
    credit_card: read(env, "PAYMENT_PROVIDER_CARD") || fallback,
  };
}

export function isPagarmeConfigured(env: Env): boolean {
  return Boolean(
    read(env, "PAGARME_SECRET_KEY") &&
    read(env, "PAGARME_WEBHOOK_USER") &&
    read(env, "PAGARME_WEBHOOK_PASSWORD"),
  );
}

export function isMercadoPagoConfigured(env: Env): boolean {
  return Boolean(
    read(env, "MERCADOPAGO_ACCESS_TOKEN") &&
    read(env, "MERCADOPAGO_WEBHOOK_SECRET"),
  );
}

/**
 * Monta o registro. Além dos provedores que cobram algum meio, entra todo
 * provedor com credenciais no ambiente: assim um pagamento antigo continua
 * recebendo webhook e estorno depois que o meio troca de provedor.
 */
export function buildPaymentGatewayRegistry(env: Env): PaymentGatewayRegistry {
  const routes = resolvePaymentRoutes(env);
  const wanted = new Set(Object.values(routes));
  const gateways: PaymentGateway[] = [
    // O sandbox nunca cobra de verdade; em produção ele recusa criar
    // cobrança em vez de entregar um Pix fictício ao atleta.
    new SandboxGateway(read(env, "NODE_ENV") !== "production"),
  ];

  if (wanted.has("pagarme") || isPagarmeConfigured(env)) {
    gateways.push(
      new PagarmeGateway({
        secretKey: read(env, "PAGARME_SECRET_KEY"),
        publicKey: read(env, "PAGARME_PUBLIC_KEY") || null,
        webhookUser: read(env, "PAGARME_WEBHOOK_USER"),
        webhookPassword: read(env, "PAGARME_WEBHOOK_PASSWORD"),
        baseUrl: read(env, "PAGARME_BASE_URL") || undefined,
        statementDescriptor:
          read(env, "PAGARME_STATEMENT_DESCRIPTOR") || "BORAOUVAMO",
      }),
    );
  }

  if (wanted.has("mercadopago") || isMercadoPagoConfigured(env)) {
    gateways.push(
      new MercadoPagoGateway({
        accessToken: read(env, "MERCADOPAGO_ACCESS_TOKEN"),
        publicKey: read(env, "MERCADOPAGO_PUBLIC_KEY") || null,
        webhookSecret: read(env, "MERCADOPAGO_WEBHOOK_SECRET"),
        baseUrl: read(env, "MERCADOPAGO_BASE_URL") || undefined,
        statementDescriptor:
          read(env, "MERCADOPAGO_STATEMENT_DESCRIPTOR") ||
          read(env, "PAGARME_STATEMENT_DESCRIPTOR") ||
          "BORAOUVAMO",
      }),
    );
  }

  return new PaymentGatewayRegistry(gateways, routes);
}
