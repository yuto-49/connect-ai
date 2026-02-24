export type MessageType = 'user' | 'ai';

export interface UserSummary {
  id: string;
  fullName: string;
  headline?: string | null;
  avatarUrl?: string | null;
  location?: string | null;
}

export interface UserProfile extends UserSummary {
  email?: string;
  bio?: string | null;
  websiteUrl?: string | null;
  postCount?: number;
  posts?: Array<{
    id: string;
    body: string;
    imageUrl?: string | null;
    createdAt: string;
    likeCount: number;
    commentCount: number;
  }>;
}

export interface Post {
  id: string;
  body: string;
  imageUrl?: string | null;
  visibility?: string;
  createdAt: string;
  updatedAt?: string;
  author: UserSummary;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

export interface Comment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  createdAt: string;
  author: UserSummary;
}

export interface ConversationItem {
  id: string;
  title?: string | null;
  peer?: UserSummary;
  lastMessage?: Message | null;
  updatedAt: string;
  peerOnline?: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  senderUserId?: string | null;
  type: MessageType;
  agentRole?: 'context_analyzer' | 'planner' | null;
  body: string;
  metadataJson?: Record<string, unknown> | null;
  createdAt: string;
  sender?: UserSummary;
}

export interface AIThread {
  id: string;
  title: string;
  updatedAt: string;
  state?: string;
  hasPlan?: boolean;
  lastMessage?: Message | null;
}

export interface ContextMap {
  goal: string;
  timeline: string;
  current_role: string | null;
  years_of_experience: number | null;
  education: string | null;
  relevant_skills: string[];
  skill_gaps: string[];
  location_preference: string | null;
  constraints: string[];
  motivation: string | null;
  context_complete: boolean;
  missing_dimensions: string[];
}

export interface PlannerActionItem {
  task: string;
  details: string;
  time_estimate: string;
  resources: string[];
}

export interface PlannerPhase {
  phase_number: number;
  title: string;
  duration: string;
  objectives: string[];
  action_items: PlannerActionItem[];
  milestone: string;
}

export interface PlannerPlan {
  plan_title: string;
  goal_summary: string;
  total_duration: string;
  phases: PlannerPhase[];
  risk_factors: string[];
  weekly_time_commitment: string;
}

export interface AIThreadState {
  threadId: string;
  state:
    | 'INIT'
    | 'CONTEXT_GATHERING'
    | 'CONTEXT_COMPLETE'
    | 'PLANNING'
    | 'PLAN_DELIVERED'
    | 'PLAN_REVISION';
  contextMap: ContextMap;
  plan: PlannerPlan | null;
  contextTurns: number;
  allowPlanMatching?: boolean;
  planVisibility?: 'private' | 'matches_only' | 'public_preview';
  redactedFields?: string[];
}

export interface MatchCardItem {
  candidateId: string;
  score: number;
  reasons: Record<string, unknown>;
  matchedAt: string;
  targetUser: {
    id: string;
    fullName: string;
    avatarUrl: string | null;
    headline: string | null;
  };
}

export interface MatchVisibilitySettings {
  allowPlanMatching: boolean;
  planVisibility: 'private' | 'matches_only' | 'public_preview';
  redactedFields: string[];
}

export interface NotificationItem {
  id: string;
  type: 'new_like' | 'new_comment' | 'new_dm' | 'new_connection';
  entityType: string;
  entityId: string;
  isRead: boolean;
  createdAt: string;
  payloadJson?: Record<string, unknown> | null;
}

export interface MapNode {
  id: string;
  type: 'self' | 'connection' | 'dm' | 'ai' | 'post' | 'custom' | 'plan';
  label: string;
  subtitle?: string;
  route: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MapEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
}
