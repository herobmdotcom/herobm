import type { Request, Response } from 'express';

export const SESSION_COOKIE_NAME = 'herobm_session';
export const SESSION_COOKIE_MAX_AGE_MS = 8 * 60 * 60 * 1000; // Matches 8h JWT expiry

type CookieCapableRequest = Partial<
  Pick<Request, 'headers' | 'secure' | 'cookies'>
>;

/**
 * Extract the JWT session token from the httpOnly cookie.
 * Supports both parsed `req.cookies` (if cookie-parser is present)
 * and raw `Cookie` request headers so no extra middleware is required.
 */
export function extractSessionCookie(
  req: CookieCapableRequest | undefined | null,
): string | null {
  if (!req) return null;

  const parsedCookies = req.cookies as Record<string, unknown> | undefined;
  if (
    parsedCookies &&
    typeof parsedCookies[SESSION_COOKIE_NAME] === 'string' &&
    parsedCookies[SESSION_COOKIE_NAME].length > 0
  ) {
    return parsedCookies[SESSION_COOKIE_NAME];
  }

  const rawHeader = req.headers?.cookie;
  if (typeof rawHeader !== 'string' || rawHeader.length === 0) {
    return null;
  }

  const prefix = `${SESSION_COOKIE_NAME}=`;
  const parts = rawHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }

  return null;
}

/**
 * Determine whether the session cookie should carry the `Secure` attribute.
 * Enforced in production and whenever the incoming request arrived over HTTPS
 * (directly or via reverse proxy X-Forwarded-Proto).
 */
export function isSecureCookieRequest(
  req: CookieCapableRequest | undefined | null,
  isProduction: boolean,
): boolean {
  if (isProduction) return true;
  if (!req) return false;
  if (req.secure) return true;
  const forwardedProto = req.headers?.['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(
  res: Pick<Response, 'cookie'>,
  token: string,
  secure: boolean,
): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE_MS,
  });
}

export function clearSessionCookie(
  res: Pick<Response, 'clearCookie'>,
  secure: boolean,
): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}
