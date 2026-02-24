import type { Response } from 'express';
import {
  ConnectionStatus,
  ConversationKind,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { emitNotification } from '../services/socketService.js';

const profileUpdateSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  headline: z.string().max(180).optional(),
  bio: z.string().max(1000).optional(),
  location: z.string().max(120).optional(),
  websiteUrl: z.string().url().max(2048).optional(),
});

export async function getUserProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  const userId =
    req.params.userId === 'me' || !req.params.userId ? req.user?.id : req.params.userId;

  if (!userId) {
    res.status(400).json({ error: 'User id is required' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      _count: {
        select: {
          posts: true,
          sentConnections: true,
          receivedConnections: true,
        },
      },
      posts: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          _count: {
            select: {
              likes: true,
              comments: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.json({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    headline: user.headline,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    location: user.location,
    websiteUrl: user.websiteUrl,
    createdAt: user.createdAt,
    postCount: user._count.posts,
    posts: user.posts.map((post) => ({
      id: post.id,
      body: post.body,
      imageUrl: post.imageUrl,
      createdAt: post.createdAt,
      likeCount: post._count.likes,
      commentCount: post._count.comments,
    })),
  });
}

export async function updateMyProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: parsed.data,
    select: {
      id: true,
      email: true,
      fullName: true,
      headline: true,
      bio: true,
      avatarUrl: true,
      location: true,
      websiteUrl: true,
      updatedAt: true,
    },
  });

  res.json(updated);
}

export async function uploadMyAvatar(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (!req.file) {
    res.status(400).json({ error: 'Avatar file is required' });
    return;
  }

  const baseUrl = process.env.UPLOAD_BASE_URL ?? `http://localhost:${process.env.SERVER_PORT ?? 3001}`;
  const avatarUrl = `${baseUrl}/uploads/${req.file.filename}`;

  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: { avatarUrl },
    select: {
      id: true,
      avatarUrl: true,
    },
  });

  res.json(updated);
}

export async function getAvatarUploadPresign(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  // Local dev uses Multer disk upload; this endpoint mirrors a presign contract.
  const baseUrl = process.env.UPLOAD_BASE_URL ?? `http://localhost:${process.env.SERVER_PORT ?? 3001}`;
  const suggestedName = `${Date.now()}-avatar.jpg`;

  res.json({
    uploadUrl: `${baseUrl}/api/users/me/avatar`,
    method: 'POST',
    formField: 'avatar',
    publicUrl: `${baseUrl}/uploads/${suggestedName}`,
    expiresIn: 600,
  });
}

export async function discoverUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const limit = Math.min(Number(req.query.limit ?? 20), 50);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

  const users = await prisma.user.findMany({
    where: {
      id: { not: req.user.id },
      isActive: true,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
    select: {
      id: true,
      fullName: true,
      headline: true,
      avatarUrl: true,
      location: true,
    },
  });

  const hasMore = users.length > limit;
  const sliced = hasMore ? users.slice(0, limit) : users;

  res.json({
    items: sliced,
    nextCursor: hasMore ? sliced[sliced.length - 1]?.id : null,
  });
}

export async function getConnections(req: AuthenticatedRequest, res: Response): Promise<void> {
  const userId = req.params.userId;

  const records = await prisma.connection.findMany({
    where: {
      status: ConnectionStatus.accepted,
      OR: [{ requesterId: userId }, { receiverId: userId }],
    },
    include: {
      requester: {
        select: {
          id: true,
          fullName: true,
          headline: true,
          avatarUrl: true,
          location: true,
        },
      },
      receiver: {
        select: {
          id: true,
          fullName: true,
          headline: true,
          avatarUrl: true,
          location: true,
        },
      },
    },
  });

  const connections = records.map((connection) =>
    connection.requesterId === userId ? connection.receiver : connection.requester,
  );

  res.json({ items: connections });
}

export async function sendConnectionRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const targetUserId = req.params.userId;

  if (targetUserId === req.user.id) {
    res.status(400).json({ error: 'You cannot connect with yourself' });
    return;
  }

  const target = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!target) {
    res.status(404).json({ error: 'Target user not found' });
    return;
  }

  const existing = await prisma.connection.findFirst({
    where: {
      OR: [
        { requesterId: req.user.id, receiverId: targetUserId },
        { requesterId: targetUserId, receiverId: req.user.id },
      ],
    },
  });

  if (existing && existing.status !== ConnectionStatus.rejected) {
    res.status(409).json({ error: 'Connection request already exists' });
    return;
  }

  const connection = existing
    ? await prisma.connection.update({
        where: { id: existing.id },
        data: {
          requesterId: req.user.id,
          receiverId: targetUserId,
          status: ConnectionStatus.pending,
          respondedAt: null,
        },
      })
    : await prisma.connection.create({
        data: {
          requesterId: req.user.id,
          receiverId: targetUserId,
          status: ConnectionStatus.pending,
        },
      });

  const notification = await prisma.notification.create({
    data: {
      userId: targetUserId,
      actorUserId: req.user.id,
      type: NotificationType.new_connection,
      entityType: 'connection',
      entityId: connection.id,
      payloadJson: {
        requesterId: req.user.id,
        connectionId: connection.id,
      } as Prisma.InputJsonValue,
    },
  });

  emitNotification(targetUserId, notification);

  res.status(201).json(connection);
}

export async function acceptConnectionRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const requestId = req.params.requestId;
  const request = await prisma.connection.findUnique({ where: { id: requestId } });

  if (!request) {
    res.status(404).json({ error: 'Connection request not found' });
    return;
  }

  if (request.receiverId !== req.user.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const updated = await prisma.connection.update({
    where: { id: requestId },
    data: {
      status: ConnectionStatus.accepted,
      respondedAt: new Date(),
    },
  });

  const notification = await prisma.notification.create({
    data: {
      userId: updated.requesterId,
      actorUserId: req.user.id,
      type: NotificationType.new_connection,
      entityType: 'connection',
      entityId: updated.id,
      payloadJson: {
        connectionId: updated.id,
        status: 'accepted',
      } as Prisma.InputJsonValue,
    },
  });

  emitNotification(updated.requesterId, notification);

  res.json(updated);
}

export async function rejectConnectionRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const requestId = req.params.requestId;
  const request = await prisma.connection.findUnique({ where: { id: requestId } });

  if (!request) {
    res.status(404).json({ error: 'Connection request not found' });
    return;
  }

  if (request.receiverId !== req.user.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const updated = await prisma.connection.update({
    where: { id: requestId },
    data: {
      status: ConnectionStatus.rejected,
      respondedAt: new Date(),
    },
  });

  res.json(updated);
}

export async function getNavigationMap(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const userId = req.user.id;

  const [user, connections, conversations, posts, layout] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, headline: true },
    }),
    prisma.connection.findMany({
      where: {
        status: ConnectionStatus.accepted,
        OR: [{ requesterId: userId }, { receiverId: userId }],
      },
      include: {
        requester: { select: { id: true, fullName: true } },
        receiver: { select: { id: true, fullName: true } },
      },
    }),
    prisma.conversation.findMany({
      where: {
        participants: { some: { userId } },
      },
      include: {
        participants: {
          include: {
            user: { select: { id: true, fullName: true } },
          },
        },
        threadState: true,
      },
      take: 30,
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.post.findMany({
      where: { authorId: userId, deletedAt: null },
      take: 20,
      orderBy: { createdAt: 'desc' },
      select: { id: true, body: true, createdAt: true },
    }),
    prisma.userNavLayout.findUnique({ where: { userId } }),
  ]);

  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const nodes: Array<Record<string, unknown>> = [];
  const edges: Array<Record<string, unknown>> = [];

  const selfNodeId = `user:${user.id}`;
  nodes.push({
    id: selfNodeId,
    type: 'self',
    label: user.fullName,
    subtitle: user.headline,
    route: '/profile',
  });

  for (const connection of connections) {
    const other = connection.requesterId === userId ? connection.receiver : connection.requester;
    const nodeId = `user:${other.id}`;

    nodes.push({
      id: nodeId,
      type: 'connection',
      label: other.fullName,
      route: `/profile/${other.id}`,
    });

    edges.push({
      id: `edge:${selfNodeId}->${nodeId}`,
      source: selfNodeId,
      target: nodeId,
      relation: 'connection',
    });
  }

  for (const conversation of conversations) {
    const nodeId = `conversation:${conversation.id}`;

    nodes.push({
      id: nodeId,
      type: conversation.kind === ConversationKind.AI ? 'ai' : 'dm',
      label: conversation.title ?? (conversation.kind === ConversationKind.AI ? 'AI Chat' : 'DM Thread'),
      route:
        conversation.kind === ConversationKind.AI
          ? `/ai-chat?threadId=${conversation.id}`
          : `/messages?conversationId=${conversation.id}`,
      updatedAt: conversation.updatedAt,
    });

    edges.push({
      id: `edge:${selfNodeId}->${nodeId}`,
      source: selfNodeId,
      target: nodeId,
      relation: conversation.kind === ConversationKind.AI ? 'ai_thread' : 'dm_thread',
    });

    if (
      conversation.kind === ConversationKind.AI &&
      conversation.threadState &&
      (conversation.threadState.state === 'PLAN_DELIVERED' ||
        conversation.threadState.state === 'PLAN_REVISION' ||
        Boolean(conversation.threadState.planJson))
    ) {
      const planNodeId = `plan:${conversation.id}`;

      nodes.push({
        id: planNodeId,
        type: 'plan',
        label: `Plan: ${conversation.title ?? 'Career Assistant'}`,
        route: `/ai-chat?threadId=${conversation.id}&view=plan`,
        updatedAt: conversation.updatedAt,
      });

      edges.push({
        id: `edge:${nodeId}->${planNodeId}`,
        source: nodeId,
        target: planNodeId,
        relation: 'plan_output',
      });
    }
  }

  for (const post of posts) {
    const nodeId = `post:${post.id}`;
    nodes.push({
      id: nodeId,
      type: 'post',
      label: post.body.slice(0, 40),
      route: `/?postId=${post.id}`,
      createdAt: post.createdAt,
    });

    edges.push({
      id: `edge:${selfNodeId}->${nodeId}`,
      source: selfNodeId,
      target: nodeId,
      relation: 'authored_post',
    });
  }

  res.json({
    nodes,
    edges,
    layout: layout?.mapJson ?? null,
  });
}

export async function saveNavigationLayout(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const mapJson = (req.body?.layout ?? req.body) as Prisma.InputJsonValue;

  const saved = await prisma.userNavLayout.upsert({
    where: { userId: req.user.id },
    update: { mapJson },
    create: {
      userId: req.user.id,
      mapJson,
    },
  });

  res.json({ success: true, updatedAt: saved.updatedAt });
}

export async function resolveNavigationNode(req: AuthenticatedRequest, res: Response): Promise<void> {
  const nodeId = req.params.nodeId;

  if (nodeId.startsWith('user:')) {
    const id = nodeId.replace('user:', '');
    res.json({ route: `/profile/${id}`, type: 'user', id });
    return;
  }

  if (nodeId.startsWith('conversation:')) {
    const id = nodeId.replace('conversation:', '');
    const conversation = await prisma.conversation.findUnique({ where: { id } });
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    res.json({
      route: conversation.kind === ConversationKind.AI ? `/ai-chat?threadId=${id}` : `/messages?conversationId=${id}`,
      type: conversation.kind,
      id,
    });
    return;
  }

  if (nodeId.startsWith('post:')) {
    const id = nodeId.replace('post:', '');
    res.json({ route: `/?postId=${id}`, type: 'post', id });
    return;
  }

  res.status(400).json({ error: 'Unsupported node id' });
}
