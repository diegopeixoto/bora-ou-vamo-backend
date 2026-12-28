import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ReservationService } from './reservation.service';

@Injectable()
export class ReservationsScheduler {
  private readonly logger = new Logger(ReservationsScheduler.name);
  private running = false;

  constructor(private readonly reservations: ReservationService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async releaseVacanciesAndRollLots(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;
    try {
      const expired = await this.reservations.expireDueRegistrations();
      if (expired > 0) {
        this.logger.log(`Inscrições pendentes expiradas: ${expired}`);
      }
      const rolled = await this.reservations.rolloverDueLots();
      if (rolled > 0) {
        this.logger.log(`Eventos com lote virado: ${rolled}`);
      }
    } catch (error) {
      this.logger.error(
        'Falha ao expirar inscrições ou virar lotes',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }
}
