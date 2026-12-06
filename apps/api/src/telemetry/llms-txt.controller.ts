import { Controller, Get, Header, HttpCode } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SkipCasbin } from '../auth/casbin.guard';
import { Public } from '../auth/public.decorator';
import { RATE_LIMITS } from '../common/config/throttler.config';

const LLMS_TXT_CONTENT = `# HeroBM API — Agent Integration Guide

## Discovery
- OpenAPI 3.0 Spec: GET /api/openapi.json
- Health Check: GET /api/health
- Base URL Prefix: All REST API routes are mounted under /api (default local port 3001).

## Authentication
- API Keys (recommended for agents & services):
  - Header: x-api-key: hbm_sk_<REDACTED>
  - Or Bearer: Authorization: Bearer hbm_sk_<REDACTED>
- Interactive JWT sessions:
  - Header: Authorization: Bearer <jwt> (or httpOnly session cookie)

## Pagination & Filtering
- List endpoints return { data, limit, nextCursor, prevCursor } (cursor pagination).
- Query params: ?limit=50&cursor=<token>&direction=next|prev
- Sparse Fieldsets: Pass ?fields=id,stateCode,lines.productId to restrict returned fields.

## Reliability & Idempotency
- Send Idempotency-Key: <uuid> on state-mutating POST/PATCH/DELETE requests to safely retry without duplicates.
- Error responses use structured JSON with statusCode, code, message, and X-Request-Id correlation header.

## Webhooks & Outbox Events
- Manage subscriptions via /api/webhooks.
- Deliveries include webhook-id, webhook-timestamp, and webhook-signature headers (Standard Webhooks).
`;

@ApiTags('System')
@Controller()
@Public()
@SkipCasbin()
@Throttle({ default: RATE_LIMITS.HEALTH })
export class LlmsTxtController {
  @Get('llms.txt')
  @SkipCasbin()
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiProduces('text/plain', 'application/json')
  @ApiOperation({
    summary: 'Agent Integration Guide (llms.txt)',
    description:
      'Returns a concise plain-text integration guide for AI agents and automated API clients.',
  })
  @ApiOkResponse({
    description: 'Concise plain-text guide for AI agents',
    schema: { type: 'string' },
  })
  getLlmsTxt(): string {
    return LLMS_TXT_CONTENT;
  }
}
