import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { RefundsModule } from '../payments/refunds/refunds.module';
import { OrganizerCheckoutController } from './checkout/organizer-checkout.controller';
import { OrganizerCheckoutService } from './checkout/organizer-checkout.service';
import { OrganizerCampaignsController } from './organizer-campaigns.controller';
import { OrganizerCampaignsScheduler } from './organizer-campaigns.scheduler';
import { OrganizerCheckinController } from './organizer-checkin.controller';
import { OrganizerCouponsController } from './organizer-coupons.controller';
import { OrganizerDashboardController } from './organizer-dashboard.controller';
import { OrganizerEventsController } from './organizer-events.controller';
import { OrganizerFinanceController } from './organizer-finance.controller';
import { OrganizationsController } from './organizations.controller';
import { OrganizerService } from './organizer.service';

@Module({
  imports: [EmailModule, RefundsModule],
  controllers: [
    OrganizationsController,
    OrganizerEventsController,
    OrganizerCheckoutController,
    OrganizerDashboardController,
    OrganizerCheckinController,
    OrganizerFinanceController,
    OrganizerCouponsController,
    OrganizerCampaignsController,
  ],
  providers: [OrganizerService, OrganizerCheckoutService, OrganizerCampaignsScheduler],
  exports: [OrganizerCheckoutService],
})
export class OrganizerModule {}
