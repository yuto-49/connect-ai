# ConnectAI (my-era) Product Specification

## 1. Scope of This Spec
This document is updated to reflect:
- What is implemented now in the codebase.
- The next product direction: connecting people who have similar AI-generated plans.

## 2. Product Summary

### Product Name
ConnectAI (repository: `my-era`)

### Core Thesis
ConnectAI is a social + AI planning platform where users describe what they want to achieve, then a dual-agent AI system turns that into a structured action plan.

### Current Product Shape
The app currently includes:
- User auth (email/password, refresh token sessions, optional Google OAuth).
- Social foundation (feed, profiles, network connections).
- Real-time DMs and notifications.
- AI chat with persistent threads.
- Dual-agent planning workflow (Context Analyzer -> Planner).
- Node Map navigation, including AI threads and delivered plan nodes.

### Future Product Shape (Next Major Direction)
After plan creation, users should be connected to other people with similar plans so they can collaborate, share progress, and support each other.

## 3. Current System (Implemented)

### 3.1 Tech Stack
- Frontend: React 18, TypeScript, Vite, TailwindCSS, Zustand.
- Backend: Node.js, Express, TypeScript.
- Database: PostgreSQL with Prisma.
- Realtime: Socket.io (DM + notifications).
- Cache/session: Redis.
- AI: Anthropic SDK with model fallback.

### 3.2 Main App Areas
1. Feed (`/`) for posts, likes, comments.
2. Network (`/network`) for user discovery and connection requests.
3. Messages (`/messages`) for DMs.
4. AI Chat (`/ai-chat`) for planning and revisions.
5. Notifications (`/notifications`).
6. Profile (`/profile`, `/profile/:userId`).
7. Node Map overlay for graph navigation.

### 3.3 Dual-Agent Planning Architecture
The AI planning flow is stateful per AI thread.

#### Agent roles
- `context_analyzer`: gathers missing details and updates context map.
- `planner`: generates or revises the phased plan.

#### Thread state machine
- `INIT`
- `CONTEXT_GATHERING`
- `CONTEXT_COMPLETE`
- `PLANNING`
- `PLAN_DELIVERED`
- `PLAN_REVISION`

#### Context map fields
- `goal`
- `timeline`
- `current_role`
- `years_of_experience`
- `education`
- `relevant_skills`
- `skill_gaps`
- `location_preference`
- `constraints`
- `motivation`
- `context_complete`
- `missing_dimensions`

#### Completion rule
Context is considered complete when:
- `goal` is present
- `timeline` is present
- At least 4 additional dimensions are filled

Safety fallback:
- If context is still incomplete after 8 analyzer turns, the system forces completion and proceeds to planning.

#### Goal reset behavior
If user already has a delivered/revised plan and sends a message indicating a new goal, state resets to `INIT` and planning starts over from fresh context gathering.

### 3.4 Streaming Contract (SSE)
AI chat streams events in this order pattern:
- `user_message`
- `agent.state_change`
- `context.update` (when in analyzer mode)
- `plan.phase` (when planning/revising)
- `token` (incremental text chunks)
- `message_complete`
- `done`

Error event:
- `ai_error`

### 3.5 Node Map Behavior
Current map includes nodes for:
- self
- connections
- DM conversations
- AI conversations
- posts
- plan outputs (for AI threads with delivered/revised plans)
- custom user-created nodes (saved in layout)

Plan node relation:
- AI thread node -> plan node via `plan_output` edge.

## 4. Current API Surface
Notes:
- API router is mounted at both `/api` and `/api/v1`.
- Paths below are shown without prefix for readability.

### 4.1 Auth
- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `GET /auth/me`
- `GET /auth/google/start`
- `GET /auth/google/callback`

### 4.2 Social + Profile
- `GET /feed`
- `GET /posts`
- `POST /posts`
- `GET /posts/:id`
- `PATCH /posts/:id`
- `DELETE /posts/:id`
- `POST /posts/:id/like`
- `POST /posts/:id/comments`
- `GET /posts/:id/comments`
- `GET /network/discover`
- `GET /users/me`
- `PATCH /users/me`
- `POST /users/me/avatar/presign`
- `POST /users/me/avatar`
- `GET /users/:userId`
- `GET /users/:userId/connections`
- `POST /connections/:userId/request`
- `POST /connections/:requestId/accept`
- `POST /connections/:requestId/reject`

### 4.3 Messaging + Notifications
- `GET /messages/conversations`
- `POST /messages/conversations`
- `GET /messages/:conversationId`
- `POST /messages/:conversationId`
- `POST /messages/:conversationId/read`

Alias endpoints also available:
- `GET /conversations`
- `POST /conversations/dm`
- `GET /conversations/:conversationId/messages`
- `POST /conversations/:conversationId/messages`
- `POST /conversations/:conversationId/read`

Notifications:
- `GET /notifications`
- `PATCH /notifications/read`

### 4.4 AI Planning
- `GET /ai/threads`
- `POST /ai/threads`
- `GET /ai/threads/:threadId/messages`
- `POST /ai/threads/:threadId/messages`
- `GET /ai/threads/:threadId/state`
- `POST /ai/threads/:threadId/plan/revise`
- `POST /ai/threads/:threadId/stream` (SSE)
- `GET /ai/threads/:threadId/stream` (SSE with query token)
- `POST /ai/chat` (SSE)
- `GET /ai/chat` (SSE)
- `GET /ai/chat/stream` (SSE)

### 4.5 Navigation Map
- `GET /navigation/map`
- `PUT /navigation/map/layout`
- `GET /navigation/map/node/:nodeId`

## 5. Current Data Model Snapshot

### Core entities
- `User`
- `Session`
- `Post`
- `Comment`
- `Like`
- `Connection`
- `Conversation`
- `ConversationParticipant`
- `Message`
- `Notification`
- `UserNavLayout`

### AI-planning-specific entities
- `ThreadAgentState`
  - `threadId`
  - `state`
  - `contextMap` (JSON)
  - `planJson` (JSON)
  - `contextTurns`

### AI-planning-specific message fields
- `Message.type` = `user | ai`
- `Message.agentRole` = `context_analyzer | planner | null`
- `Message.metadataJson` can include:
  - `plan`
  - `planner_intro`
  - context completeness metadata

## 6. Future Direction: Connect Users With Similar Plans

### 6.1 Product Goal
When the planner creates a plan, ConnectAI should help users discover and connect with other users whose plans are similar in goal and trajectory.

This is the next evolution from:
- "AI helps me plan"
to
- "AI helps me plan and introduces me to people on a similar path"

### 6.2 User Value
- Faster accountability loops.
- Better peer learning from people solving similar gaps.
- More relevant networking than generic discovery.
- Higher retention after plan generation.

### 6.3 Matching Principles
- Match based on plan similarity, not only profile similarity.
- Respect privacy and consent.
- Show transparent reasons for each match.
- Let users control whether their plan is discoverable.

### 6.4 Proposed Matching Signals
From `contextMap` + `planJson`, derive structured features:
- goal intent category (for example: role transition, promotion, skill upgrade)
- timeline bucket
- shared skill gaps
- weekly commitment level
- location preference (optional weight)
- phase overlap (users currently in similar phase)

Optionally add embeddings for semantic similarity:
- goal summary embedding
- phase objective embeddings

### 6.5 Proposed Privacy Model
Add per-thread or per-user controls:
- `plan_visibility`: `private | matches_only | public_preview`
- `allow_plan_matching`: boolean
- optional field-level redaction for sensitive constraints

No user should appear in plan-matching results unless explicitly opted in.

### 6.6 Proposed New Data Models (Future)
- `PlanProfile`
  - normalized/derived features from latest plan
  - optional embeddings
  - last processed timestamp

- `PlanMatchCandidate`
  - `sourceUserId`
  - `targetUserId`
  - `threadId`
  - `score`
  - `reasonsJson`
  - `status` (`suggested | dismissed | connected`)

- `PlanMatchFeedback`
  - captures accepts, dismissals, and usefulness feedback

### 6.7 Proposed API Additions (Future)
- `GET /ai/threads/:threadId/matches`
- `POST /ai/threads/:threadId/matches/:targetUserId/dismiss`
- `POST /ai/threads/:threadId/matches/:targetUserId/connect`
- `PATCH /ai/threads/:threadId/match-visibility`

Connection request endpoint can remain:
- `POST /connections/:userId/request`
with metadata indicating it came from plan matching.

### 6.8 Proposed UI Additions (Future)
- AI Chat side panel: "People with Similar Plans".
- Match cards showing:
  - match score
  - why matched (shared goal/timeline/skill gaps)
  - connect button
- Node Map additions:
  - optional match suggestion nodes and edges from plan nodes.

## 7. Delivery Roadmap

### Phase A (Now)
- Keep current dual-agent planning stable.
- Improve plan quality and context collection reliability.

### Phase B (Next)
- Add plan visibility controls and opt-in.
- Build PlanProfile derivation job.

### Phase C
- Launch match candidate generation + match APIs.
- Release "similar plans" UI in AI Chat.

### Phase D
- Add feedback-driven ranking improvements.
- Expand to group/accountability circle formation from plan clusters.

## 8. Success Metrics
Current planning quality metrics:
- plan delivery rate
- revision rate
- context completion turns

Future matching metrics:
- plan match click-through rate
- match-to-connection conversion
- 30-day retention after first plan delivery
- user-rated match relevance

## 9. Out of Scope (For This Spec Revision)
- Replacing existing social feed and DM systems.
- Full group/community product redesign.
- Enterprise multi-tenant matching controls.

The priority is clear: preserve current planning flow, then connect users with similar AI-generated plans.
