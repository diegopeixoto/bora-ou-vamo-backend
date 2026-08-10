import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class MediaService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Media.${operation} ainda não implementado`,
    );
  }
}
