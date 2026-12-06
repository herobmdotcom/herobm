/**
 * API client for portal frontends.
 * All requests go through Next.js rewrite (/api/* → backend) on the same origin.
 * Authentication is managed via an httpOnly, SameSite=Lax session cookie set by
 * the backend — JWTs are never stored in localStorage or accessible to JavaScript.
 * Non-sensitive user display metadata (role, username, permissions) is cached in
 * localStorage only for offline/booting fallback.
 */

export class ApiError extends Error {
  public status: number;
  public data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
    this.name = 'ApiError';
  }
}

const LEGACY_TOKEN_KEY = 'herobm_token';
const USER_ID_KEY = 'herobm_user_id';
const ROLE_KEY = 'herobm_role';
const USERNAME_KEY = 'herobm_username';
const DISPLAY_NAME_KEY = 'herobm_display_name';
const PERMISSIONS_KEY = 'herobm_permissions';

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* storage unavailable */ }
}

import { setSdkConfig } from '@herobm/sdk';

// Actively purge any legacy JWT left in localStorage from pre-BL-058 sessions
writeStorage(LEGACY_TOKEN_KEY, null);

let userId: string | null = readStorage(USER_ID_KEY);
let role: string | null = readStorage(ROLE_KEY);
let username: string | null = readStorage(USERNAME_KEY);
let displayName: string | null = readStorage(DISPLAY_NAME_KEY);

// Wire up @herobm/sdk: cookies are attached automatically via credentials: 'same-origin'.
// baseUrl: '/api' works seamlessly with both /api/... SDK paths (deduplicated by joinApiUrl)
// and relative customFetch paths (e.g. /help/topics).
if (typeof setSdkConfig === 'function') {
  setSdkConfig({
    baseUrl: '/api',
    getToken: () => null,
    onUnauthorized: () => clearSessionAndReload(),
    onError: (error) => reportError(error, 'SDK'),
  });
}

export async function login(user: string, pass: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password: pass }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new ApiError(errData?.message ?? 'Login failed', res.status, errData);
  }
  const data = await res.json();

  if (data.twoFactorRequired) {
    clearSession();
    return data;
  }

  role = data.role;
  username = data.username || user;
  displayName = data.displayName || null;
  writeStorage(LEGACY_TOKEN_KEY, null);
  writeStorage(ROLE_KEY, role);
  writeStorage(USERNAME_KEY, username);
  writeStorage(DISPLAY_NAME_KEY, displayName);
  return data;
}

export async function verify2FaLogin(tempToken: string, code: string) {
  const res = await fetch('/api/auth/2fa/verify-login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tempToken, code }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new ApiError(errData?.message ?? '2FA verification failed', res.status, errData);
  }
  const data = await res.json();

  role = data.role;
  username = data.username;
  displayName = data.displayName || null;
  writeStorage(LEGACY_TOKEN_KEY, null);
  writeStorage(ROLE_KEY, role);
  writeStorage(USERNAME_KEY, username);
  writeStorage(DISPLAY_NAME_KEY, displayName);
  return data;
}

export function getUserId() { return userId; }
export function getRole() { return role; }
export function getUsername() { return username; }
export function getDisplayName() { return displayName; }
export function getPermissions(): { resource: string; action: string; effect: string }[] {
  const raw = readStorage(PERMISSIONS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function clearSession() {
  userId = null;
  role = null;
  username = null;
  displayName = null;
  writeStorage(LEGACY_TOKEN_KEY, null);
  writeStorage(USER_ID_KEY, null);
  writeStorage(ROLE_KEY, null);
  writeStorage(USERNAME_KEY, null);
  writeStorage(DISPLAY_NAME_KEY, null);
  writeStorage(PERMISSIONS_KEY, null);
}

export async function logout() {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    // Best-effort server cookie clear; always clear local UI state
  }
  clearSession();
  if (typeof window !== 'undefined') window.location.reload();
}

/** Clear cached UI state and reload so AuthGate shows the login screen. */
function clearSessionAndReload(): never {
  clearSession();
  reportError(new Error('Session expired — forcing reload'), 'apiFetch');
  if (typeof window !== 'undefined') window.location.reload();
  throw new Error('Session expired');
}

/**
 * Validate the current httpOnly session cookie against the API.
 * Returns true if valid, false if unauthenticated/expired (and clears cached UI state).
 * Used by AuthGate on startup as the single source of truth for session status.
 */
export async function validateSession(): Promise<{ valid: boolean; data?: any; fromCache?: boolean }> {
  const hasCachedSession = Boolean(getUsername() || getRole());
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 3500) : null;

    const res = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data.userId) {
        userId = data.userId;
        writeStorage(USER_ID_KEY, userId);
      }
      if (data.role) {
        role = data.role;
        writeStorage(ROLE_KEY, role);
      }
      if (data.username) {
        username = data.username;
        writeStorage(USERNAME_KEY, username);
      }
      if (data.displayName !== undefined) {
        displayName = data.displayName;
        writeStorage(DISPLAY_NAME_KEY, displayName);
      }
      if (Array.isArray(data.permissions)) {
        writeStorage(PERMISSIONS_KEY, JSON.stringify(data.permissions));
      }
      return { valid: true, data, fromCache: false };
    }
    // Backend explicitly rejected the session cookie as missing/expired/invalid
    if (res.status === 401 || res.status === 403) {
      console.info(`[validateSession] Session rejected/expired (Status: ${res.status})`);
      clearSession();
      return { valid: false };
    }
    // Server error (e.g. 502/503/504 while API is booting) — preserve cached session only if one exists
    if (!hasCachedSession) {
      return { valid: false };
    }
    console.warn(`[validateSession] API unavailable (Status: ${res.status}). Preserving cached session.`);
    return {
      valid: true,
      data: {
        userId: getUserId(),
        role: getRole(),
        username: getUsername(),
        displayName: getDisplayName(),
        permissions: getPermissions(),
      },
      fromCache: true,
    };
  } catch (err) {
    // Network error or timeout (API starting up) — preserve cached session only if one exists
    if (!hasCachedSession) {
      return { valid: false };
    }
    console.warn('[validateSession] API unreachable or timed out. Preserving cached session.', err);
    return {
      valid: true,
      data: {
        userId: getUserId(),
        role: getRole(),
        username: getUsername(),
        displayName: getDisplayName(),
        permissions: getPermissions(),
      },
      fromCache: true,
    };
  }
}

/**
 * Fetches data from the API (GET requests).
 * The httpOnly session cookie is attached automatically via credentials: 'same-origin'.
 */
export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> ?? {}),
  };

  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
  if (res.status === 401) clearSessionAndReload();
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new ApiError(errData?.message ?? `API error: ${res.status}`, res.status, errData);
  }
  return res.json();
}

/**
 * Fetch for binary data (e.g. PDF reports).
 */
export async function apiFetchBlob(path: string, init?: RequestInit): Promise<Blob> {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) clearSessionAndReload();
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let errData;
    try { errData = errText ? JSON.parse(errText) : null; } catch { errData = { message: errText }; }
    throw new ApiError(errData?.message ?? `API error: ${res.status}`, res.status, errData);
  }
  return res.blob();
}

/**
 * Performs state-mutating requests (POST, PATCH, DELETE) with a JSON body.
 */
export async function apiMutate<T = unknown>(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) clearSessionAndReload();
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new ApiError(errData?.message ?? `API error: ${res.status}`, res.status, errData);
  }
  const contentLength = res.headers.get('content-length');
  if (res.status === 204 || contentLength === '0') return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text);
}

/**
 * Perform an authenticated multipart/form-data upload.
 */
export async function apiUpload<T = unknown>(
  path: string,
  formData: FormData,
  method: 'POST' | 'PATCH' = 'POST',
): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    body: formData,
  });
  if (res.status === 401) clearSessionAndReload();
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new ApiError(errData?.message ?? `Upload failed: ${res.status}`, res.status, errData);
  }
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text);
}

/**
 * Report a client-side error to the centralized telemetry endpoint.
 * Also logs to console for local dev visibility.
 * Fire-and-forget — never throws or blocks the caller.
 */
export function reportError(err: unknown, component?: string): void {
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  // eslint-disable-next-line no-restricted-syntax -- External API integration boundaries where exact types are unknown.
  console.error(`[${component ?? 'unknown'}]`, message, err);
  try {
    fetch('/api/telemetry/client-errors', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        message,
        stack,
        component,
        url: typeof window !== 'undefined' ? window.location.href : undefined,
      }),
    }).catch(() => {
      /* telemetry delivery is best-effort */
    });
  } catch {
    /* guard against environments where fetch is unavailable */
  }
}
