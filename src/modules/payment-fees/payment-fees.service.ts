import { BadRequestException, Injectable } from '@nestjs/common';
import { PaymentMethod, SystemLogLevel } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SystemLogsService } from '../system-logs/system-logs.service';
import { UpdatePaymentFeesDto } from './payment-fees.dto';
import {
  DEFAULT_FEE_PROVIDER,
  FeeRule,
  computeBuyerFeeCents,
  findFeeRule,
  validateFeeRules,
} from './payment-fees.rules';

const CACHE_MS = 30_000;
const DEFAULT_PAYOUT_DELAY_DAYS = 2;

@Injectable()
export class PaymentFeesService {
  private cache: { at: number; rules: FeeRule[] } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly systemLogs: SystemLogsService,
  ) {}

  async getRules(): Promise<FeeRule[]> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) {
      return this.cache.rules;
    }
    const rows = await this.prisma.paymentFeeRule.findMany({
      orderBy: [
        { provider: 'asc' },
        { method: 'asc' },
        { installmentsFrom: 'asc' },
      ],
    });
    const rules = rows.map((row) => ({
      provider: row.provider,
      method: row.method,
      installmentsFrom: row.installmentsFrom,
      installmentsTo: row.installmentsTo,
      percent: Number(row.percent),
      fixedCents: row.fixedCents,
      payoutDelayDays: row.payoutDelayDays,
      chargeBuyer: row.chargeBuyer,
    }));
    this.cache = { at: Date.now(), rules };
    return rules;
  }

  /** Taxa que o comprador paga neste provedor, meio e número de parcelas. */
  async buyerFeeCents(input: {
    provider?: string | null;
    method: PaymentMethod;
    installments?: number;
    baseCents: number;
  }): Promise<number> {
    const rule = findFeeRule(
      await this.getRules(),
      input.provider,
      input.method,
      input.installments,
    );
    return computeBuyerFeeCents(rule, input.baseCents);
  }

  /** Dias após o pagamento para o repasse ao organizador. */
  async payoutDelayDays(
    provider: string | null | undefined,
    method: PaymentMethod,
    installments?: number | null,
  ): Promise<number> {
    const rule = findFeeRule(
      await this.getRules(),
      provider,
      method,
      installments ?? 1,
    );
    return rule?.payoutDelayDays ?? DEFAULT_PAYOUT_DELAY_DAYS;
  }

  async replaceRules(
    dto: UpdatePaymentFeesDto,
    actor?: { id: string; email?: string | null },
    ip?: string | null,
  ) {
    const rules: FeeRule[] = dto.rules.map((rule) => ({
      provider: rule.provider ?? DEFAULT_FEE_PROVIDER,
      method: rule.method,
      installmentsFrom: rule.method === PaymentMethod.CARD ? rule.installmentsFrom ?? 1 : 1,
      installmentsTo: rule.method === PaymentMethod.CARD ? rule.installmentsTo ?? 1 : 1,
      percent: rule.percent,
      fixedCents: rule.fixedCents,
      payoutDelayDays: rule.payoutDelayDays ?? DEFAULT_PAYOUT_DELAY_DAYS,
      chargeBuyer: rule.chargeBuyer ?? true,
    }));
    const problem = validateFeeRules(rules);
    if (problem) {
      throw new BadRequestException(problem);
    }

    const before = await this.getRules();
    await this.prisma.$transaction([
      this.prisma.paymentFeeRule.deleteMany({}),
      this.prisma.paymentFeeRule.createMany({ data: rules }),
    ]);
    this.cache = null;

    this.systemLogs.record({
      level: SystemLogLevel.WARN,
      category: 'audit',
      action: 'TAXAS_PAGAMENTO_ALTERADAS',
      message: 'Taxas e prazos por meio de pagamento alterados',
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'PaymentFeeRule',
      metadata: { before, after: rules },
    });

    return { rules: await this.getRules() };
  }
}
