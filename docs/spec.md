# ConnectAI v1 Specification

## 1. Project Overview

### App Name
**ConnectAI**

### Purpose
ConnectAI is a professional social platform similar to LinkedIn, designed for career-focused networking, content sharing, direct messaging, and AI-assisted professional guidance.

### Target Users
- Early-career professionals and students building networks.
- Mid-career professionals sharing domain knowledge.
- Recruiters and founders discovering talent.
- Professionals who want an AI copilot in the same workspace as their social graph.

### Core Product Thesis
A professional network is strongest when users can move fluidly between people, content, and conversations. ConnectAI preserves familiar top-tab navigation while introducing a **Node Map (graph) navigation layer** that gives users a structural view of their activity and relationships.

### Primary Navigation
Top navbar:
1. Home (Post Feed)
2. Network (User discovery)
3. Messages (User DM)
4. AI Chat (replaces Jobs)
5. Notifications
6. Profile/Avatar

### Node Map Navigation Structure (Required)
- Keep the top navbar as primary navigation.
- Add a persistent **"Map" toggle button** in AppShell (next to search/global actions).
- Clicking "Map" opens a graph panel/overlay (desktop) or full-screen route (mobile) that visualizes:
  - User node (self)
  - Connection clusters
  - DM conversation nodes
  - AI conversation/topic nodes
  - Content nodes (recent authored or saved posts)
- Clicking a node deep-links to the relevant tab and entity (`/feed?postId=...`, `/messages/:conversationId`, `/ai-chat/:threadId`, `/profile/:userId`).
- This is a **secondary navigation system**, not a replacement for the navbar.

---

## 2. Tech Stack

### Recommended Stack (Opinionated)

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite + TailwindCSS | Fast iteration, typed UI, strong ecosystem |
| State/Data | TanStack Query + Zustand | Query caching + lightweight client state |
| Backend | **FastAPI (Python 3.12)** | Excellent async support, SSE/WebSocket-friendly, fast API docs |
| Database | PostgreSQL 16 | Reliable relational model for social features |
| Cache/RT infra | Redis 7 | Pub/sub, ephemeral presence, session/revocation cache |
| Real-time | WebSockets (native FastAPI WS) | DM + presence + live notification fanout |
| AI Integration | Anthropic Claude (primary), OpenAI (fallback) | Provider flexibility and resiliency |
| Auth | JWT (access + refresh) + Google OAuth | Standard web auth + social sign-in |
| Object Storage | Cloudflare R2 (S3 API compatible) | Cost-effective image storage |
| Deployment | Docker, Vercel (frontend), Railway/Fly.io (backend), managed Postgres/Redis | Practical and scalable v1 deployment |
| Observability | OpenTelemetry + Sentry + structured logs | Debugging production issues quickly |

---

## 3. Feature Specifications

### a) Authentication (Register/Login/OAuth)

### User Story
As a professional user, I can securely create an account, log in, and optionally use Google OAuth.

### APIs
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/google/start`
- `GET /api/v1/auth/google/callback`
- `GET /api/v1/auth/me`

### Data Models
- `users`
- `sessions` (recommended supplemental table)

### UI Components
- `AuthPage`
- `LoginForm`
- `RegisterForm`
- `GoogleOAuthButton`

### Edge Cases
- Duplicate email during registration.
- Refresh token reuse/replay.
- OAuth account with existing email.
- Suspended/deactivated users.

### b) Post Feed (Text/Image, Like/Comment, Infinite Scroll)

### User Story
As a user, I can publish text/image posts, engage with likes/comments, and scroll continuously through the feed.

### APIs
- `GET /api/v1/feed`
- `POST /api/v1/posts`
- `GET /api/v1/posts/:postId`
- `PATCH /api/v1/posts/:postId`
- `DELETE /api/v1/posts/:postId`
- `POST /api/v1/posts/:postId/likes`
- `DELETE /api/v1/posts/:postId/likes`
- `GET /api/v1/posts/:postId/comments`
- `POST /api/v1/posts/:postId/comments`

### Data Models
- `posts`
- `likes`
- `comments`

### UI Components
- `FeedPage`
- `CreatePostComposer`
- `PostCard`
- `ImageUploader`
- `CommentDrawer`

### Edge Cases
- Empty/oversized post body.
- Unsupported image type/size.
- Like race conditions (double-click).
- Deleted post with stale feed cursor.

### c) User Profiles (Avatar/Bio/Connections)

### User Story
As a user, I can maintain a professional profile and manage my network connections.

### APIs
- `GET /api/v1/users/:userId`
- `PATCH /api/v1/users/me`
- `POST /api/v1/users/me/avatar` (presigned upload flow)
- `GET /api/v1/users/:userId/connections`
- `POST /api/v1/connections/:userId/request`
- `POST /api/v1/connections/:requestId/accept`
- `POST /api/v1/connections/:requestId/reject`

### Data Models
- `users`
- `connections` (recommended supplemental table)

### UI Components
- `ProfilePage`
- `ProfileHeader`
- `ConnectionList`
- `EditProfileModal`

### Edge Cases
- Private/deactivated account visibility.
- Duplicate connection requests.
- Avatar replacement and old object cleanup.

### d) User Messaging (DM, Real-time WebSocket)

### User Story
As a user, I can chat in direct messages with low-latency updates and read receipts.

### APIs
- `GET /api/v1/conversations?kind=dm`
- `POST /api/v1/conversations/dm`
- `GET /api/v1/conversations/:conversationId/messages`
- `POST /api/v1/conversations/:conversationId/messages`
- `POST /api/v1/conversations/:conversationId/read`
- `WS /ws` (events: `dm.message.new`, `dm.read`, `presence.update`)

### Data Models
- `conversations`
- `messages`

### UI Components
- `MessagesPage`
- `ConversationList`
- `MessageThread`
- `MessageInput`

### Edge Cases
- Offline recipient.
- Message delivery ack timeout.
- Unauthorized conversation access.
- Conversation soft-deleted by one participant.

### e) AI Chat Tab (Persistent Thread + Streaming)

### User Story
As a user, I can chat with an AI assistant in a dedicated tab and continue prior conversations over time.

### APIs
- `GET /api/v1/ai/threads`
- `POST /api/v1/ai/threads`
- `GET /api/v1/ai/threads/:threadId/messages`
- `POST /api/v1/ai/threads/:threadId/messages`
- `POST /api/v1/ai/threads/:threadId/stream` (SSE)

### Data Models
- `conversations` (`kind='ai'`)
- `messages` (`type='user'|'ai'`)

### UI Components
- `AIChatPage`
- `AIThreadList`
- `AIMessageBubble`
- `AIInput`
- `AIStreamingCursor`

### Edge Cases
- LLM timeout/provider outage.
- Token/context window overflow.
- Prompt injection attempts.
- Stream interruption and retry/idempotency.

### f) Notifications (Likes, Comments, New DM)

### User Story
As a user, I receive real-time and inbox notifications for meaningful events.

### APIs
- `GET /api/v1/notifications`
- `POST /api/v1/notifications/:id/read`
- `POST /api/v1/notifications/read-all`
- `WS /ws` (event: `notification.new`)

### Data Models
- `notifications`

### UI Components
- `NotificationsPage`
- `NotificationBell`
- `NotificationList`
- `NotificationItem`

### Edge Cases
- Notification storms (rate limits + dedupe).
- Deleted referenced object (post/comment/message).
- Multi-device read state sync.

### g) Node Map (Graph Navigation Layer)

### User Story
As a power user, I can navigate my professional activity via a graph map and jump directly to people, threads, and content.

### APIs
- `GET /api/v1/navigation/map`
- `PUT /api/v1/navigation/map/layout`
- `GET /api/v1/navigation/map/node/:nodeId`

### Data Models
- Derived from `users`, `posts`, `conversations`, `messages`, `connections`.
- Optional persisted layout table: `user_nav_layouts`.

### UI Components
- `NodeMapOverlay`
- `NodeMapCanvas`
- `MapNode`
- `MapEdge`
- `MapFilters`

### Edge Cases
- Very large graphs (progressive loading + clustering).
- Stale node references after deletion.
- Mobile fallback to list-based drill-down.

---

## 4. Data Models

### `users`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | User id |
| email | CITEXT | UNIQUE, NOT NULL | Login identifier |
| password_hash | TEXT | NULLABLE | Null when OAuth-only |
| full_name | VARCHAR(120) | NOT NULL | Display name |
| headline | VARCHAR(180) | NULLABLE | Professional headline |
| bio | TEXT | NULLABLE | Profile bio |
| avatar_url | TEXT | NULLABLE | R2/S3 object URL |
| location | VARCHAR(120) | NULLABLE | Optional |
| website_url | TEXT | NULLABLE | Optional |
| oauth_provider | VARCHAR(30) | NULLABLE | `google` etc |
| oauth_subject | VARCHAR(191) | NULLABLE | External user id |
| is_active | BOOLEAN | DEFAULT TRUE | Soft disable |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| updated_at | TIMESTAMPTZ | DEFAULT now() |  |

Indexes:
- `idx_users_email`
- `idx_users_oauth_subject`

### `posts`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Post id |
| author_id | UUID | FK -> users(id), NOT NULL | Creator |
| body | TEXT | NOT NULL | Post text |
| image_url | TEXT | NULLABLE | Optional image |
| visibility | VARCHAR(20) | DEFAULT 'public' | `public`, `connections` |
| like_count | INT | DEFAULT 0 | Denormalized counter |
| comment_count | INT | DEFAULT 0 | Denormalized counter |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| updated_at | TIMESTAMPTZ | DEFAULT now() |  |
| deleted_at | TIMESTAMPTZ | NULLABLE | Soft delete |

Indexes:
- `idx_posts_author_id_created_at`
- `idx_posts_created_at_desc`

### `comments`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Comment id |
| post_id | UUID | FK -> posts(id), NOT NULL | Parent post |
| author_id | UUID | FK -> users(id), NOT NULL | Creator |
| body | TEXT | NOT NULL | Comment text |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| updated_at | TIMESTAMPTZ | DEFAULT now() |  |
| deleted_at | TIMESTAMPTZ | NULLABLE | Soft delete |

Indexes:
- `idx_comments_post_id_created_at`

### `likes`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Like id |
| post_id | UUID | FK -> posts(id), NOT NULL | Liked post |
| user_id | UUID | FK -> users(id), NOT NULL | Liking user |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |

Constraints:
- Unique composite: `(post_id, user_id)`

Indexes:
- `idx_likes_user_id_created_at`

### `conversations`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Conversation/thread id |
| kind | VARCHAR(20) | NOT NULL | `dm` or `ai` |
| title | VARCHAR(180) | NULLABLE | AI thread label or DM title |
| created_by | UUID | FK -> users(id), NOT NULL | Owner/creator |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| updated_at | TIMESTAMPTZ | DEFAULT now() |  |
| archived_at | TIMESTAMPTZ | NULLABLE | Optional archive |

Indexes:
- `idx_conversations_kind_updated_at`

### `messages` (DM + AI)

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Message id |
| conversation_id | UUID | FK -> conversations(id), NOT NULL | Parent thread |
| sender_user_id | UUID | FK -> users(id), NULLABLE | Null for AI outputs |
| type | VARCHAR(10) | NOT NULL | `user` or `ai` |
| body | TEXT | NOT NULL | Message content |
| metadata_json | JSONB | DEFAULT '{}'::jsonb | Token usage, provider, etc |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| edited_at | TIMESTAMPTZ | NULLABLE | Optional |
| deleted_at | TIMESTAMPTZ | NULLABLE | Soft delete |

Indexes:
- `idx_messages_conversation_id_created_at`

### `notifications`

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | UUID | PK | Notification id |
| user_id | UUID | FK -> users(id), NOT NULL | Recipient |
| actor_user_id | UUID | FK -> users(id), NULLABLE | Who triggered it |
| type | VARCHAR(30) | NOT NULL | `new_like`, `new_comment`, `new_dm` |
| entity_type | VARCHAR(30) | NOT NULL | `post`, `comment`, `conversation`, `message` |
| entity_id | UUID | NOT NULL | Referenced object |
| payload_json | JSONB | DEFAULT '{}'::jsonb | View data |
| is_read | BOOLEAN | DEFAULT FALSE | Read state |
| created_at | TIMESTAMPTZ | DEFAULT now() |  |
| read_at | TIMESTAMPTZ | NULLABLE | Read timestamp |

Indexes:
- `idx_notifications_user_id_is_read_created_at`

### Recommended Supplemental Tables

`connections`
- Track relationship requests and accepted connections.

`conversation_participants`
- DM participants and per-user read state.

`user_nav_layouts`
- Persist map node coordinates, zoom, and filters per user.

---

## 5. API Design

### REST Endpoint Catalog

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/auth/register` | No | Register user |
| POST | `/api/v1/auth/login` | No | Email/password login |
| POST | `/api/v1/auth/refresh` | Refresh token | Refresh access token |
| POST | `/api/v1/auth/logout` | Yes | Revoke session |
| GET | `/api/v1/auth/google/start` | No | OAuth start |
| GET | `/api/v1/auth/google/callback` | No | OAuth callback |
| GET | `/api/v1/auth/me` | Yes | Current user |
| GET | `/api/v1/feed?cursor=&limit=` | Yes | Feed pagination |
| POST | `/api/v1/posts` | Yes | Create post |
| GET | `/api/v1/posts/:postId` | Yes | Get post detail |
| PATCH | `/api/v1/posts/:postId` | Yes | Edit post |
| DELETE | `/api/v1/posts/:postId` | Yes | Delete post |
| POST | `/api/v1/posts/:postId/likes` | Yes | Like post |
| DELETE | `/api/v1/posts/:postId/likes` | Yes | Unlike post |
| GET | `/api/v1/posts/:postId/comments?cursor=&limit=` | Yes | List comments |
| POST | `/api/v1/posts/:postId/comments` | Yes | Add comment |
| GET | `/api/v1/users/:userId` | Yes | User profile |
| PATCH | `/api/v1/users/me` | Yes | Update own profile |
| POST | `/api/v1/users/me/avatar/presign` | Yes | Get upload URL |
| GET | `/api/v1/network/discover?cursor=&limit=` | Yes | Discover users |
| POST | `/api/v1/connections/:userId/request` | Yes | Send request |
| POST | `/api/v1/connections/:requestId/accept` | Yes | Accept request |
| POST | `/api/v1/connections/:requestId/reject` | Yes | Reject request |
| GET | `/api/v1/conversations?kind=dm` | Yes | DM conversations |
| POST | `/api/v1/conversations/dm` | Yes | Create/find DM |
| GET | `/api/v1/conversations/:conversationId/messages?cursor=` | Yes | Fetch messages |
| POST | `/api/v1/conversations/:conversationId/messages` | Yes | Send DM |
| POST | `/api/v1/conversations/:conversationId/read` | Yes | Mark DM read |
| GET | `/api/v1/ai/threads` | Yes | AI thread list |
| POST | `/api/v1/ai/threads` | Yes | Create AI thread |
| GET | `/api/v1/ai/threads/:threadId/messages?cursor=` | Yes | AI history |
| POST | `/api/v1/ai/threads/:threadId/messages` | Yes | Save user AI message |
| POST | `/api/v1/ai/threads/:threadId/stream` | Yes | Stream AI response (SSE) |
| GET | `/api/v1/notifications?cursor=&limit=` | Yes | Notification inbox |
| POST | `/api/v1/notifications/:id/read` | Yes | Mark one read |
| POST | `/api/v1/notifications/read-all` | Yes | Mark all read |
| GET | `/api/v1/navigation/map` | Yes | Graph nav data |
| PUT | `/api/v1/navigation/map/layout` | Yes | Save map layout |
| GET | `/api/v1/navigation/map/node/:nodeId` | Yes | Resolve node deep link |

### Request/Response Shapes (Summary)

| Endpoint | Request Body | Response Body |
|---|---|---|
| `POST /api/v1/auth/register` | `{ email, password, fullName }` | `{ user, accessToken, refreshToken }` |
| `POST /api/v1/auth/login` | `{ email, password }` | `{ user, accessToken, refreshToken }` |
| `POST /api/v1/auth/refresh` | `{ refreshToken }` | `{ accessToken }` |
| `GET /api/v1/feed` | Query: `cursor, limit` | `{ items: Post[], nextCursor }` |
| `POST /api/v1/posts` | `{ body, imageUrl?, visibility }` | `Post` |
| `POST /api/v1/posts/:postId/comments` | `{ body }` | `Comment` |
| `POST /api/v1/posts/:postId/likes` | _empty_ | `{ liked: true, likeCount }` |
| `PATCH /api/v1/users/me` | `{ fullName?, headline?, bio?, location?, websiteUrl? }` | `UserProfile` |
| `POST /api/v1/users/me/avatar/presign` | `{ fileName, contentType }` | `{ uploadUrl, publicUrl, expiresIn }` |
| `POST /api/v1/conversations/dm` | `{ peerUserId }` | `{ conversationId }` |
| `GET /api/v1/conversations/:conversationId/messages` | Query: `cursor, limit` | `{ items: Message[], nextCursor }` |
| `POST /api/v1/conversations/:conversationId/messages` | `{ body }` | `Message` |
| `POST /api/v1/ai/threads` | `{ title? }` | `{ id, title, createdAt }` |
| `POST /api/v1/ai/threads/:threadId/messages` | `{ body }` | `{ id, threadId, type: "user" }` |
| `POST /api/v1/ai/threads/:threadId/stream` | `{ message, provider? }` | `SSE stream: token, usage, complete, error` |
| `GET /api/v1/notifications` | Query: `cursor, limit, unreadOnly?` | `{ items: Notification[], unreadCount, nextCursor }` |
| `GET /api/v1/navigation/map` | Query: `scope?, depth?` | `{ nodes: MapNode[], edges: MapEdge[] }` |
| `PUT /api/v1/navigation/map/layout` | `{ zoom, pan, nodes: [{ id, x, y }] }` | `{ success: true, updatedAt }` |

### Example: Create Post

```http
POST /api/v1/posts
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "body": "Sharing what I learned about vector databases this week.",
  "imageUrl": "https://cdn.connectai.app/posts/abc123.png",
  "visibility": "public"
}
```

```json
{
  "id": "4e5c2bc2-8faf-4f2a-b0cf-c09f7d7f6c71",
  "authorId": "c1642d7a-57fb-4ef0-99aa-eaebea6de9f3",
  "body": "Sharing what I learned about vector databases this week.",
  "imageUrl": "https://cdn.connectai.app/posts/abc123.png",
  "likeCount": 0,
  "commentCount": 0,
  "createdAt": "2026-02-19T14:00:00Z"
}
```

### Example: AI Streaming Endpoint (SSE)

```http
POST /api/v1/ai/threads/:threadId/stream
Authorization: Bearer <access_token>
Accept: text/event-stream
Content-Type: application/json
```

```json
{
  "message": "Help me improve my profile summary for an ML engineer role.",
  "provider": "anthropic"
}
```

SSE events:
- `token`
- `message_complete`
- `usage`
- `error`

---

## 6. Component Tree

```text
App
└── AppShell
    ├── TopNavbar
    │   ├── NavItem(Home)
    │   ├── NavItem(Network)
    │   ├── NavItem(Messages)
    │   ├── NavItem(AI Chat)
    │   ├── NavItem(Notifications)
    │   ├── AvatarMenu
    │   └── MapToggleButton
    ├── NodeMapOverlay
    │   ├── MapFilters
    │   ├── NodeMapCanvas
    │   │   ├── MapNode
    │   │   └── MapEdge
    │   └── MapDetailPanel
    └── RoutedPages
        ├── FeedPage
        │   ├── CreatePost
        │   ├── FeedList
        │   │   └── PostCard
        │   └── CommentDrawer
        ├── NetworkPage
        │   ├── DiscoveryFilters
        │   └── UserCardGrid
        ├── MessagesPage
        │   ├── ConversationList
        │   ├── MessageThread
        │   │   └── MessageBubble
        │   └── MessageInput
        ├── AIChatPage
        │   ├── AIThreadList
        │   ├── AIMessageList
        │   │   └── AIMessageBubble
        │   └── AIInput
        ├── NotificationsPage
        │   └── NotificationList
        └── ProfilePage
            ├── ProfileHeader
            ├── PostGrid
            └── ConnectionList
```

---

## 7. AI Chat Architecture

### Conversation Model
- Each user has one or more persistent AI threads stored in `conversations` (`kind='ai'`).
- User messages and assistant messages are stored in `messages` with `type='user'|'ai'`.

### Request Flow
1. Frontend submits user prompt to `/api/v1/ai/threads/:threadId/stream`.
2. Backend stores the user message first (idempotency key recommended).
3. Backend loads context window (`last N messages`, default `N=20`, token-capped).
4. Backend prepends system prompt and calls selected LLM provider.
5. Tokens are streamed to frontend via SSE.
6. Final assembled AI response is stored as `messages.type='ai'`.
7. Usage metadata (provider/model/tokens/latency) stored in `metadata_json`.

### System Prompt Strategy
- Global persona: professional, concise, practical career assistant.
- Hard constraints:
  - No fabricated personal data.
  - No legal/medical advice claims.
  - Avoid unsafe or discriminatory hiring guidance.

### Context Window Policy
- Include latest thread messages by recency.
- Apply token budget guardrail; summarize older segments if needed.
- Exclude soft-deleted messages.

### Failure Handling
- On stream failure, persist partial assistant output with `metadata_json.partial=true`.
- Return recoverable error event to client with retry token.

---

## 8. Milestones & Build Order

### Phase 1: Auth + Profile + Post Feed
- Implement auth (email/password + Google OAuth).
- Build profile CRUD.
- Build feed read/create (text posts).
- Add AppShell + top navbar skeleton.

### Phase 2: Image Uploads + Comments + Likes
- Presigned upload flow for post images and avatars.
- Add comments and likes with counters.
- Add notifications for likes/comments.
- Introduce initial Node Map overlay with feed/profile nodes.

### Phase 3: User DM (WebSocket)
- Conversation list + message thread + read receipts.
- WebSocket gateway for message/notification events.
- Add DM nodes and edges to Node Map graph.

### Phase 4: AI Chat Tab (LLM + Streaming)
- Build AI tab UI and persistent AI threads.
- Add SSE streaming endpoint and provider abstraction.
- Add AI thread nodes to Node Map and deep links.
- Harden moderation, rate limits, retries, and token accounting.

---

## 9. Environment Variables

| Variable | Required | Example | Purpose |
|---|---|---|---|
| `APP_ENV` | Yes | `development` | Runtime mode |
| `API_PORT` | Yes | `8000` | FastAPI port |
| `WEB_ORIGIN` | Yes | `http://localhost:5173` | CORS allowlist |
| `DATABASE_URL` | Yes | `postgresql+psycopg://...` | PostgreSQL connection |
| `REDIS_URL` | Yes | `redis://localhost:6379/0` | Redis connection |
| `JWT_ACCESS_SECRET` | Yes | `...` | Access token signing |
| `JWT_REFRESH_SECRET` | Yes | `...` | Refresh token signing |
| `JWT_ACCESS_TTL_MIN` | Yes | `15` | Access token TTL |
| `JWT_REFRESH_TTL_DAYS` | Yes | `30` | Refresh token TTL |
| `GOOGLE_OAUTH_CLIENT_ID` | Yes | `...` | Google OAuth |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Yes | `...` | Google OAuth |
| `GOOGLE_OAUTH_REDIRECT_URI` | Yes | `https://api.../auth/google/callback` | OAuth callback |
| `S3_ENDPOINT` | Yes | `https://<account>.r2.cloudflarestorage.com` | S3-compatible endpoint |
| `S3_REGION` | Yes | `auto` | Object storage region |
| `S3_BUCKET` | Yes | `connectai-media` | Bucket name |
| `S3_ACCESS_KEY_ID` | Yes | `...` | Storage credential |
| `S3_SECRET_ACCESS_KEY` | Yes | `...` | Storage credential |
| `AI_PROVIDER_DEFAULT` | Yes | `anthropic` | Default LLM provider |
| `ANTHROPIC_API_KEY` | Conditional | `...` | Claude API key |
| `OPENAI_API_KEY` | Conditional | `...` | OpenAI fallback key |
| `AI_MAX_CONTEXT_MESSAGES` | Yes | `20` | History window |
| `AI_REQUEST_TIMEOUT_SEC` | Yes | `45` | LLM timeout |
| `SENTRY_DSN` | No | `https://...` | Error tracking |

---

## 10. Out of Scope (v1)

- Video posts and live streaming.
- Group communities and events.
- Job board/recruiter ATS integrations.
- Advanced recommendation ranking ML.
- Enterprise org pages and admin controls.
- End-to-end encrypted messaging.
- Native iOS/Android apps.
- In-depth analytics dashboards.
- Payments/subscriptions.
- Multi-tenant white-labeling.

---

## Implementation Notes
- All write operations must enforce ownership/authorization checks.
- Use cursor-based pagination for feed, comments, messages, notifications.
- Soft-delete records where user content visibility matters.
- Apply rate limits to auth, posting, DM, and AI endpoints.
- Node Map graph should be incrementally loadable and performant for large datasets.
