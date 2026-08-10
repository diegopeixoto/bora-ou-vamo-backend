import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class WorkoutsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Workouts.${operation} ainda não implementado`,
    );
  }
}
