import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RefundsService } from './refunds.service';

@Injectable()
export class RefundsScheduler {
  private readonly logger = new Logger(RefundsScheduler.name);
  private running = false;

  constructor(private readonly refundsService: RefundsService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueRefunds(): Promise<void> {
    if (this.running) return;

    this.running = true;
    try {
      await this.refundsService.openRefundsForExpiredReservations();
      const processed = await this.refundsService.processDueRefunds();
      if (processed > 0) {
        this.logger.log(`Estornos processados: ${processed}`);
      }
    } catch (error) {
      this.logger.error(
        'Falha ao processar estornos',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }
}
