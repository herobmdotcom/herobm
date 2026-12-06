---
id: api-rate-limiting
title: "Rate Limiting & Throttling"
description: "Rate limit tiers, sliding window throttling, HTTP 429 response headers, and exponential backoff strategies."
category: "Developer"
order: 2
resource: "api_keys"
action: "read"
routes:
  - "/admin/developers"
tags: ["rate-limiting", "throttling", "429", "backoff", "api", "security", "developers"]
---

# Rate Limiting

The HeroBM API enforces rate limiting across public and authenticated endpoints to protect system stability and prevent denial-of-service or brute-force attacks.

---

## Rate Limit Tiers

Rate limits are evaluated using a rolling 60-second sliding window based on the client IP address (for standard/public routes) or the authenticated API key identity (`apikey:<apiKeyId>`):

| Endpoint / Context | Rate Limit | Purpose |
| :--- | :--- | :--- |
| **Authentication (`POST /api/auth/login`)** | `5 requests / minute` | Brute-force credential protection |
| **2FA Verification (`POST /api/auth/2fa/verify-login`)** | `5 requests / minute` | Brute-force 2FA token protection |
| **Logout (`POST /api/auth/logout`)** | `30 requests / minute` | Session termination throttling |
| **User Profile (`GET /api/auth/me`)** | `30 requests / minute` | Session validation throttling |
| **Error Telemetry (`POST /api/telemetry/client-errors`)** | `10 requests / minute` | Public telemetry flood protection |
| **Health Checks (`GET /api/health`)** | `120 requests / minute` | Infrastructure monitoring |
| **Standard API Endpoints (Default, per IP)** | `60 requests / minute` | General REST CRUD protection |
| **Authenticated API Keys (per key)** | `1,000 requests / minute` (default) | Configurable in Developer Settings (cached 30s) |

---

## Rate Limit Response Headers & HTTP 429

When rate limits are approached or exceeded, the API provides standard diagnostic headers:

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 45
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 45
```

### Response Body

All error responses are formatted by `AllExceptionsFilter` (`ErrorResponseDto`) and include the `X-Request-Id` correlation header:

```json
{
  "statusCode": 429,
  "errorCode": "TOO_MANY_REQUESTS",
  "message": "ThrottlerException: Too Many Requests",
  "requestId": "c2f8a6e1-7b4d-4d9a-8c3e-9f1a2b3c4d5e",
  "timestamp": "2026-12-06T09:00:00.000Z",
  "path": "/api/sales-orders"
}
```

---

## Handling 429 Errors with Exponential Backoff

Clients should inspect the `Retry-After` header and implement exponential backoff:

```javascript
async function fetchWithRetry(url, options, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    const res = await fetch(url, options);
    
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get('Retry-After') || '1', 10);
      const waitTime = retryAfter * 1000 || Math.pow(2, i) * 1000;
      console.warn(`Rate limited. Waiting ${waitTime}ms before retry...`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
      continue;
    }
    
    return res;
  }
  throw new Error('Max retries exceeded');
}
```
