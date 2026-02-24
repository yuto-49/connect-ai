# ConnectAI Matching Execution Plan

Date: February 23, 2026
Owner: Engineering

## 1. Purpose
This plan operationalizes the recommendations and rollout sequence for `spec2.md` and the Jira task board.

This document is the execution source of truth for:
- What to build.
- In what order.
- With what dependencies.
- With which quality and safety gates.

## 2. Inputs Considered
- `docs/spec2.md`
- `docs/jira_task_board.csv`
- Current codebase state (`server`, `client`, `prisma`, Redis and Socket layers)

## 3. Scope
In scope:
- Redis hardening and caching strategy.
- AI planning pipeline eventization.
- Matching domain models and APIs.
- OpenClaw worker topology for profiling and ranking.
- AI Chat matching UI.
- Reliability, observability, and operational controls.

Out of scope:
- Replacing existing social feed/DM architecture end-to-end.
- Replacing dual-agent planner with OpenClaw.
- Full group collaboration redesign.

## 4. Current-State Constraints and Corrections
1. Access-token auth is currently stateless JWT verification, not DB-validated per request.
2. Refresh token sessions are already persisted in Postgres and cached in Redis.
3. Redis is present but lacks stream-consumer and distributed-lock abstractions.
4. Matching models do not yet exist in Prisma schema.

Implementation implication:
- Prioritize additive changes and avoid introducing unnecessary auth round-trips.

## 5. Dependency Plan

## 5.1 Code Dependencies
Required (NEXT):
- `@socket.io/redis-adapter` for cross-instance realtime fanout.
- `fast-json-stable-stringify` (or equivalent) for deterministic canonicalization.
- `prom-client` for metrics collection.

Optional (FUTURE / controlled rollout):
- OpenClaw worker SDK/runtime package (exact package/version pending platform decision).
- Vector support (`pgvector` or external vector service SDK) if embedding-based ranking is enabled.

## 5.2 Infrastructure Dependencies
Required:
- Redis 7 with persistence (AOF enabled in compose already).
- Postgres 16 migration capacity for new matching tables.
- Worker runtime deployment target (containerized sidecar or separate process group).

Optional:
- Vector-capable datastore for semantic ranking.

## 5.3 Configuration Dependencies
Required new environment variables:
- `MATCHING_ENABLED`
- `MATCH_EMBEDDING_ENABLED`
- `AI_RATE_LIMIT_PER_MIN`
- `AUTH_RATE_LIMIT_PER_MIN`
- `MATCH_CACHE_TTL_SEC`
- `PLAN_EVENTS_STREAM`
- `MATCH_JOBS_STREAM`
- `MATCH_DLQ_STREAM`

Optional future variables:
- `EMBEDDING_PROVIDER`
- `EMBEDDING_MODEL`
- `VECTOR_STORE_URL`

## 6. Sprint Plan

## 6.1 Sprint 1 (Foundation + Data Contract)
Goal:
- Build safety-critical foundations and schema contract before user-visible matching.

Included tasks:
- `A1`, `A2`, `A3`, `A4`, `A5`, `A8`
- `B1`, `B2`
- `C1`, `C2`, `C3`, `C4`, `C5`
- `D4`

Expected deliverables:
- Redis utility framework and fallback behavior.
- Feature flags in place.
- Auth/AI rate limits.
- SSE duplicate-stream lock.
- Matching schema migrated.
- Canonicalization + redaction + planHash logic implemented.
- Redis Streams consumer framework with retry/ack support.
- OpenClaw runtime/deployment contract approved.

Sprint 1 exit criteria:
- Migrations deploy cleanly.
- No PII/sensitive-field leakage in canonicalized artifacts.
- SSE and auth remain stable under rate-limit tests.
- Stream framework passes integration tests (including recovery).

## 6.2 Sprint 2 (Matching MVP Backend + UX)
Goal:
- Ship matching MVP end-to-end with structured ranking.

Included tasks:
- `A6`, `A7`
- `B3`, `B4`, `B5`, `B6`
- `C6`
- `D1`, `D2`
- `E1`, `E2`, `E3`, `E4`

Expected deliverables:
- Socket.io Redis adapter enabled for horizontal scale.
- Baseline metrics/tracing available.
- Match visibility and CRUD endpoints live.
- Plan profiler and structured ranker workers running.
- DLQ flow operational.
- AI Chat side panel with connect/dismiss and visibility controls.

Sprint 2 exit criteria:
- Match cards available within SLA after plan delivery.
- Connect/dismiss flows function with cache invalidation.
- Worker failures route to DLQ with replay path.
- UI has clear loading/empty/error states.

## 6.3 Sprint 3 (Hardening + Optimization)
Goal:
- Improve operations, resilience, and product learning loop.

Included tasks:
- `C7`, `D3`, `D5`, `E5`

Expected deliverables:
- Reconciliation job for missed events.
- Worker operations runbook and incident handling.
- Optional embedding worker (if approved).
- Product telemetry for ranking feedback loop.

Sprint 3 exit criteria:
- Backfill job verified as idempotent.
- Runbook validated with DLQ replay drill.
- Telemetry dashboard supports conversion and relevance analysis.

## 7. Recommendation Coverage Matrix

| Recommendation | Covered By | Sprint |
|---|---|---|
| Foundation hardening first | A1-A8 | Sprint 1-2 |
| Data model + API before UI | B1-B6 | Sprint 1-2 |
| Event-driven non-blocking pipeline | C1-C7 | Sprint 1-3 |
| Workerized matching compute | D1-D5 | Sprint 1-3 |
| UI integration after backend contract | E1-E5 | Sprint 2-3 |
| Privacy-first redaction and opt-in matching | B2, B3, C3 | Sprint 1-2 |
| Idempotency + retries + DLQ | C2, C4, C5, C6 | Sprint 1-2 |
| Redis outage graceful fallback | A8 | Sprint 1 |
| Observability and operational readiness | A7, D5, E5 | Sprint 2-3 |

No recommendation from the prior guidance is omitted in this plan.

## 8. Quality Plan
Required test layers:
- Unit tests for redaction, canonicalization, scoring, endpoint validation.
- Integration tests for stream consumers (`XGROUP`, retries, ack, PEL recovery).
- Contract tests for new AI matching endpoints.
- Failure-injection tests for Redis partial outages.
- UI integration tests for connect/dismiss/visibility settings.

Required non-functional checks:
- Rate-limit behavior under burst traffic.
- SSE duplicate-stream prevention.
- Cache hit/miss correctness and invalidation behavior.

## 9. Risk Register and Mitigations
1. Privacy leak risk in matching artifacts.
Mitigation: redact-before-hash/embed policy, dedicated tests, review gate before release.

2. Worker duplication and race conditions.
Mitigation: deterministic planHash, dedupe keys, short TTL distributed locks, upsert writes.

3. Redis availability impact.
Mitigation: fail-open reads from Postgres, async stream emission, reconciliation jobs.

4. OpenClaw runtime ambiguity.
Mitigation: complete `D4` architecture decision in Sprint 1 before production worker rollout.

5. Product quality risk from low-relevance matches.
Mitigation: ship structured ranking first, add telemetry and feedback loop, then embeddings.

## 10. Rollout Strategy
1. Deploy with `MATCHING_ENABLED=false` initially.
2. Enable backend models and workers in shadow mode.
3. Validate metrics and DLQ health.
4. Enable read endpoint for internal users.
5. Enable connect/dismiss actions.
6. Ramp to broader cohorts.
7. Enable optional embedding path only after structured baseline is stable.

## 11. Operational Checklist
Before production enablement:
- Migration applied and rollback plan documented.
- Stream consumer groups created.
- Alerting configured for stream lag, DLQ depth, cache hit rate, worker latency.
- Runbook tested for worker crash and DLQ replay.
- Security review completed for match visibility and redaction paths.

## 12. Immediate Execution Order
Week 1 focus:
1. `A1`, `A2`, `B1`
2. `B2`, `C2`, `C3`
3. `C1`, `C5`, `A5`
4. `A3`, `A4`, `A8`
5. `D4` architecture decision

This sequence maximizes correctness, keeps risk low, and preserves delivery momentum.
