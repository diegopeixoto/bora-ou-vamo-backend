import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * Valida que a URL aponta para o bucket de storage configurado
 * (S3_PUBLIC_URL) — evita que avatar/capa de evento/documento de KYC
 * aceitem qualquer URL arbitrária enviada pelo cliente. Lê process.env
 * diretamente (em vez de ConfigService) porque validadores de
 * class-validator rodam fora do container de DI por padrão.
 */
export function IsStorageUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStorageUrl',
      target: object.constructor,
      propertyName,
      options: {
        message:
          'URL precisa apontar para o storage configurado da plataforma',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string' || !value) return false;

          let parsed: URL;
          try {
            parsed = new URL(value);
          } catch {
            return false;
          }

          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return false;
          }
          if (
            process.env.NODE_ENV === 'production' &&
            parsed.protocol !== 'https:'
          ) {
            return false;
          }

          const configuredUrl = process.env.S3_PUBLIC_URL;
          if (!configuredUrl) {
            // Sem bucket configurado, não há URL legítima possível —
            // falha fechado em vez de aceitar qualquer domínio.
            return false;
          }

          let allowedOrigin: string;
          try {
            allowedOrigin = new URL(configuredUrl).origin;
          } catch {
            return false;
          }

          return parsed.origin === allowedOrigin;
        },
      },
    });
  };
}
