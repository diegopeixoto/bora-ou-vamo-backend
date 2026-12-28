import { ConfigService } from '@nestjs/config';

/** ConfigService falso, alimentado por um objeto simples de variáveis. */
export function createConfigMock(
  values: Record<string, unknown> = {},
): ConfigService {
  return {
    get: (key: string, fallback?: unknown) =>
      key in values ? values[key] : fallback,
    getOrThrow: (key: string) => {
      if (!(key in values)) throw new Error(`Config ausente: ${key}`);
      return values[key];
    },
  } as unknown as ConfigService;
}
