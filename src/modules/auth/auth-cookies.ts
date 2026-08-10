import { CookieOptions, Response } from 'express';

export const ACCESS_TOKEN_COOKIE = 'bv_access_token';
export const REFRESH_TOKEN_COOKIE = 'bv_refresh_token';

type AuthCookieTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

function baseCookieOptions(): CookieOptions {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  };
}

export function setAuthCookies(res: Response, tokens: AuthCookieTokens) {
  const base = baseCookieOptions();

  res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    ...base,
    maxAge: tokens.expiresIn * 1000,
  });

  res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    ...base,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response) {
  const base = baseCookieOptions();
  res.clearCookie(ACCESS_TOKEN_COOKIE, base);
  res.clearCookie(REFRESH_TOKEN_COOKIE, base);
}
