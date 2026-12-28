export default () => ({
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: parseInt(process.env.PORT ?? '3000', 10),
  DATABASE_URL: process.env.DATABASE_URL,
  REDIS_URL: process.env.REDIS_URL,
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  JWT_ACCESS_TTL: process.env.JWT_ACCESS_TTL ?? '15m',
  JWT_REFRESH_TTL: process.env.JWT_REFRESH_TTL ?? '30d',
  CORS_ORIGINS: process.env.CORS_ORIGINS ?? '',
  PUBLIC_WEB_URL: process.env.PUBLIC_WEB_URL ?? 'http://localhost:3001',
  THROTTLE_TTL: parseInt(process.env.THROTTLE_TTL ?? '60000', 10),
  THROTTLE_LIMIT: parseInt(process.env.THROTTLE_LIMIT ?? '100', 10),
  // Default: ligado fora de produção, desligado em produção — só liga em
  // prod se alguém setar SWAGGER_ENABLED=true explicitamente no ambiente.
  SWAGGER_ENABLED:
    process.env.SWAGGER_ENABLED != null
      ? process.env.SWAGGER_ENABLED === 'true'
      : process.env.NODE_ENV !== 'production',
  PAYMENT_PROVIDER: (process.env.PAYMENT_PROVIDER ?? '').trim() || 'sandbox',
  PAYMENT_PROVIDER_PIX: (process.env.PAYMENT_PROVIDER_PIX ?? '').trim(),
  PAYMENT_PROVIDER_CARD: (process.env.PAYMENT_PROVIDER_CARD ?? '').trim(),
  MERCADOPAGO_ACCESS_TOKEN: process.env.MERCADOPAGO_ACCESS_TOKEN ?? '',
  MERCADOPAGO_PUBLIC_KEY: process.env.MERCADOPAGO_PUBLIC_KEY ?? '',
  MERCADOPAGO_WEBHOOK_SECRET: process.env.MERCADOPAGO_WEBHOOK_SECRET ?? '',
  MERCADOPAGO_BASE_URL: process.env.MERCADOPAGO_BASE_URL ?? '',
  MERCADOPAGO_STATEMENT_DESCRIPTOR:
    process.env.MERCADOPAGO_STATEMENT_DESCRIPTOR ?? '',
  PAGARME_SECRET_KEY: process.env.PAGARME_SECRET_KEY ?? '',
  PAGARME_PUBLIC_KEY: process.env.PAGARME_PUBLIC_KEY ?? '',
  // Só para testes locais contra um servidor falso; vazio = API oficial.
  PAGARME_BASE_URL: process.env.PAGARME_BASE_URL ?? '',
  PAGARME_WEBHOOK_USER: process.env.PAGARME_WEBHOOK_USER ?? '',
  PAGARME_WEBHOOK_PASSWORD: process.env.PAGARME_WEBHOOK_PASSWORD ?? '',
  PAGARME_STATEMENT_DESCRIPTOR:
    process.env.PAGARME_STATEMENT_DESCRIPTOR ?? 'BORAOUVAMO',
  PIX_EXPIRES_IN_SECONDS: parseInt(
    process.env.PIX_EXPIRES_IN_SECONDS ?? '900',
    10,
  ),
  PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET ?? '',
  PAYMENTS_SANDBOX_ENABLED:
    (process.env.PAYMENTS_SANDBOX_ENABLED ?? 'false') === 'true',
  RESEND_API_KEY: process.env.RESEND_API_KEY ?? '',
  RESEND_FROM_EMAIL:
    process.env.RESEND_FROM_EMAIL ??
    'Bora ou Vamo <noreply@updates.aquarela.email>',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? '',
  S3_REGION: process.env.S3_REGION ?? 'us-east-1',
  S3_BUCKET: process.env.S3_BUCKET ?? '',
  S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? '',
  S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? '',
  S3_FORCE_PATH_STYLE: (process.env.S3_FORCE_PATH_STYLE ?? 'true') === 'true',
  S3_PUBLIC_URL: process.env.S3_PUBLIC_URL ?? '',
  STATUS_RAILWAY_URL:
    process.env.STATUS_RAILWAY_URL ?? 'https://api.railwaystatus.com/status',
  STATUS_GITLAB_URL:
    process.env.STATUS_GITLAB_URL ??
    'https://api.status.io/1.0/status/5b36dc6502d06804c08349f7',
});
