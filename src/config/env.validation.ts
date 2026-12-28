type EnvVars = {
  NODE_ENV?: string;
  PORT?: string;
  DATABASE_URL?: string;
  REDIS_URL?: string;
  JWT_ACCESS_SECRET?: string;
  JWT_REFRESH_SECRET?: string;
  JWT_ACCESS_TTL?: string;
  JWT_REFRESH_TTL?: string;
  CORS_ORIGINS?: string;
  PUBLIC_WEB_URL?: string;
  THROTTLE_TTL?: string;
  THROTTLE_LIMIT?: string;
  SWAGGER_ENABLED?: string;
  PAYMENT_PROVIDER?: string;
  PAYMENT_PROVIDER_PIX?: string;
  PAYMENT_PROVIDER_CARD?: string;
  MERCADOPAGO_ACCESS_TOKEN?: string;
  MERCADOPAGO_PUBLIC_KEY?: string;
  MERCADOPAGO_WEBHOOK_SECRET?: string;
  MERCADOPAGO_BASE_URL?: string;
  MERCADOPAGO_STATEMENT_DESCRIPTOR?: string;
  PAGARME_SECRET_KEY?: string;
  PAGARME_PUBLIC_KEY?: string;
  PAGARME_BASE_URL?: string;
  PAGARME_WEBHOOK_USER?: string;
  PAGARME_WEBHOOK_PASSWORD?: string;
  PAGARME_STATEMENT_DESCRIPTOR?: string;
  PIX_EXPIRES_IN_SECONDS?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  PAYMENTS_SANDBOX_ENABLED?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_BUCKET?: string;
  S3_ACCESS_KEY?: string;
  S3_SECRET_KEY?: string;
  S3_FORCE_PATH_STYLE?: string;
  S3_PUBLIC_URL?: string;
  STATUS_RAILWAY_URL?: string;
  STATUS_GITLAB_URL?: string;
};

export function validateEnv(config: Record<string, unknown>): EnvVars {
  const env = config as EnvVars;

  const required = [
    "DATABASE_URL",
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
  ] as const;

  for (const key of required) {
    if (!env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  const isProduction = (env.NODE_ENV ?? "development") === "production";

  if (isProduction && env.PAYMENTS_SANDBOX_ENABLED === "true") {
    throw new Error(
      'PAYMENTS_SANDBOX_ENABLED não pode ser "true" em produção — o webhook sandbox confirma pagamentos sem gateway real.',
    );
  }

  // Provedor por meio de pagamento: PAYMENT_PROVIDER é o padrão e
  // PAYMENT_PROVIDER_PIX / PAYMENT_PROVIDER_CARD trocam um meio.
  const paymentProvider = (env.PAYMENT_PROVIDER ?? "").trim() || "sandbox";
  const routes = {
    PAYMENT_PROVIDER: paymentProvider,
    PAYMENT_PROVIDER_PIX: (env.PAYMENT_PROVIDER_PIX ?? "").trim(),
    PAYMENT_PROVIDER_CARD: (env.PAYMENT_PROVIDER_CARD ?? "").trim(),
  };
  const known = ["sandbox", "pagarme", "mercadopago"];
  for (const [key, value] of Object.entries(routes)) {
    if (value && !known.includes(value)) {
      throw new Error(
        `${key} inválido: "${value}". Use "pagarme", "mercadopago" ou "sandbox".`,
      );
    }
  }
  const pixProvider = routes.PAYMENT_PROVIDER_PIX || paymentProvider;
  const cardProvider = routes.PAYMENT_PROVIDER_CARD || paymentProvider;
  if (pixProvider === "mercadopago") {
    throw new Error(
      'O Mercado Pago está ligado só para cartão: defina PAYMENT_PROVIDER_PIX (ou PAYMENT_PROVIDER) como "pagarme" e PAYMENT_PROVIDER_CARD=mercadopago.',
    );
  }
  const inUse = new Set([pixProvider, cardProvider]);

  if (inUse.has("pagarme")) {
    const pagarmeRequired = [
      "PAGARME_SECRET_KEY",
      "PAGARME_PUBLIC_KEY",
      "PAGARME_WEBHOOK_USER",
      "PAGARME_WEBHOOK_PASSWORD",
    ] as const;
    for (const key of pagarmeRequired) {
      if (!env[key]) {
        throw new Error(
          `${key} é obrigatório quando o Pagar.me cobra algum meio de pagamento.`,
        );
      }
    }
    if (isProduction && env.PAGARME_SECRET_KEY?.startsWith("sk_test_")) {
      throw new Error(
        "PAGARME_SECRET_KEY é uma chave de teste (sk_test_) — use a chave de produção.",
      );
    }
  }

  if (inUse.has("mercadopago")) {
    const mercadoPagoRequired = [
      "MERCADOPAGO_ACCESS_TOKEN",
      "MERCADOPAGO_PUBLIC_KEY",
      "MERCADOPAGO_WEBHOOK_SECRET",
    ] as const;
    for (const key of mercadoPagoRequired) {
      if (!env[key]) {
        throw new Error(
          `${key} é obrigatório quando PAYMENT_PROVIDER_CARD=mercadopago.`,
        );
      }
    }
    if (isProduction && env.MERCADOPAGO_ACCESS_TOKEN?.startsWith("TEST-")) {
      throw new Error(
        "MERCADOPAGO_ACCESS_TOKEN é uma credencial de teste (TEST-) — use a de produção.",
      );
    }
  }

  if (
    isProduction &&
    !inUse.has("pagarme") &&
    !inUse.has("mercadopago") &&
    !env.PAYMENT_WEBHOOK_SECRET
  ) {
    // Sem gateway real configurado, mantém a exigência antiga do webhook
    // genérico assinado por HMAC.
    throw new Error(
      "PAYMENT_WEBHOOK_SECRET é obrigatório em produção para validar a assinatura dos webhooks de pagamento.",
    );
  }

  const placeholderSecrets: Array<[key: keyof EnvVars, placeholder: string]> = [
    ["JWT_ACCESS_SECRET", "change-me-access-secret"],
    ["JWT_REFRESH_SECRET", "change-me-refresh-secret"],
    ["S3_SECRET_KEY", "minioadmin"],
  ];
  if (isProduction) {
    for (const [key, placeholder] of placeholderSecrets) {
      if (env[key] === placeholder) {
        throw new Error(
          `${key} ainda está com o valor de exemplo do .env.example — gere um segredo real antes de subir em produção.`,
        );
      }
    }
  }

  return {
    NODE_ENV: env.NODE_ENV ?? "development",
    PORT: env.PORT ?? "3000",
    DATABASE_URL: env.DATABASE_URL,
    REDIS_URL: env.REDIS_URL,
    JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET,
    JWT_ACCESS_TTL: env.JWT_ACCESS_TTL ?? "15m",
    JWT_REFRESH_TTL: env.JWT_REFRESH_TTL ?? "30d",
    CORS_ORIGINS: env.CORS_ORIGINS ?? "",
    PUBLIC_WEB_URL: env.PUBLIC_WEB_URL ?? "http://localhost:3001",
    THROTTLE_TTL: env.THROTTLE_TTL ?? "60000",
    THROTTLE_LIMIT: env.THROTTLE_LIMIT ?? "100",
    SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? (isProduction ? "false" : "true"),
    PAYMENT_PROVIDER: paymentProvider,
    PAGARME_SECRET_KEY: env.PAGARME_SECRET_KEY ?? "",
    PAGARME_PUBLIC_KEY: env.PAGARME_PUBLIC_KEY ?? "",
    PAGARME_BASE_URL: env.PAGARME_BASE_URL ?? "",
    PAGARME_WEBHOOK_USER: env.PAGARME_WEBHOOK_USER ?? "",
    PAGARME_WEBHOOK_PASSWORD: env.PAGARME_WEBHOOK_PASSWORD ?? "",
    PAGARME_STATEMENT_DESCRIPTOR:
      env.PAGARME_STATEMENT_DESCRIPTOR ?? "BORAOUVAMO",
    PIX_EXPIRES_IN_SECONDS: env.PIX_EXPIRES_IN_SECONDS ?? "900",
    PAYMENT_WEBHOOK_SECRET: env.PAYMENT_WEBHOOK_SECRET ?? "",
    PAYMENTS_SANDBOX_ENABLED: env.PAYMENTS_SANDBOX_ENABLED ?? "false",
    RESEND_API_KEY: env.RESEND_API_KEY ?? "",
    RESEND_FROM_EMAIL:
      env.RESEND_FROM_EMAIL ?? "Bora ou Vamo <noreply@updates.aquarela.email>",
    S3_ENDPOINT: env.S3_ENDPOINT ?? "",
    S3_REGION: env.S3_REGION ?? "us-east-1",
    S3_BUCKET: env.S3_BUCKET ?? "",
    S3_ACCESS_KEY: env.S3_ACCESS_KEY ?? "",
    S3_SECRET_KEY: env.S3_SECRET_KEY ?? "",
    S3_FORCE_PATH_STYLE: env.S3_FORCE_PATH_STYLE ?? "true",
    S3_PUBLIC_URL: env.S3_PUBLIC_URL ?? "",
    STATUS_RAILWAY_URL:
      env.STATUS_RAILWAY_URL ?? "https://api.railwaystatus.com/status",
    STATUS_GITLAB_URL:
      env.STATUS_GITLAB_URL ??
      "https://api.status.io/1.0/status/5b36dc6502d06804c08349f7",
  };
}
