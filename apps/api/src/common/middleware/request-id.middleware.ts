import * as crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

export interface RequestWithId extends Request {
  requestId?: string;
}

export function resolveRequestId(
  headerValue: string | string[] | undefined,
): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (SAFE_REQUEST_ID_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return `req_${crypto.randomUUID()}`;
}

export function requestIdMiddleware(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): void {
  const requestId = resolveRequestId(req.headers?.['x-request-id']);
  req.requestId = requestId;
  if (!res.headersSent) {
    res.setHeader('X-Request-Id', requestId);
  }
  next();
}
