import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class OnboardingService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Onboarding.${operation} ainda não implementado`,
    );
  }
}
