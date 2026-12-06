---
id: tech-engineering-standards
title: "Engineering Standards, QA & Immune System"
description: "Quality assurance standards: 5-Tier Verification testing hierarchy, Continuous Improvement protocol, AST structural tests, and Makefile orchestration."
category: "Architecture & Engineering"
order: 4
resource: "system_logs"
action: "read"
tags: ["testing", "qa", "continuous-improvement", "advisories", "ast", "invariants", "makefile", "standards"]
---

# Engineering Standards, QA & Immune System

HeroBM adheres to strict quality assurance gates and an automated "Immune System" architecture to prevent convention drift and ensure regression resilience.

---

## 1. The 5-Tier Verification Hierarchy

HeroBM balances rapid developer iteration with comprehensive regression testing across five tiers:

| Tier | Name | Latency | Scope & Command |
| :--- | :--- | :--- | :--- |
| **Tier 0** | Dev Inner Loop | Sub-second to 5s | `make check-types`, `make check-lint`, `make test-single TEST=<file>` |
| **Tier 1** | Fast Verification Gate | < 25s | `make verify-fast` (Types, linting, in-memory unit tests, schema drift, dependency checks) |
| **Tier 2** | Subsystem Gates | 30s to 60s | `make verify-api` (PostgreSQL transactional tests) & `make verify-portal` (Next.js build) |
| **Tier 3** | CI & Structural Gates | 2 to 3m | `make test-structural` / GitHub Actions CI (AST structural invariants, Knip, sharded unit tests, portal build, Postgres API E2E) |
| **Tier 4** | Heavy Regression & Pre-Push | 5 to 10m | `make test-heavy` (isolated container stack, relays, Playwright E2E), `make verify-all`, and `make pre-push` (`verify-all` + `build-images`) |

---

## 2. Continuous Improvement & Immune System Protocol

Bugs, security issues, and architectural drift are treated as system infections under the CI Protocol:

```
[Issue Identified] ──► [Advisory Filed (.agents/workflows/advisory-resolution.md)]
                                 │
                                 ▼
                     [Tactical Fix Implemented]
                                 │
                                 ▼
                     [Domain-Native Immunization Test Added]
                     (AST in infra/tests/ | dbt YAML in pipelines/ | Specs in apps/)
                                 │
                                 ▼
                     [Documentation Updated & Verified]
```

### Invariant Testing with TypeScript AST (`ts-morph`)
Whenever a code architecture, security, or boundary violation is resolved, an automated AST test is added to `infra/tests/` to prevent recurrence across all workspaces. Key structural boundary suites include:
- **Single-Writer Table Boundaries (`test_financial_table_write_boundaries.ts`)**: Enforces that each database table is written to exclusively by its authorized domain service, preventing cross-module database pollution.
- **Pass-the-TX Completeness (`test_adv_104_no_unpassed_tx.ts`, `test_adv_142_pass_the_tx_completeness.ts`)**: Ensures all service methods participating in transactions receive and propagate the active `tx` handle without falling back to unmanaged pool connections.
- **Audit Mutation Parity (`test_adv_099_emit_event_mutations.ts`, `test_adv_103_no_spurious_events.ts`)**: Verifies that every mutation emits an audit event and no method emits spurious events without performing writes.

*Note: Non-architectural bugs (such as ELT SQL transforms, dbt schema constraints, or business logic) are immunized in their domain-native test suites (e.g. dbt schema YAML tests, `tools/test_data_counts.py` via `make test-data`, or NestJS/RTL spec files) rather than pseudo-structural regex scripts.*

---

## 3. Observability & Logging Standards

- **Logging & Rotation**: Container logs use Docker/Podman `json-file` logging with 20MB rotation (`max-file: 3`). `apps/worker` emits native structured JSON logs via Pino (`apps/worker/src/logger.ts`), while `apps/api` writes timestamped plain-text logs via `FileLoggerService` to stdout and `./logs/api.log` (20MB rotation), with structured JSON error payloads emitted by `AllExceptionsFilter`.
- **Audit Event Trail**: All database mutations emit structured audit events capturing actor, entity ID, action, and payload diffs.
- **Health Diagnostics**: The NestJS API exposes `GET /api/health` returning liveness metadata (`{ status: 'ok', uptime, timestamp }`), while the outbox worker (`apps/worker`) exposes `GET /health` probing live PostgreSQL (`SELECT 1`) and Redis (`PING`) connectivity.

---

## 4. Canonical Makefile Command Reference

All build, test, and infrastructure tasks are orchestrated via Makefile targets:

- `make fast-install`: Bootstrap dependencies, environment variables, database containers, and system seeds.
- `make verify-fast`: Mandatory task verification gate (runs types, lint, unit tests, schema drift).
- `make dev-db-generate NAME=<name>`: Generate a linear, tracked Drizzle schema migration.
- `make migrate`: Execute all pending PostgreSQL migrations.
- `make test-api-unit` / `make test-portal-unit`: Fast workspace unit tests.
- `make test-single TEST=<name>`: Run a specific test suite or AST structural test.
