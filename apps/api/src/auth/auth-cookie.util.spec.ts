import {
  clearSessionCookie,
  extractSessionCookie,
  isSecureCookieRequest,
  SESSION_COOKIE_MAX_AGE_MS,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from './auth-cookie.util';

describe('auth-cookie.util', () => {
  describe('extractSessionCookie', () => {
    it('returns null when request or cookie header is missing', () => {
      expect(extractSessionCookie(undefined)).toBeNull();
      expect(extractSessionCookie({})).toBeNull();
      expect(extractSessionCookie({ headers: {} })).toBeNull();
    });

    it('extracts cookie from raw Cookie header with multiple cookies', () => {
      const token = extractSessionCookie({
        headers: {
          cookie: `theme=dark; ${SESSION_COOKIE_NAME}=jwt.abc.def; locale=en`,
        },
      });
      expect(token).toBe('jwt.abc.def');
    });

    it('extracts cookie from req.cookies when available', () => {
      const token = extractSessionCookie({
        cookies: { [SESSION_COOKIE_NAME]: 'jwt.parsed.value' },
      });
      expect(token).toBe('jwt.parsed.value');
    });

    it('returns null when session cookie is empty or absent', () => {
      expect(
        extractSessionCookie({
          headers: { cookie: `other=123; ${SESSION_COOKIE_NAME}=` },
        }),
      ).toBeNull();
    });
  });

  describe('isSecureCookieRequest', () => {
    it('returns true in production regardless of request flags', () => {
      expect(isSecureCookieRequest({ secure: false }, true)).toBe(true);
    });

    it('returns true when req.secure or x-forwarded-proto is https', () => {
      expect(isSecureCookieRequest({ secure: true }, false)).toBe(true);
      expect(
        isSecureCookieRequest(
          { headers: { 'x-forwarded-proto': 'https, http' } },
          false,
        ),
      ).toBe(true);
    });

    it('returns false on plain local HTTP in development/test', () => {
      expect(
        isSecureCookieRequest(
          { secure: false, headers: { 'x-forwarded-proto': 'http' } },
          false,
        ),
      ).toBe(false);
    });
  });

  describe('setSessionCookie & clearSessionCookie', () => {
    it('sets an httpOnly SameSite=Lax cookie with 8h maxAge', () => {
      const res = { cookie: jest.fn() };
      setSessionCookie(res, 'jwt.sample', true);
      expect(res.cookie).toHaveBeenCalledWith(
        SESSION_COOKIE_NAME,
        'jwt.sample',
        {
          httpOnly: true,
          sameSite: 'lax',
          secure: true,
          path: '/',
          maxAge: SESSION_COOKIE_MAX_AGE_MS,
        },
      );
    });

    it('clears the cookie with matching flags', () => {
      const res = { clearCookie: jest.fn() };
      clearSessionCookie(res, false);
      expect(res.clearCookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
      });
    });
  });
});
