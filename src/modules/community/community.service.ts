import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class CommunityService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Community.${operation} ainda não implementado`,
    );
  }
}
