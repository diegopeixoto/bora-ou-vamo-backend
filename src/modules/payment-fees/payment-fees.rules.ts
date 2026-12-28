import { PaymentMethod } from '@prisma/client';

/** Tabela usada quando o provedor do pagamento não tem regra própria. */
export const DEFAULT_FEE_PROVIDER = 'pagarme';

export type FeeRule = {
  /** Provedor de pagamento (Payment.gatewayProvider). */
  provider: string;
  method: PaymentMethod;
  installmentsFrom: number;
  installmentsTo: number;
  /** Percentual do gateway sobre o total cobrado (ex.: 3.7). */
  percent: number;
  fixedCents: number;
  payoutDelayDays: number;
  chargeBuyer: boolean;
};

/**
 * Regra do provedor para o meio e a faixa de parcelas; fora de qualquer faixa
 * vale a mais alta. Provedor sem regra para o meio usa a tabela padrão.
 */
export function findFeeRule(
  rules: FeeRule[],
  provider: string | null | undefined,
  method: PaymentMethod,
  installments = 1,
): FeeRule | null {
  const pick = (name: string) =>
    rules
      .filter((rule) => rule.provider === name && rule.method === method)
      .sort((a, b) => a.installmentsFrom - b.installmentsFrom);
  let ofMethod = pick(provider ?? DEFAULT_FEE_PROVIDER);
  if (ofMethod.length === 0) ofMethod = pick(DEFAULT_FEE_PROVIDER);
  if (ofMethod.length === 0) return null;
  const count = method === PaymentMethod.CARD ? Math.max(installments, 1) : 1;
  return (
    ofMethod.find(
      (rule) => count >= rule.installmentsFrom && count <= rule.installmentsTo,
    ) ?? ofMethod[ofMethod.length - 1]
  );
}

/**
 * Taxa cobrada do comprador para que, depois de o gateway descontar o custo
 * dele, sobre exatamente `baseCents`. O percentual do gateway incide sobre o
 * total cobrado, então o acréscimo é calculado "por dentro":
 * total = (base + fixo) / (1 - percentual).
 */
export function computeBuyerFeeCents(
  rule: Pick<FeeRule, 'percent' | 'fixedCents' | 'chargeBuyer'> | null,
  baseCents: number,
): number {
  if (!rule || !rule.chargeBuyer || baseCents <= 0) return 0;
  const rate = Math.min(Math.max(rule.percent, 0), 50) / 100;
  const total = Math.ceil((baseCents + Math.max(rule.fixedCents, 0)) / (1 - rate));
  return total - baseCents;
}

/**
 * Por provedor, as faixas de um meio não podem se sobrepor nem deixar buraco a
 * partir de 1. Um provedor pode ter só alguns meios (ex.: só cartão); a tabela
 * padrão precisa ter todos.
 */
export function validateFeeRules(rules: FeeRule[]): string | null {
  const providers = new Set(rules.map((rule) => rule.provider));
  providers.add(DEFAULT_FEE_PROVIDER);
  for (const provider of providers) {
    for (const method of Object.values(PaymentMethod)) {
      const label = `${method} (${provider})`;
      const ofMethod = rules
        .filter((rule) => rule.provider === provider && rule.method === method)
        .sort((a, b) => a.installmentsFrom - b.installmentsFrom);
      if (ofMethod.length === 0) {
        if (provider === DEFAULT_FEE_PROVIDER) return `Falta a taxa de ${label}`;
        continue;
      }
      if (method !== PaymentMethod.CARD && ofMethod.length > 1) {
        return `${label} aceita uma única regra`;
      }
      let expected = 1;
      for (const rule of ofMethod) {
        if (rule.installmentsFrom !== expected) {
          return `Parcelas de ${label}: as faixas precisam começar em 1 e ser contínuas`;
        }
        if (rule.installmentsTo < rule.installmentsFrom) {
          return `Parcelas de ${label}: faixa inválida`;
        }
        expected = rule.installmentsTo + 1;
      }
    }
  }
  return null;
}
