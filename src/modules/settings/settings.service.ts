import { Injectable, NotImplementedException } from '@nestjs/common';

@Injectable()
export class SettingsService {
  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Settings.${operation} ainda não implementado`,
    );
  }
}
