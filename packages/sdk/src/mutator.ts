import { getSdkConfig, SdkConfig } from './config';

export interface SdkRequestInit extends RequestInit {
  sdkConfig?: Partial<SdkConfig>;
}

/**
 * Standardized API Error class matching the backend error shape.
 */
export class SdkApiError extends Error {
  public status: number;
  public data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
    this.name = 'SdkApiError';
  }
}

const API_PREFIX_EXCLUDED_PATHS = ['/llms.txt', '/internal/setup/webhook'];

/**
 * Join a configured SDK baseUrl with an OpenAPI endpoint path, collapsing
 * duplicate `/api` boundaries when callers pass a baseUrl ending in `/api`
 * alongside `/api/...` paths emitted by the unified OpenAPI spec, and stripping
 * `/api` from `baseUrl` for prefix-excluded root routes (`/llms.txt`,
 * `/internal/setup/webhook`).
 */
export function joinApiUrl(baseUrl: string, url: string): string {
  const trimmedBase = (baseUrl || '').replace(/\/+$/, '');
  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  const pathOnly = normalizedPath.split(/[?#]/, 1)[0];

  if (trimmedBase.endsWith('/api')) {
    if (pathOnly === '/api' || pathOnly.startsWith('/api/')) {
      return `${trimmedBase}${normalizedPath.slice(4)}`;
    }

    if (
      API_PREFIX_EXCLUDED_PATHS.includes(pathOnly) ||
      pathOnly.startsWith('/llms.txt/')
    ) {
      return `${trimmedBase.slice(0, -4)}${normalizedPath}`;
    }
  }

  return `${trimmedBase}${normalizedPath}`;
}

/**
 * Custom fetch mutator for Orval.
 * Automatically injects the Base URL, JWT Authorization header, and x-api-key header.
 * Handles 401 status codes securely.
 */
export const customFetch = async <T>(
  url: string,
  options?: SdkRequestInit,
  configOverride?: Partial<SdkConfig>,
): Promise<T> => {
  const { sdkConfig: optionSdkConfig, ...fetchOptions } = options ?? {};
  const sdkConfig: SdkConfig = {
    ...getSdkConfig(),
    ...optionSdkConfig,
    ...configOverride,
  };
  const token = sdkConfig.getToken();
  const apiKey = sdkConfig.getApiKey?.();

  const headers = new Headers(fetchOptions.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (apiKey && !headers.has('x-api-key')) {
    headers.set('x-api-key', apiKey);
  }

  // Ensure content-type is set for JSON payloads
  if (
    fetchOptions.method !== 'GET' &&
    fetchOptions.method !== 'DELETE' &&
    fetchOptions.body &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const fullUrl = joinApiUrl(sdkConfig.baseUrl, url);

  const response = await fetch(fullUrl, {
    ...fetchOptions,
    credentials: fetchOptions.credentials ?? 'same-origin',
    headers,
  });

  if (response.status === 401) {
    sdkConfig.onUnauthorized();
  }

  if (!response.ok) {
    let errData;
    const text = await response.text().catch(() => '');
    try {
      errData = text ? JSON.parse(text) : null;
    } catch {
      errData = { message: text };
    }
    
    const error = new SdkApiError(
      errData?.message ?? `API error: ${response.status}`,
      response.status,
      errData
    );
    
    sdkConfig.onError(error);
    throw error;
  }

  const contentLength = response.headers.get('content-length');
  const isEmpty = response.status === 204 || contentLength === '0';
  
  let data: unknown = undefined;
  if (!isEmpty) {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/pdf') || contentType.includes('application/octet-stream') || contentType.includes('image/') || contentType.includes('application/zip')) {
      data = await response.blob();
    } else {
      const text = await response.text();
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
    }
  }

  return {
    data,
    status: response.status,
    headers: response.headers,
  } as unknown as T;
};
