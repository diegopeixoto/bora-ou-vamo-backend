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
  THROTTLE_TTL?: string;
  THROTTLE_LIMIT?: string;
  SWAGGER_ENABLED?: string;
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
    'DATABASE_URL',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
  ] as const;

  for (const key of required) {
    if (!env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  return {
    NODE_ENV: env.NODE_ENV ?? 'development',
    PORT: env.PORT ?? '3000',
    DATABASE_URL: env.DATABASE_URL,
    REDIS_URL: env.REDIS_URL,
    JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET,
    JWT_ACCESS_TTL: env.JWT_ACCESS_TTL ?? '15m',
    JWT_REFRESH_TTL: env.JWT_REFRESH_TTL ?? '30d',
    CORS_ORIGINS: env.CORS_ORIGINS ?? '',
    THROTTLE_TTL: env.THROTTLE_TTL ?? '60000',
    THROTTLE_LIMIT: env.THROTTLE_LIMIT ?? '100',
    SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? 'true',
    RESEND_API_KEY: env.RESEND_API_KEY ?? '',
    RESEND_FROM_EMAIL:
      env.RESEND_FROM_EMAIL ??
      'Bora ou Vamo <noreply@updates.aquarela.email>',
    S3_ENDPOINT: env.S3_ENDPOINT ?? '',
    S3_REGION: env.S3_REGION ?? 'us-east-1',
    S3_BUCKET: env.S3_BUCKET ?? '',
    S3_ACCESS_KEY: env.S3_ACCESS_KEY ?? '',
    S3_SECRET_KEY: env.S3_SECRET_KEY ?? '',
    S3_FORCE_PATH_STYLE: env.S3_FORCE_PATH_STYLE ?? 'true',
    S3_PUBLIC_URL: env.S3_PUBLIC_URL ?? '',
    STATUS_RAILWAY_URL:
      env.STATUS_RAILWAY_URL ?? 'https://api.railwaystatus.com/status',
    STATUS_GITLAB_URL:
      env.STATUS_GITLAB_URL ??
      'https://api.status.io/1.0/status/5b36dc6502d06804c08349f7',
  };
}
