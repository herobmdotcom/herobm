import { extractSessionCookie } from '../../auth/auth-cookie.util';

export interface CsrfRequestLike {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  cookies?: Record<string, unknown>;
}

export interface CsrfResponseLike {
  status: (code: number) => { json: (body: unknown) => void };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const INVALID_HOST_CHARS = /[\s/\\?#@]/;

function firstHeaderValue(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  const first = raw.split(',')[0]?.trim();
  return first ? first : null;
}

function normalizeOriginHeader(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeRefererOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function originFromHost(
  host: string,
  protocol: 'http' | 'https',
): string | null {
  if (!host || INVALID_HOST_CHARS.test(host)) {
    return null;
  }
  return normalizeOriginHeader(`${protocol}://${host}`);
}

function addHostOrigins(
  target: Set<string>,
  host: string | null,
  forwardedProto?: string | null,
): void {
  if (!host) return;
  if (forwardedProto) {
    if (forwardedProto !== 'http' && forwardedProto !== 'https') {
      return;
    }
    const origin = originFromHost(host, forwardedProto);
    if (origin) target.add(origin);
    return;
  }
  const httpOrigin = originFromHost(host, 'http');
  if (httpOrigin) target.add(httpOrigin);
  const httpsOrigin = originFromHost(host, 'https');
  if (httpsOrigin) target.add(httpsOrigin);
}

/**
 * ADV-264 / ADV-298: CSRF Origin/Referer verification for cookie-authenticated
 * state-changing requests.
 *
 * Evaluates browser `Origin` (falling back to `Referer` when `Origin` is absent)
 * against:
 *  1. Explicitly configured `CORS_ORIGINS`
 *  2. Same-origin `Host` header (direct API requests)
 *  3. Same-origin `X-Forwarded-Host` (strictly matched with `X-Forwarded-Proto`
 *     when present), which Next.js `rewrites()` and reverse proxies set to the
 *     browser-facing host when rewriting `Host` to the internal backend address.
 */
export function createCsrfOriginMiddleware(corsOrigins: string | string[]) {
  const configuredOrigins = new Set<string>();
  const rawList = Array.isArray(corsOrigins)
    ? corsOrigins
    : typeof corsOrigins === 'string'
      ? [corsOrigins]
      : [];

  for (const entry of rawList) {
    if (typeof entry !== 'string') continue;
    const normalized = normalizeOriginHeader(entry.trim());
    if (normalized) {
      configuredOrigins.add(normalized);
    }
  }

  return (
    req: CsrfRequestLike,
    res: CsrfResponseLike,
    next: () => void,
  ): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const hasSessionCookie = Boolean(extractSessionCookie(req));
    const hasExplicitAuth =
      Boolean(req.headers.authorization) || Boolean(req.headers['x-api-key']);

    if (!hasSessionCookie || hasExplicitAuth) {
      next();
      return;
    }

    const rawOrigin = firstHeaderValue(req.headers.origin);
    const rawReferer = firstHeaderValue(req.headers.referer);

    if (!rawOrigin && !rawReferer) {
      next();
      return;
    }

    const requestOrigin = rawOrigin
      ? normalizeOriginHeader(rawOrigin)
      : rawReferer
        ? normalizeRefererOrigin(rawReferer)
        : null;

    if (!requestOrigin) {
      res.status(403).json({
        statusCode: 403,
        message: 'CSRF origin check failed',
      });
      return;
    }

    if (configuredOrigins.has(requestOrigin)) {
      next();
      return;
    }

    const sameOrigins = new Set<string>();
    const forwardedProto = firstHeaderValue(
      req.headers['x-forwarded-proto'],
    )?.toLowerCase();

    const directHost = firstHeaderValue(req.headers.host);
    addHostOrigins(sameOrigins, directHost, forwardedProto);

    const forwardedHost = firstHeaderValue(req.headers['x-forwarded-host']);
    addHostOrigins(sameOrigins, forwardedHost, forwardedProto);

    if (!sameOrigins.has(requestOrigin)) {
      res.status(403).json({
        statusCode: 403,
        message: 'CSRF origin check failed',
      });
      return;
    }

    next();
  };
}
