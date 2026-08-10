import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class RegistrationsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Registrations.${operation} ainda não implementado`,
    );
  }
}
