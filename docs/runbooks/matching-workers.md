# Matching Workers Runbook

## Start workers

```bash
cd server
npm run workers:setup-streams
npm run workers:start
```

## Stop workers
- Send `SIGINT` / `SIGTERM` to worker processes.
- Confirm no process is left with `ps`.

## Check stream lag

```bash
redis-cli XPENDING "connectai:development:stream:plan_events" "cg:plan_profiler"
redis-cli XPENDING "connectai:development:stream:match_jobs" "cg:match_ranker"
```

## Check DLQ depth

```bash
redis-cli XLEN "connectai:development:stream:match_jobs:dlq"
```

## Replay DLQ

```bash
cd server
npm run workers:dlq-replay
```

## Trigger reconciliation manually

```bash
cd server
npm run workers:reconcile-once
```

## Disable matching quickly
Set env var:

```bash
MATCHING_ENABLED=false
```

Restart API + workers after changing env.

## Common failures
1. Consumer group missing
- Run `npm run workers:setup-streams`.

2. Stuck pending entries
- Ensure worker is healthy.
- Check `XAUTOCLAIM` behavior in logs.
- Replay DLQ if messages exceeded retries.

3. Redis unavailable
- API falls back to Postgres for reads.
- Queueing and cache updates resume once Redis recovers.
- Run reconciliation to recover missed plan events.

## End-to-end verification
1. Enable matching and set thread visibility opt-in.
2. Deliver or revise a plan in AI chat.
3. Verify `plan_events` stream receives event.
4. Verify `PlanProfile` row is upserted.
5. Verify `PlanMatchCandidate` rows are generated.
6. Call `GET /api/ai/threads/:threadId/matches` and confirm match cards.
