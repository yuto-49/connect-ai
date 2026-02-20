import type { Response } from 'express';
import {
  ConversationKind,
  MessageType,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { emitDMMessage, emitNotification, isUserOnline } from '../services/socketService.js';

const startConversationSchema = z.object({
  peerUserId: z.string().min(1),
});

const sendMessageSchema = z.object({
  body: z.string().min(1).max(4000),
});

async function ensureConversationMember(conversationId: string, userId: string): Promise<boolean> {
  const participant = await prisma.conversationParticipant.findUnique({
    where: {
      conversationId_userId: {
        conversationId,
        userId,
      },
    },
  });

  return Boolean(participant);
}

export async function listConversations(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const participants = await prisma.conversationParticipant.findMany({
    where: {
      userId: req.user.id,
      conversation: {
        kind: ConversationKind.DM,
        archivedAt: null,
      },
    },
    include: {
      conversation: {
        include: {
          participants: {
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  avatarUrl: true,
                  headline: true,
                },
              },
            },
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const items = await Promise.all(
    participants.map(async (participant) => {
      const conversation = participant.conversation;
      const peer = conversation.participants.find((entry) => entry.userId !== req.user!.id)?.user;

      return {
        id: conversation.id,
        title: conversation.title,
        peer,
        lastMessage: conversation.messages[0] ?? null,
        updatedAt: conversation.updatedAt,
        peerOnline: peer ? await isUserOnline(peer.id) : false,
      };
    }),
  );

  res.json({ items });
}

export async function startConversation(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = startConversationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { peerUserId } = parsed.data;

  if (peerUserId === req.user.id) {
    res.status(400).json({ error: 'Cannot start a DM with yourself' });
    return;
  }

  const peerUser = await prisma.user.findUnique({ where: { id: peerUserId } });
  if (!peerUser) {
    res.status(404).json({ error: 'Peer user not found' });
    return;
  }

  const existing = await prisma.conversation.findFirst({
    where: {
      kind: ConversationKind.DM,
      participants: {
        some: { userId: req.user.id },
      },
      AND: [
        {
          participants: {
            some: { userId: peerUserId },
          },
        },
      ],
    },
    include: {
      participants: true,
    },
  });

  if (existing && existing.participants.length === 2) {
    res.status(200).json({ conversationId: existing.id });
    return;
  }

  const conversation = await prisma.conversation.create({
    data: {
      kind: ConversationKind.DM,
      title: null,
      createdBy: req.user.id,
      participants: {
        create: [{ userId: req.user.id }, { userId: peerUserId }],
      },
    },
  });

  res.status(201).json({ conversationId: conversation.id });
}

export async function getConversationMessages(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const conversationId = req.params.conversationId;
  const isMember = await ensureConversationMember(conversationId, req.user.id);
  if (!isMember) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const limit = Math.min(Number(req.query.limit ?? 50), 100);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

  const messages = await prisma.message.findMany({
    where: {
      conversationId,
      deletedAt: null,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
    include: {
      sender: {
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
        },
      },
    },
  });

  const hasMore = messages.length > limit;
  const sliced = hasMore ? messages.slice(0, limit) : messages;

  res.json({
    items: sliced,
    nextCursor: hasMore ? sliced[sliced.length - 1]?.id : null,
  });
}

export async function sendMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const conversationId = req.params.conversationId;

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: true,
    },
  });

  if (!conversation || conversation.kind !== ConversationKind.DM) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }

  const isMember = conversation.participants.some((participant) => participant.userId === req.user!.id);
  if (!isMember) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const message = await prisma.message.create({
    data: {
      conversationId,
      senderUserId: req.user.id,
      type: MessageType.user,
      body: parsed.data.body,
    },
    include: {
      sender: {
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
        },
      },
    },
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });

  const recipients = conversation.participants
    .map((participant) => participant.userId)
    .filter((userId) => userId !== req.user!.id);

  for (const recipientId of recipients) {
    const notification = await prisma.notification.create({
      data: {
        userId: recipientId,
        actorUserId: req.user.id,
        type: NotificationType.new_dm,
        entityType: 'conversation',
        entityId: conversationId,
        payloadJson: {
          conversationId,
          messagePreview: parsed.data.body.slice(0, 120),
        } as Prisma.InputJsonValue,
      },
    });

    emitNotification(recipientId, notification);
  }

  const socketPayload = {
    ...message,
    conversationId,
  };

  emitDMMessage(conversationId, socketPayload);

  res.status(201).json(socketPayload);
}

export async function markConversationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const conversationId = req.params.conversationId;

  await prisma.conversationParticipant.update({
    where: {
      conversationId_userId: {
        conversationId,
        userId: req.user.id,
      },
    },
    data: {
      lastReadAt: new Date(),
    },
  });

  res.json({ success: true });
}

export async function getNotifications(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const limit = Math.min(Number(req.query.limit ?? 30), 100);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  const unreadOnly = req.query.unreadOnly !== 'false';

  const notifications = await prisma.notification.findMany({
    where: {
      userId: req.user.id,
      ...(unreadOnly ? { isRead: false } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
  });

  const unreadCount = await prisma.notification.count({
    where: {
      userId: req.user.id,
      isRead: false,
    },
  });

  const hasMore = notifications.length > limit;
  const sliced = hasMore ? notifications.slice(0, limit) : notifications;

  res.json({
    items: sliced,
    unreadCount,
    nextCursor: hasMore ? sliced[sliced.length - 1]?.id : null,
  });
}

export async function markAllNotificationsRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const result = await prisma.notification.updateMany({
    where: {
      userId: req.user.id,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });

  res.json({ success: true, updated: result.count });
}
