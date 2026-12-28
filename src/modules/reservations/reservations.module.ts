import { Global, Module } from '@nestjs/common';
import { ReservationService } from './reservation.service';
import { ReservationsScheduler } from './reservations.scheduler';

@Global()
@Module({
  providers: [ReservationService, ReservationsScheduler],
  exports: [ReservationService],
})
export class ReservationsModule {}
