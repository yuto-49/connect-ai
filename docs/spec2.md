# ConnectAI (my-era) — Engineering Specification v2

## 1. Purpose

This document is the unified engineering spec for ConnectAI. It merges the current implemented system with the planned Redis + OpenClaw integration, extending those technologies beyond plan matching into the full application stack: auth sessions, feed ranking, notifications, DMs, AI streaming, and the node map.

Every section marks its status: **[LIVE]** for shipped code, **[NEXT]** for near-term work, **[FUTURE]** for later phases.

---

## 2. Architecture Overview

### 2.1 Tech Stack (Updated)

| Layer | Current [LIVE] | Addition [NEXT] |
|---|---|---|
| Frontend | React 18, TypeScript, Vite, TailwindCSS, Zustand | — |
| Backend API | Node.js, Express, TypeScript | OpenClaw sidecar workers |
| Database | PostgreSQL + Prisma | — |
| Realtime | Socket.io (DMs + notifications) | Redis Pub/Sub transport layer |
| Cache / State | Redis (session store) | Redis Streams, Redis caching layer, Redis locks |
| AI | Anthropic SDK with model fallback | OpenClaw workflow orchestration for post-plan pipeline |
| Queue | — | Redis Streams (replaces need for RabbitMQ / BullMQ) |

### 2.2 High-Level System Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT (React)                          │
│  Feed │ Network │ Messages │ AI Chat │ NodeMap │ Notifications   │
└────────────┬────────────────────────────────────────────────────┘
             │ HTTP / SSE / WebSocket
             ▼
┌─────────────────────────────────────────────────────────────────┐
│                     EXPRESS API SERVER                           │
│  Auth │ Social │ DM │ AI Planning │ Navigation │ Match API       │
│                                                                 │
│  Emits events ──► Redis Streams                                 │
│  Reads cache  ◄── Redis (hot cache, sessions, locks)            │
│  Reads/writes ◄─► PostgreSQL (source of truth)                  │
└────────────┬───────────────────┬────────────────────────────────┘
             │                   │
             ▼                   ▼
┌────────────────────┐  ┌────────────────────────────────────────┐
│   Socket.io Layer  │  │         OPENCLAW WORKERS               │
│  (DM + Notif push) │  │                                        │
│  backed by Redis   │  │  worker-plan-profiler                  │
│  Pub/Sub adapter   │  │  worker-plan-embedder (optional)       │
│                    │  │  worker-match-ranker                   │
│                    │  │  worker-feed-ranker        [FUTURE]    │
│                    │  │  worker-notification-digest [FUTURE]   │
│                    │  │                                        │
│                    │  │  All consume from Redis Streams        │
│                    │  │  All write to Postgres + Redis cache   │
└────────────────────┘  └────────────────────────────────────────┘
```

### 2.3 Postgres vs Redis Responsibility Split

Postgres is always the source of truth. Redis is ephemeral and rebuildable.

| Concern | Postgres | Redis |
|---|---|---|
| User accounts, sessions (refresh tokens) | ✓ | Session cache for fast auth lookups |
| Posts, comments, likes | ✓ | Feed ranking cache, hot post cache |
| Connections | ✓ | Connection graph cache for discovery |
| Messages | ✓ | Unread counts, typing indicators |
| AI thread state, context maps, plans | ✓ | SSE deduplication, rate limiting |
| PlanProfile, PlanMatchCandidate | ✓ | Match card cache, dedupe keys, locks |
| Notification records | ✓ | Unread badge count, digest queue |
| Event streams and job queues | — | ✓ (ephemeral, replayable) |
| Distributed locks | — | ✓ |

---

## 3. Current System [LIVE]

### 3.1 Auth

Endpoints:
- `POST /auth/register` — email/password registration
- `POST /auth/login` — returns access + refresh tokens
- `POST /auth/refresh` — rotate refresh token
- `POST /auth/logout` — invalidate session
- `GET /auth/me` — current user from token
- `GET /auth/google/start` — OAuth redirect
- `GET /auth/google/callback` — OAuth completion

**[NEXT] Redis Enhancement: Session Cache**

Current flow hits Postgres on every authenticated request to validate the session. Add a Redis session cache:

```
Key:    session:{accessTokenHash}
Value:  { userId, role, expiresAt }
TTL:    matches access token lifetime (e.g., 15 min)
```

On `POST /auth/logout`, delete the Redis key immediately (instant invalidation). On `POST /auth/refresh`, rotate the key. This eliminates a Postgres query per request for active users.

**[NEXT] Redis Enhancement: Rate Limiting**

```
Key:    ratelimit:auth:{ip}
Type:   String (counter)
TTL:    60s (sliding window via INCR + EXPIRE)
Limit:  10 attempts per minute for login/register
```

### 3.2 Social Feed

Endpoints:
- `GET /feed` — personalized feed
- `GET /posts` / `POST /posts` — CRUD
- `GET /posts/:id` / `PATCH /posts/:id` / `DELETE /posts/:id`
- `POST /posts/:id/like`
- `POST /posts/:id/comments` / `GET /posts/:id/comments`

**[NEXT] Redis Enhancement: Feed Cache + Hot Posts**

```
Key:    cache:feed:{userId}:{page}
Value:  JSON array of post summaries
TTL:    5 min (invalidated on new post, like, or connection change)

Key:    cache:post:{postId}
Value:  { content, authorId, likeCount, commentCount, updatedAt }
TTL:    10 min

Key:    hot:posts (Sorted Set)
Score:  engagement score (likes + comments weighted by recency)
TTL:    Refresh every 5 min via background job
```

On write (new post, like, comment): invalidate relevant feed cache keys via pattern `cache:feed:*` for the author's connected users. Use Redis Pub/Sub to fan out invalidation to multiple API instances if horizontally scaled.

**[FUTURE] OpenClaw Enhancement: Feed Ranking Worker**

Replace basic chronological feed with an OpenClaw `worker-feed-ranker`:
- Consumes `stream:feed_events` (post.created, post.liked, connection.created)
- Computes personalized feed scores using connection strength + engagement signals
- Writes ranked feed to `cache:feed:{userId}:{page}`
- This is non-blocking — feed still works from Postgres if cache is cold

### 3.3 Network / Discovery

Endpoints:
- `GET /network/discover` — user discovery
- `GET /users/:userId/connections`
- `POST /connections/:userId/request`
- `POST /connections/:requestId/accept`
- `POST /connections/:requestId/reject`

**[NEXT] Redis Enhancement: Connection Graph Cache**

```
Key:    graph:connections:{userId}
Type:   Set (member = connected userId)
TTL:    1 hour (invalidated on accept/reject)
```

This powers fast "mutual connection" checks and 2nd-degree discovery without joins.

```
Key:    cache:discover:{userId}:{page}
Value:  JSON array of suggested users
TTL:    15 min
```

### 3.4 Messaging (DMs)

Endpoints:
- `GET /messages/conversations` / `POST /messages/conversations`
- `GET /messages/:conversationId` / `POST /messages/:conversationId`
- `POST /messages/:conversationId/read`

Realtime: Socket.io for message push and read receipts.

**[NEXT] Redis Enhancement: Socket.io Adapter + Presence**

Replace the default in-memory Socket.io adapter with `@socket.io/redis-adapter`:

```
Pub/Sub channels:  socket.io#/{namespace}#
```

This enables horizontal scaling of the API server — Socket.io events are broadcast across all instances via Redis Pub/Sub.

Add presence tracking:

```
Key:    presence:{userId}
Value:  { status: "online", lastSeen, socketId }
TTL:    90s (refreshed by heartbeat every 30s)

Key:    typing:{conversationId}:{userId}
Value:  1
TTL:    5s (auto-expires, no explicit cleanup needed)

Key:    unread:{userId}:{conversationId}
Type:   String (counter)
TTL:    none (cleared on read receipt)
```

### 3.5 Notifications

Endpoints:
- `GET /notifications`
- `PATCH /notifications/read`

**[NEXT] Redis Enhancement: Badge Count + Digest Queue**

```
Key:    notif:unread:{userId}
Type:   String (counter, INCR on new notif, DECRBY on read)
TTL:    none

Stream: stream:notification_events
Events: notif.created, notif.read, notif.batch_read
```

**[FUTURE] OpenClaw Enhancement: Notification Digest Worker**

`worker-notification-digest` consumes `stream:notification_events` and:
- Batches rapid-fire notifications (e.g., 10 likes on a post → "10 people liked your post")
- Computes daily/weekly digest summaries
- Writes digested notifications back to Postgres

### 3.6 AI Planning (Dual-Agent System)

This is the core product flow and remains unchanged. OpenClaw does not replace the dual-agent planner.

#### Agent Roles
- `context_analyzer` — gathers missing details, updates context map
- `planner` — generates or revises the phased plan

#### Thread State Machine
```
INIT → CONTEXT_GATHERING → CONTEXT_COMPLETE → PLANNING → PLAN_DELIVERED
                                                              ↓
                                                        PLAN_REVISION
```

#### Context Map Fields
`goal`, `timeline`, `current_role`, `years_of_experience`, `education`, `relevant_skills`, `skill_gaps`, `location_preference`, `constraints`, `motivation`, `context_complete`, `missing_dimensions`

#### Completion Rule
Context is complete when: `goal` present + `timeline` present + ≥4 additional dimensions filled. Safety fallback: force completion after 8 analyzer turns.

#### Goal Reset
If user has a delivered/revised plan and sends a message indicating a new goal, state resets to `INIT`.

#### SSE Contract
Event order: `user_message` → `agent.state_change` → `context.update` | `plan.phase` → `token` → `message_complete` → `done`. Error: `ai_error`.

**[NEXT] Redis Enhancement: SSE Stability + AI Rate Control**

```
Key:    ai:stream:active:{threadId}
Value:  { startedAt, serverId }
TTL:    5 min (safety net for orphaned streams)
Purpose: Prevent duplicate SSE streams for the same thread

Key:    ai:ratelimit:{userId}
Type:   String (counter)
TTL:    60s
Limit:  5 AI messages per minute per user (prevents abuse)

Key:    ai:context:hot:{threadId}
Value:  serialized contextMap
TTL:    30 min
Purpose: Avoid Postgres read on every SSE reconnect during active planning
```

### 3.7 Node Map

Endpoints:
- `GET /navigation/map`
- `PUT /navigation/map/layout`
- `GET /navigation/map/node/:nodeId`

Nodes: self, connections, DM conversations, AI conversations, posts, plan outputs, custom nodes. Plan nodes connect to AI thread nodes via `plan_output` edge.

**[NEXT] Redis Enhancement: Map Data Cache**

```
Key:    cache:navmap:{userId}
Value:  Full node graph JSON
TTL:    10 min (invalidated on any entity change)
```

The node map aggregates data from many tables (users, connections, conversations, threads, plans). Caching the computed graph avoids expensive multi-join queries on every load.

---

## 4. Plan Matching Pipeline [NEXT / FUTURE]

This is the primary new feature. It runs entirely in the background after plan delivery.

### 4.1 Trigger

When `ThreadAgentState.state` transitions to `PLAN_DELIVERED` or `PLAN_REVISION`, the API server emits:

```typescript
await redisClient.xAdd('stream:plan_events', '*', {
  type: 'plan.delivered',
  threadId,
  userId,
  planHash: computeCanonicalHash(contextMap, planJson),
  timestamp: Date.now().toString()
});
```

This does not block the SSE stream. The user sees their plan immediately.

### 4.2 Pipeline Stages (OpenClaw Workers)

Each stage is an independent OpenClaw worker consuming from Redis Streams.

#### Stage 1: Plan Profiler (`worker-plan-profiler`)

**Consumes:** `stream:plan_events` (consumer group: `cg:plan_profiler`)

**Produces:** A `PlanProfile` record with normalized features:

| Feature | Derivation |
|---|---|
| `intentCategory` | Classify from goal: `role_transition`, `promotion`, `skill_upgrade`, `career_pivot`, `entrepreneurship` |
| `timelineBucket` | Normalize timeline to: `1_month`, `3_months`, `6_months`, `1_year`, `2_plus_years` |
| `skillGapSet` | Extract from `skill_gaps` field, normalize names |
| `commitmentBucket` | Derive from plan phase density: `light`, `moderate`, `intensive` |
| `phaseOverlapVector` | Binary vector of which plan phases are active |
| `locationWeight` | Optional, from `location_preference` |
| `planSummary` | Redacted safe-to-share summary of the plan |

**Writes to:** Postgres `PlanProfile` table + `cache:plan_profile:{userId}` in Redis

**Guards:**
- Dedupe key: `dedupe:plan:{threadId}:{planHash}` (TTL 15 min) — skip if present
- Lock: `lock:plan_profile:{threadId}` (TTL 60s) — prevent double processing

#### Stage 2: Plan Embedder (`worker-plan-embedder`, optional)

**Consumes:** `stream:match_jobs` (consumer group: `cg:plan_embedder`)

Only runs if `allow_plan_matching = true` for the thread.

**Produces:** Embedding vectors from:
- Goal summary embedding
- Phase objective embeddings

Embeddings are generated only from the `matchablePlanView` (post-redaction). Raw constraints flagged as sensitive are never embedded.

**Writes to:** Postgres `PlanProfile.embeddingRef` + vector store (if using pgvector or external)

#### Stage 3: Match Ranker (`worker-match-ranker`)

**Consumes:** `stream:match_jobs` (consumer group: `cg:match_ranker`)

**Computes:**
- Structured similarity: weighted Jaccard on intent, timeline, skill gaps, commitment
- Embedding similarity (optional): cosine distance on goal embeddings
- Combined score with configurable weights

**Filters:**
- Exclude users where `allow_plan_matching = false`
- Exclude blocked users
- Respect `plan_visibility` settings
- Apply field-level redaction rules

**Produces:** `PlanMatchCandidate` records with:
- `sourceUserId`, `targetUserId`, `threadId`
- `score` (0–1)
- `reasonsJson` — structured explanation of why matched
- `status`: `suggested`

**Writes to:** Postgres `PlanMatchCandidate` + `cache:matches:{threadId}` in Redis (TTL 30 min)

#### Stage 4: Match Explainer (`worker-match-explainer`, optional)

Generates user-friendly "why we matched you" strings from `reasonsJson` with appropriate redactions. Useful for the UI match cards.

### 4.3 Data Transformation Pipeline

Every plan goes through this strict pipeline before matching:

```
Raw contextMap + planJson
        │
        ▼
┌──────────────────┐
│  1. Canonicalize  │  Stable key ordering, normalized units/names,
│                   │  strip ephemeral planner tokens
└───────┬──────────┘
        ▼
┌──────────────────┐
│  2. Redact        │  Apply plan_visibility, allow_plan_matching,
│                   │  field-level redaction rules
└───────┬──────────┘
        ▼
┌──────────────────┐
│  3. Extract       │  Deterministic feature extraction:
│     Features      │  intent, timeline, skill gaps, commitment,
│                   │  phase overlap
└───────┬──────────┘
        ▼
  matchablePlanView
        │
        ├──► Embeddings (optional, from summary fields only)
        └──► Structured matching
```

`planHash` is computed from the canonical JSON (sorted keys) of the redacted view. This hash is the idempotency key.

### 4.4 Redis Usage Summary for Matching

| Pattern | Key | Purpose |
|---|---|---|
| Event Stream | `stream:plan_events` | Trigger pipeline on plan delivery |
| Job Stream | `stream:match_jobs` | Route jobs to embedder/ranker workers |
| Dead Letter | `stream:match_jobs:dlq` | Failed jobs for inspection |
| Dedupe | `dedupe:plan:{threadId}:{planHash}` | Skip reprocessing on rapid revisions |
| Lock | `lock:plan_profile:{threadId}` | Prevent double profiling |
| Lock | `lock:match_rank:{userId}` | Prevent double ranking |
| Cache | `cache:matches:{threadId}` | Hot match cards for API reads (TTL 30 min) |
| Cache | `cache:plan_profile:{userId}` | Derived features (TTL 1–24 hr) |

### 4.5 Privacy Model

| Setting | Type | Effect |
|---|---|---|
| `plan_visibility` | `private` / `matches_only` / `public_preview` | Controls who can see plan details in match cards |
| `allow_plan_matching` | boolean | Master switch — if false, plan never enters matching pipeline |
| Field-level redaction | per-field flags on `constraints`, `location`, etc. | Sensitive fields stripped before canonicalization |

No user appears in matching results without explicit opt-in.

---

## 5. New and Updated API Surface

### 5.1 Existing Endpoints (unchanged)

All endpoints from Sections 3.1–3.7 remain at their current paths, mounted at `/api` and `/api/v1`.

### 5.2 New Matching Endpoints [NEXT]

| Method | Path | Description |
|---|---|---|
| `GET` | `/ai/threads/:threadId/matches` | Get match cards (Redis cache → Postgres fallback) |
| `POST` | `/ai/threads/:threadId/matches/:targetUserId/dismiss` | Dismiss a match suggestion |
| `POST` | `/ai/threads/:threadId/matches/:targetUserId/connect` | Send connection request from match |
| `PATCH` | `/ai/threads/:threadId/match-visibility` | Update plan visibility / matching preferences |

#### `GET /ai/threads/:threadId/matches` Behavior

```
1. Check Redis: cache:matches:{threadId}
2. If HIT → return cached match cards
3. If MISS:
   a. Query Postgres: PlanMatchCandidate WHERE threadId AND status = 'suggested'
   b. Hydrate into match card objects (score, reasons, user preview)
   c. SET cache:matches:{threadId} with TTL 30 min
   d. Return match cards
```

#### `POST /ai/threads/:threadId/matches/:targetUserId/connect` Behavior

```
1. Create connection request: POST /connections/:targetUserId/request
   with metadata: { source: "plan_match", threadId }
2. Update PlanMatchCandidate.status → "connected"
3. DEL cache:matches:{threadId} (invalidate)
```

#### `PATCH /ai/threads/:threadId/match-visibility` Behavior

```
1. Update thread visibility settings in Postgres
2. Emit plan.visibility_changed to stream:plan_events
3. Pipeline re-derives profile and re-ranks if necessary
```

---

## 6. Data Models

### 6.1 Existing Models [LIVE]

- `User` — account, profile fields
- `Session` — refresh token sessions
- `Post`, `Comment`, `Like` — social feed
- `Connection` — bidirectional user connections
- `Conversation`, `ConversationParticipant`, `Message` — DMs
- `Notification` — in-app notifications
- `UserNavLayout` — node map custom layout
- `ThreadAgentState` — AI thread state machine (`threadId`, `state`, `contextMap`, `planJson`, `contextTurns`)

Message AI fields: `Message.type` (user/ai), `Message.agentRole` (context_analyzer/planner/null), `Message.metadataJson`

### 6.2 New Models [NEXT]

```prisma
model PlanProfile {
  id                String   @id @default(uuid())
  userId            String
  threadId          String   @unique
  intentCategory    String   // role_transition, promotion, skill_upgrade, etc.
  timelineBucket    String   // 1_month, 3_months, 6_months, 1_year, 2_plus_years
  skillGapSet       Json     // string[]
  commitmentBucket  String   // light, moderate, intensive
  phaseOverlap      Json     // boolean[] or int[]
  locationWeight    Float?
  planSummary       String   // redacted safe-to-share summary
  embeddingRef      String?  // reference to vector store entry
  planHash          String   // canonical hash for idempotency
  processedAt       DateTime @default(now())

  user              User     @relation(fields: [userId], references: [id])
  thread            ThreadAgentState @relation(fields: [threadId], references: [threadId])

  @@index([userId])
  @@index([intentCategory, timelineBucket])
}

model PlanMatchCandidate {
  id              String   @id @default(uuid())
  sourceUserId    String
  targetUserId    String
  threadId        String
  score           Float
  reasonsJson     Json     // { sharedGoal: true, timelineOverlap: 0.8, ... }
  status          String   @default("suggested") // suggested | dismissed | connected
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  sourceUser      User     @relation("matchSource", fields: [sourceUserId], references: [id])
  targetUser      User     @relation("matchTarget", fields: [targetUserId], references: [id])

  @@unique([sourceUserId, targetUserId, threadId])
  @@index([threadId, status])
  @@index([targetUserId, status])
}

model PlanMatchFeedback {
  id              String   @id @default(uuid())
  candidateId     String
  userId          String
  action          String   // accepted | dismissed | rated
  rating          Int?     // 1-5 relevance rating
  comment         String?
  createdAt       DateTime @default(now())

  candidate       PlanMatchCandidate @relation(fields: [candidateId], references: [id])
  user            User     @relation(fields: [userId], references: [id])
}
```

### 6.3 New Thread Settings [NEXT]

Extend `ThreadAgentState` or create a separate `ThreadMatchSettings` model:

```prisma
model ThreadMatchSettings {
  threadId            String  @id
  planVisibility      String  @default("private") // private | matches_only | public_preview
  allowPlanMatching   Boolean @default(false)
  redactConstraints   Boolean @default(true)
  redactLocation      Boolean @default(false)
  updatedAt           DateTime @updatedAt

  thread              ThreadAgentState @relation(fields: [threadId], references: [threadId])
}
```

---

## 7. Redis Key Reference (Complete)

All Redis keys used across the application, organized by domain.

### 7.1 Auth & Sessions

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `session:{accessTokenHash}` | String (JSON) | 15 min | Fast session validation |
| `ratelimit:auth:{ip}` | String (counter) | 60s | Login/register rate limit |

### 7.2 Social Feed

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `cache:feed:{userId}:{page}` | String (JSON) | 5 min | Cached feed page |
| `cache:post:{postId}` | String (JSON) | 10 min | Single post cache |
| `hot:posts` | Sorted Set | Refresh 5 min | Trending posts by engagement |

### 7.3 Network

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `graph:connections:{userId}` | Set | 1 hr | Connection IDs for fast lookup |
| `cache:discover:{userId}:{page}` | String (JSON) | 15 min | Discovery suggestions |

### 7.4 Messaging

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `presence:{userId}` | String (JSON) | 90s | Online status + heartbeat |
| `typing:{conversationId}:{userId}` | String | 5s | Typing indicator |
| `unread:{userId}:{conversationId}` | String (counter) | none | Unread message count |

### 7.5 Notifications

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `notif:unread:{userId}` | String (counter) | none | Badge count |

### 7.6 AI Planning

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `ai:stream:active:{threadId}` | String (JSON) | 5 min | Prevent duplicate SSE streams |
| `ai:ratelimit:{userId}` | String (counter) | 60s | AI message rate limit |
| `ai:context:hot:{threadId}` | String (JSON) | 30 min | Hot context map for reconnects |

### 7.7 Plan Matching

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `stream:plan_events` | Stream | — | Plan delivery events |
| `stream:match_jobs` | Stream | — | Profiler/embedder/ranker jobs |
| `stream:match_jobs:dlq` | Stream | — | Dead letter queue |
| `dedupe:plan:{threadId}:{planHash}` | String | 15 min | Skip duplicate processing |
| `lock:plan_profile:{threadId}` | String | 60s | Concurrency lock |
| `lock:match_rank:{userId}` | String | 60s | Concurrency lock |
| `cache:matches:{threadId}` | String (JSON) | 30 min | Match cards for API |
| `cache:plan_profile:{userId}` | String (JSON) | 1–24 hr | Derived features |

### 7.8 Node Map

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `cache:navmap:{userId}` | String (JSON) | 10 min | Computed node graph |

### 7.9 Streams & Consumer Groups

| Stream | Consumer Groups | Events |
|---|---|---|
| `stream:plan_events` | `cg:plan_profiler`, `cg:plan_embedder` | `plan.delivered`, `plan.revised`, `plan.visibility_changed` |
| `stream:match_jobs` | `cg:match_ranker` | profiler/embedder output triggers |
| `stream:notification_events` | `cg:notif_digest` | `notif.created`, `notif.read` |
| `stream:feed_events` | `cg:feed_ranker` | `post.created`, `post.liked`, `connection.created` |

---

## 8. OpenClaw Worker Topology

All OpenClaw workers run as separate processes from the API server. They share the Redis and Postgres connections.

| Worker | Stream | Consumer Group | Input | Output | Phase |
|---|---|---|---|---|---|
| `worker-plan-profiler` | `stream:plan_events` | `cg:plan_profiler` | plan.delivered event | PlanProfile to Postgres + Redis | [NEXT] |
| `worker-plan-embedder` | `stream:match_jobs` | `cg:plan_embedder` | PlanProfile | Embedding vectors | [NEXT] |
| `worker-match-ranker` | `stream:match_jobs` | `cg:match_ranker` | PlanProfile + embeddings | PlanMatchCandidate | [NEXT] |
| `worker-match-explainer` | `stream:match_jobs` | — | reasonsJson | User-friendly strings | [FUTURE] |
| `worker-feed-ranker` | `stream:feed_events` | `cg:feed_ranker` | Social events | Ranked feed cache | [FUTURE] |
| `worker-notification-digest` | `stream:notification_events` | `cg:notif_digest` | Notification events | Batched/digested notifs | [FUTURE] |

Benefits of this topology:
- Isolates latency spikes from the API server
- Workers scale independently (add more ranker instances if matching is the bottleneck)
- User-facing SSE stream is never blocked by background compute
- Failure in one worker doesn't affect others

---

## 9. Failure Handling

### 9.1 Stream Processing Retries

All workers use Redis Streams with consumer groups, which provide built-in retry semantics:

- Failed messages remain in the pending entries list (PEL)
- Workers XACK only after successful processing
- On crash recovery, workers XCLAIM pending entries
- Retry policy: exponential backoff (1s, 2s, 4s, 8s, max 60s), max 5 retries
- After max retries: move to `stream:match_jobs:dlq` for manual inspection

### 9.2 Idempotency

Every pipeline stage is idempotent:
- `planHash` computed from canonical JSON ensures same input → same output
- Dedupe keys prevent reprocessing within the TTL window
- Distributed locks prevent concurrent processing of the same entity
- Upsert semantics on Postgres writes (ON CONFLICT DO UPDATE)

### 9.3 Cache Failure

If Redis is temporarily unavailable:
- API falls through to Postgres for all reads
- Event emission fails gracefully (logged, not thrown)
- Background job: periodic reconciliation scans Postgres for unprocessed plans

### 9.4 Lock Expiration Safety

All distributed locks have short TTLs (30–60s). If a worker crashes holding a lock:
- Lock auto-expires
- Next worker picks up the job from the stream PEL
- Idempotency ensures no data corruption from double processing

---

## 10. Observability

### 10.1 Metrics

| Metric | Source | Alert Threshold |
|---|---|---|
| `plan_profile_latency_ms` | worker-plan-profiler | p99 > 5s |
| `match_rank_latency_ms` | worker-match-ranker | p99 > 10s |
| `match_cache_hit_rate` | API match endpoint | < 70% |
| `dedupe_skip_rate` | profiler | — (informational) |
| `stream_lag` | Redis XPENDING | > 100 pending entries |
| `dlq_depth` | DLQ stream length | > 0 |
| `sse_active_streams` | API server | > 1 per thread |
| `redis_memory_usage` | Redis INFO | > 80% max memory |
| `session_cache_hit_rate` | Auth middleware | < 80% |

### 10.2 Tracing

Add distributed trace IDs to:
- SSE stream events (correlate user message → plan delivery → match generation)
- Redis Stream messages (trace a plan through all pipeline stages)
- Worker logs (job ID, thread ID, user ID, stage, duration, outcome)

---

## 11. UI Additions [NEXT / FUTURE]

### 11.1 AI Chat Side Panel: "People with Similar Plans" [NEXT]

After `PLAN_DELIVERED`, show a collapsible side panel with match cards:
- Match score (percentage or qualitative: "Strong Match")
- Shared signals ("Both targeting product management in 6 months")
- Connect button → `POST /ai/threads/:threadId/matches/:targetUserId/connect`
- Dismiss button → `POST /ai/threads/:threadId/matches/:targetUserId/dismiss`

Data source: `GET /ai/threads/:threadId/matches`

### 11.2 Plan Visibility Controls [NEXT]

In AI thread settings, add toggles:
- "Make my plan discoverable" → `allow_plan_matching`
- Visibility dropdown → `plan_visibility` (private / matches only / public preview)
- Field redaction checkboxes → constraints, location

### 11.3 Node Map Match Nodes [FUTURE]

- Add match suggestion nodes connected to plan output nodes via `plan_match` edge
- Dismissing a match removes the node
- Connecting transitions the edge to a `connection` edge

---

## 12. Delivery Roadmap

### Phase A: Foundation [NOW]

- Keep dual-agent planning stable
- Improve plan quality and context collection reliability
- Add Redis session cache, rate limiting, and Socket.io Redis adapter
- Add Redis caching layer for feed, posts, connections, node map

### Phase B: Match Infrastructure [NEXT]

- Deploy Redis Streams infrastructure
- Build `worker-plan-profiler` and data transformation pipeline
- Add `PlanProfile`, `PlanMatchCandidate`, `ThreadMatchSettings` models
- Add plan visibility controls and opt-in UI
- Ship `GET /ai/threads/:threadId/matches` endpoint with Redis cache

### Phase C: Match Product [NEXT+1]

- Launch `worker-match-ranker` with structured similarity
- Release "Similar Plans" side panel in AI Chat
- Ship connect/dismiss/visibility endpoints
- Optional: `worker-plan-embedder` for semantic similarity

### Phase D: Optimization + Expansion [FUTURE]

- Add `worker-match-explainer` for better match card copy
- Build feedback loop: `PlanMatchFeedback` → improved ranking weights
- Deploy `worker-feed-ranker` for personalized feed
- Deploy `worker-notification-digest` for batched notifications
- Expand to group/accountability circle formation from plan clusters
- Node map match nodes

---

## 13. Success Metrics

### Current [LIVE]

- Plan delivery rate
- Revision rate
- Context completion turns (target: < 6)

### Matching [NEXT]

- Match results appear within 5 seconds of plan delivery
- Match cache hit rate > 80%
- Plan match click-through rate
- Match-to-connection conversion rate
- 30-day retention after first plan delivery (target: +15% vs non-matched users)
- User-rated match relevance (target: > 3.5 / 5)

### Infrastructure [NEXT]

- Redis session cache hit rate > 90%
- SSE stream stability (zero duplicate streams)
- Worker processing latency p99 < 10s
- Zero sensitive field leaks in matching signals (verified by redaction tests)
- Compute cost scales linearly with delivered plans, not page refreshes

---

## 14. Out of Scope

- Replacing existing social feed and DM systems (enhanced, not replaced)
- Full group/community product redesign
- Enterprise multi-tenant matching controls
- Replacing the dual-agent planner with OpenClaw (OpenClaw is post-plan only)
- Real-time collaborative plan editing between matched users