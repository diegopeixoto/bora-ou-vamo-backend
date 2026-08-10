import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { OrganizerService } from './organizer.service';

@Injectable()
export class OrganizerCampaignsScheduler {
  private readonly logger = new Logger(OrganizerCampaignsScheduler.name);
  private running = false;

  constructor(private readonly organizerService: OrganizerService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async processDueCampaigns(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;
    try {
      const processed = await this.organizerService.processDueCampaigns();
      if (processed > 0) {
        this.logger.log(`Campanhas agendadas processadas: ${processed}`);
      }
    } catch (error) {
      this.logger.error(
        'Falha ao processar campanhas agendadas',
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }
}
