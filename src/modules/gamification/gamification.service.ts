import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class GamificationService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Gamification.${operation} ainda não implementado`,
    );
  }
}
