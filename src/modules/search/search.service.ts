import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class SearchService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Search.${operation} ainda não implementado`,
    );
  }
}
