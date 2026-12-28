import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PayoutsService } from './payouts.service';

@Injectable()
export class PayoutsScheduler {
  private readonly logger = new Logger(PayoutsScheduler.name);
  private running = false;

  constructor(private readonly payoutsService: PayoutsService) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async syncPayouts(): Promise<void> {
    if (this.running) return;

    this.running = true;
    try {
      await this.payoutsService.syncDuePayouts();
    } catch (error) {
      this.logger.error(
        'Falha ao recalcular repasses',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }
}
