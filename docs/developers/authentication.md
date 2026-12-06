---
id: api-authentication
title: "API Authentication"
description: "API Key (machine-to-machine) and JWT Bearer token authentication mechanisms, headers, and security best practices."
category: "Developer"
order: 1
resource: "api_keys"
action: "read"
routes:
  - "/admin/developers"
tags: ["api", "auth", "jwt", "api-keys", "security", "developers", "integration"]
---

# Authentication

The HeroBM API supports dual authentication mechanisms: **API Keys** for backend integrations and automated scripts, and **Session Cookies / JWT Bearer Tokens** for interactive user sessions.

---

## 1. API Key Authentication (Machine-to-Machine)

API keys are generated with the `hbm_sk_` prefix followed by 32 bytes of cryptographically secure random entropy (`hbm_sk_${randomBytes(32).toString('hex')}`), using a 12-character indexed lookup prefix (`hbm_sk_` + 5 hex chars). Legacy unprefixed 64-character hex keys remain supported via `x-api-key` for backwards compatibility.

### Generating & Managing API Keys

1. Log in to the Operations Portal with administrator privileges.
2. Navigate to **Technical** → **Developers** (`/admin/developers`).
3. Click **+ Add Key**, enter a descriptive name, assign a Casbin role (e.g. `admin`, `agent`, `viewer`), and optionally specify least-privilege `scopes` (`[{ resource, action }]`) and an `expiresAt` ISO-8601 timestamp.
   - When `scopes` is `null`/omitted, the key inherits the full permissions of its assigned Casbin role.
   - When `scopes` is an array, permissions are strictly intersected with the Casbin role (no privilege escalation beyond the base role).
4. Copy the generated secret key. You can later inspect (`GET /api/api-keys/:id`), update (`PATCH /api/api-keys/:id`), or revoke (`DELETE /api/api-keys/:id`) keys.

> [!WARNING]
> Your secret key will only be shown to you **once** in the Secret Modal. The database stores only a salted bcrypt hash (cost 10). If you lose the key, you must revoke it and generate a new one.

### Supplying the API Key

Provide your API key in the `x-api-key` HTTP header (recommended; works for both `hbm_sk_...` and legacy unprefixed keys) or as `Authorization: Bearer hbm_sk_...` (supported exclusively for `hbm_sk_`-prefixed keys):

#### Example (cURL)

```bash
curl -X GET "https://api.yourdomain.com/api/sales-orders" \
  -H "x-api-key: hbm_sk_<REDACTED>" \
  -H "Accept: application/json"
```

#### Example (Node.js / fetch)

```javascript
const response = await fetch('https://api.yourdomain.com/api/sales-orders', {
  headers: {
    'x-api-key': process.env.HEROBM_API_KEY,
    'Accept': 'application/json'
  }
});
const data = await response.json();
```

---

## 2. User Sessions (`herobm_session` Cookie, JWT Bearer & 2FA)

When logging in via `POST /api/auth/login`:

1. **Standard Login (No 2FA):** The API issues an 8-hour JWT (`access_token`) **and** sets an `httpOnly`, `SameSite=Lax` cookie named `herobm_session` (`maxAge: 8h`).
   - `JwtStrategy` extracts `herobm_session` from cookies **first**, falling back to `Authorization: Bearer <jwt_access_token>`.
   - Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) are protected by CSRF `Origin`/`Referer` verification (`CsrfOriginMiddleware`).
   - End a session with `POST /api/auth/logout`, which clears `herobm_session`.
2. **Two-Factor Authentication (2FA Enabled):** `POST /api/auth/login` returns `{ twoFactorRequired: true, tempToken }` (a 5-minute temporary token rejected on regular API routes). Complete login by submitting the TOTP code to `POST /api/auth/2fa/verify-login` with `{ tempToken, token }`, which issues the full session cookie and `access_token`.

Programmatic clients using Bearer auth supply the token in the `Authorization` header:

```bash
curl -X GET "https://api.yourdomain.com/api/auth/me" \
  -H "Authorization: Bearer <jwt_access_token>"
```

---

## Security Best Practices

- **Never embed API keys in client-side applications**: Client-side single-page apps (SPAs) expose headers in the browser network inspector. Always proxy external requests through your backend server.
- **Rotate keys regularly**: Revoke unused or compromised keys under **Technical** → **Developers**.
- **Role Scoping**: Assign the least privileged role required for the integration.
