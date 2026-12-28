import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { HealthModule } from '../health/health.module';
import { MediaModule } from '../media/media.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { ExternalStatusService } from './external-status.service';
import { PlatformAdminController } from './platform-admin.controller';
import { PlatformAdminOpsService } from './platform-admin-ops.service';
import { PlatformAdminService } from './platform-admin.service';

@Module({
  imports: [EmailModule, HealthModule, MediaModule, PayoutsModule],
  controllers: [PlatformAdminController],
  providers: [
    PlatformAdminService,
    PlatformAdminOpsService,
    ExternalStatusService,
  ],
  exports: [PlatformAdminOpsService],
})
export class PlatformAdminModule {}
