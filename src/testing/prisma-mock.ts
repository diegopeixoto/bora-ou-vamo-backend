import { PrismaService } from '../prisma/prisma.service';

type ModelMock = Record<string, jest.Mock>;

export type PrismaMock = Record<string, ModelMock> & {
  $transaction: jest.Mock;
  $queryRaw: jest.Mock;
};

/**
 * Prisma falso para testes unitários. Qualquer `prisma.<model>.<método>` vira
 * um `jest.fn()` criado sob demanda (retorna `undefined` até ser configurado),
 * e `$transaction(fn)` executa `fn` com o próprio mock no lugar do `tx`.
 */
export function createPrismaMock(): PrismaMock {
  const models = new Map<string, ModelMock>();
  const root: Record<string, unknown> = {
    $queryRaw: jest.fn().mockResolvedValue([]),
  };

  const proxy = new Proxy(root, {
    get(target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      let model = models.get(prop);
      if (!model) {
        model = new Proxy({} as ModelMock, {
          get(methods, method) {
            if (typeof method !== 'string' || method === 'then') return undefined;
            methods[method] ??= jest.fn();
            return methods[method];
          },
        });
        models.set(prop, model);
      }
      return model;
    },
  }) as unknown as PrismaMock;

  root.$transaction = jest.fn((arg: unknown) =>
    typeof arg === 'function'
      ? (arg as (tx: PrismaMock) => unknown)(proxy)
      : Promise.all(arg as Promise<unknown>[]),
  );

  return proxy;
}

/** Converte o mock para o tipo esperado pelos construtores dos services. */
export function asPrismaService(mock: PrismaMock): PrismaService {
  return mock as unknown as PrismaService;
}
