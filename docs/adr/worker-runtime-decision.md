# ADR: Matching Worker Runtime Strategy

Date: 2026-02-23
Status: Accepted

## Context
ConnectAI needs background workers for post-plan matching (plan profiling and ranking) without impacting API latency or SSE stability.

## Decision
Use Node.js worker processes in `server/src/workers/` for the current implementation phase.

## Why
- Reuses existing TypeScript + Prisma + Redis stack.
- No runtime migration required for API service.
- Faster delivery for matching MVP.
- Clear process isolation from Express routes.

## Alternatives Considered
1. OpenClaw SDK runtime immediately.
- Rejected for current sprint due integration uncertainty and schedule risk.

2. In-process background jobs inside API server.
- Rejected because it risks API latency and SSE responsiveness.

## Consequences
Positive:
- Fast delivery and easy debugging.
- Independent worker scaling.

Negative:
- We implement retry/recovery/monitoring mechanics ourselves.
- Future migration adapter needed if/when OpenClaw runtime is adopted.

## Migration Plan to OpenClaw
- Keep business logic isolated in `matching/*` modules.
- Keep stream handling isolated in `workers/stream-consumer.ts`.
- Wrap existing worker handlers in OpenClaw runtime adapters when platform is ready.
