import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class ContentService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Content.${operation} ainda não implementado`,
    );
  }
}
