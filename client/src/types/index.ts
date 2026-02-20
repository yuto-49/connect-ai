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
  body: string;
  createdAt: string;
  sender?: UserSummary;
}

export interface AIThread {
  id: string;
  title: string;
  updatedAt: string;
  lastMessage?: Message | null;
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
  type: 'self' | 'connection' | 'dm' | 'ai' | 'post';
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
