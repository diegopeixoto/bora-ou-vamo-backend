import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class UsersService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Users.${operation} ainda não implementado`,
    );
  }
}
