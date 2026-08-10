import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class PaymentsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Payments.${operation} ainda não implementado`,
    );
  }
}
