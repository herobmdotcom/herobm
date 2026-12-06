# HeroBM MCP Server

HeroBM ships two cleanly separated Model Context Protocol (MCP) servers in `apps/mcp-server`:

1. **`herobm-mcp` (`src/index.ts`) — Pure HTTP Runtime MCP Server:**
   - 100% HTTP-backed (`API_URL` + `HEROBM_AGENT_KEY`), zero PostgreSQL credentials, zero `child_process`, and zero mandatory local repository dependency.
   - Progressive two-stage OpenAPI discovery (`list_api_domains`, `search_api_endpoints`, compact paginated `get_api_endpoints`, `get_endpoint_schema`), guarded API execution (`call_herobm_api` with `--read-only`, timeout, binary/PDF handling, and 32 KB response truncation), `@herobm/shared`-backed webhook schema inspection (`list_webhook_events`, `get_webhook_payload_schema`), and state machine discovery (`get_state_machines`).
   - Supports both `stdio` (default) and Streamable HTTP (`--transport http --port 3100`, bound to `127.0.0.1` by default).

2. **`herobm-dev-mcp` (`src/dev-index.ts`) — Local Developer Introspection Server:**
   - Exposes `list_database_tables`, `get_table_schema`, `list_build_targets` (`make help`), `list_documentation_topics`, and `read_documentation` (64 KB cap, symlink-safe, excludes `archive`/`continuous_improvement`/`node_modules`/dotfiles).

---

## Runtime Configuration (`herobm-mcp`)

| Variable / Flag | Default | Description |
|---|---|---|
| `API_URL` | `http://127.0.0.1:3001/api` | Base URL for the HeroBM API |
| `HEROBM_AGENT_KEY` | *(optional)* | API key sent via `x-api-key` when incoming transport headers are absent |
| `HEROBM_OPENAPI_URL` | `${API_URL}/openapi.json` | Override OpenAPI JSON URL (falls back to `HEROBM_OPENAPI_PATH` / `OPENAPI_SPEC_PATH` / `docs/developers/openapi.json`) |
| `--read-only` / `HEROBM_MCP_READ_ONLY=true` | `false` | Blocks all non-`GET`/`HEAD` requests in `call_herobm_api` before HTTP dispatch |
| `--transport stdio\|http` / `MCP_TRANSPORT` | `stdio` | Transport mode |
| `--host <ip>` / `MCP_HOST` | `127.0.0.1` | Bind host in HTTP mode |
| `--port <port>` / `MCP_PORT` | `3100` | Bind port in HTTP mode (`/mcp` and `GET /health`) |
| `HEROBM_API_TIMEOUT_MS` | `30000` | Request timeout for `call_herobm_api` |
| `HEROBM_MCP_MAX_RESPONSE_CHARS` | `32768` | Maximum response characters before truncation guidance |

---

## Client Setup

### 1. Cursor (Local `stdio`)
1. Go to **Settings > Features > MCP Servers** and click **+ Add new MCP server**.
2. Name: `herobm`, Type: `command`.
3. Command: `npm run dev -s -w apps/mcp-server` (or `node dist/index.js --read-only` for safe read-only mode).

### 2. Claude Desktop (`stdio` / `--read-only`)
Edit `claude_desktop_config.json` (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS, `%APPDATA%\Claude\claude_desktop_config.json` on Windows):

```json
{
  "mcpServers": {
    "herobm": {
      "command": "npm",
      "args": ["run", "start", "-s", "-w", "apps/mcp-server", "--", "--read-only"],
      "cwd": "/ABS/PATH/TO/herobm",
      "env": {
        "API_URL": "http://127.0.0.1:3001/api",
        "HEROBM_AGENT_KEY": "<REDACTED>"
      }
    }
  }
}
```

### 3. Remote / Streamable HTTP (`--transport http`)
Build and start the HTTP runtime server:

```bash
npm run build -w apps/mcp-server
npm run start -w apps/mcp-server -- --transport http --port 3100
```

- Health check: `GET http://127.0.0.1:3100/health`
- MCP endpoint: `http://127.0.0.1:3100/mcp`
- Incoming `Authorization: Bearer ...` and `x-api-key` headers on `/mcp` requests are forwarded per-request to HeroBM API calls (falling back to `HEROBM_AGENT_KEY` if omitted).

### 4. Local Developer Tools (`herobm-dev-mcp`)
For local DB schema, `make help`, and `docs/` browsing:

```bash
npm run dev:tools -s -w apps/mcp-server
# Or built:
npm run start:dev-tools -s -w apps/mcp-server
```

---

## Verification & Testing

```bash
npm run typecheck -w apps/mcp-server
npm run build -w apps/mcp-server
npm run test:unit -w apps/mcp-server
```
