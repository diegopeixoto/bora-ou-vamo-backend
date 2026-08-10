import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Response } from 'express';
import { Observable, tap } from 'rxjs';
import { setAuthCookies } from '../auth-cookies';

function isAuthTokensPayload(data: unknown): data is {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
} {
  if (!data || typeof data !== 'object') return false;
  const value = data as Record<string, unknown>;
  return (
    typeof value.accessToken === 'string' &&
    typeof value.refreshToken === 'string' &&
    typeof value.expiresIn === 'number'
  );
}

@Injectable()
export class AuthCookiesInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      tap((data) => {
        if (isAuthTokensPayload(data)) {
          setAuthCookies(res, data);
        }
      }),
    );
  }
}
