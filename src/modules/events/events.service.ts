import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class EventsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Events.${operation} ainda não implementado`,
    );
  }
}
