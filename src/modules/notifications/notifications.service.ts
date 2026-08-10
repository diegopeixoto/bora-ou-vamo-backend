import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class NotificationsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Notifications.${operation} ainda não implementado`,
    );
  }
}
