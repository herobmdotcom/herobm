import {
  createCsrfOriginMiddleware,
  CsrfRequestLike,
  CsrfResponseLike,
} from './csrf-origin.middleware';

function invokeMiddleware(
  corsOrigins: string | string[],
  req: CsrfRequestLike,
): { allowed: boolean; statusCode?: number; body?: unknown } {
  const middleware = createCsrfOriginMiddleware(corsOrigins);
  let allowed = false;
  let statusCode: number | undefined;
  let body: unknown;

  const res: CsrfResponseLike = {
    status: (code: number) => ({
      json: (payload: unknown) => {
        statusCode = code;
        body = payload;
      },
    }),
  };

  middleware(req, res, () => {
    allowed = true;
  });

  return { allowed, statusCode, body };
}

describe('createCsrfOriginMiddleware', () => {
  const sessionCookie = 'herobm_session=eyJhbGciOiJIUzI1NiJ9.payload.sig';

  describe('proxied Next.js / reverse-proxy requests (ADV-298)', () => {
    it('allows dev-local POST proxied via Next.js when Origin matches X-Forwarded-Host without CORS_ORIGINS', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'http://localhost:4301',
          host: 'localhost:3002',
          'x-forwarded-host': 'localhost:4301',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('allows containerized POST proxied via Next.js when Host is internal service name', () => {
      const result = invokeMiddleware([], {
        method: 'PATCH',
        headers: {
          cookie: sessionCookie,
          origin: 'http://localhost:8000',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'localhost:8000',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('allows Nginx HTTPS proxied POST when Origin matches X-Forwarded-Proto and X-Forwarded-Host', () => {
      const result = invokeMiddleware([], {
        method: 'DELETE',
        headers: {
          cookie: sessionCookie,
          origin: 'https://erp.example.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'erp.example.com',
          'x-forwarded-proto': 'https',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('allows Nginx non-standard port proxied POST when Host preserves port via $http_host', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'http://localhost:8080',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'localhost:8080',
          'x-forwarded-proto': 'http',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('normalizes default ports in X-Forwarded-Host (e.g. :443 for https)', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'https://erp.example.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'erp.example.com:443',
          'x-forwarded-proto': 'https',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('uses the first comma-separated entry in multi-hop X-Forwarded-Host / X-Forwarded-Proto', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'https://erp.example.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'erp.example.com, internal-edge:8080',
          'x-forwarded-proto': 'https, http',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('blocks HTTP scheme downgrade CSRF when X-Forwarded-Proto is https', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'http://erp.example.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'erp.example.com',
          'x-forwarded-proto': 'https',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
      expect(result.body).toEqual({
        statusCode: 403,
        message: 'CSRF origin check failed',
      });
    });
  });

  describe('CSRF attack blocking', () => {
    it('blocks cross-origin POST through Next.js proxy', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'https://evil.example.net',
          host: 'localhost:3002',
          'x-forwarded-host': 'localhost:4301',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
    });

    it('blocks same-site subdomain CSRF POST', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'https://attacker.example.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'erp.example.com',
          'x-forwarded-proto': 'https',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
    });

    it('blocks null Origin from sandboxed iframes or data URLs', () => {
      const result = invokeMiddleware(['http://localhost:4301'], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'null',
          host: 'localhost:3002',
          'x-forwarded-host': 'localhost:4301',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
    });

    it('ignores malformed X-Forwarded-Host injection attempts', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'https://evil.com',
          host: 'herobm-api:3001',
          'x-forwarded-host': 'evil.com/injected',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
    });

    it('blocks cross-origin Referer when Origin header is absent', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          referer: 'https://evil.com/phish',
          host: 'localhost:3002',
          'x-forwarded-host': 'localhost:4301',
        },
      });

      expect(result.allowed).toBe(false);
      expect(result.statusCode).toBe(403);
    });

    it('allows same-origin Referer when Origin header is absent', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          referer: 'http://localhost:4301/admin/import/abm',
          host: 'localhost:3002',
          'x-forwarded-host': 'localhost:4301',
        },
      });

      expect(result.allowed).toBe(true);
    });
  });

  describe('explicit CORS_ORIGINS, direct requests, and bypass rules', () => {
    it('allows origins listed in CORS_ORIGINS (with trailing slash normalization)', () => {
      const result = invokeMiddleware(['https://spa.example.com/'], {
        method: 'PUT',
        headers: {
          cookie: sessionCookie,
          origin: 'https://spa.example.com',
          host: 'api.example.com',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('allows direct same-origin API requests matching Host', () => {
      const result = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: 'http://localhost:3002',
          host: 'localhost:3002',
        },
      });

      expect(result.allowed).toBe(true);
    });

    it('skips safe HTTP methods (GET, HEAD, OPTIONS)', () => {
      for (const method of ['GET', 'HEAD', 'OPTIONS']) {
        const result = invokeMiddleware([], {
          method,
          headers: {
            cookie: sessionCookie,
            origin: 'https://evil.com',
            host: 'localhost:3002',
          },
        });
        expect(result.allowed).toBe(true);
      }
    });

    it('skips requests authenticated with explicit Bearer token or API key', () => {
      const bearerRes = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          authorization: 'Bearer token123',
          origin: 'https://evil.com',
          host: 'localhost:3002',
        },
      });
      const apiKeyRes = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          'x-api-key': 'hbm_live_key',
          origin: 'https://evil.com',
          host: 'localhost:3002',
        },
      });

      expect(bearerRes.allowed).toBe(true);
      expect(apiKeyRes.allowed).toBe(true);
    });

    it('skips requests without a valid session cookie or without Origin/Referer headers', () => {
      const noCookieRes = invokeMiddleware([], {
        method: 'POST',
        headers: {
          origin: 'https://evil.com',
          host: 'localhost:3002',
        },
      });
      const emptyCookieRes = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: 'herobm_session=;',
          origin: 'https://evil.com',
          host: 'localhost:3002',
        },
      });
      const noOriginRes = invokeMiddleware([], {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          host: 'localhost:3002',
        },
      });

      expect(noCookieRes.allowed).toBe(true);
      expect(emptyCookieRes.allowed).toBe(true);
      expect(noOriginRes.allowed).toBe(true);
    });
  });
});
