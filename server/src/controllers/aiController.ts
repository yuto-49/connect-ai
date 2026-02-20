import type { Request, Response } from 'express';
import { ConversationKind, MessageType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import {
  authenticateSSEToken,
  verifyAccessToken,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { streamCareerAssistantResponse } from '../services/aiService.js';

const createThreadSchema = z.object({
  title: z.string().min(1).max(180).optional(),
});

const postMessageSchema = z.object({
  body: z.string().min(1).max(4000),
});

const streamBodySchema = z.object({
  message: z.string().min(1).max(8000),
  threadId: z.string().optional(),
});

async function ensureAiThreadMember(threadId: string, userId: string): Promise<boolean> {
  const participant = await prisma.conversationParticipant.findUnique({
    where: {
      conversationId_userId: {
        conversationId: threadId,
        userId,
      },
    },
    include: {
      conversation: true,
    },
  });

  return Boolean(participant?.conversation.kind === ConversationKind.AI);
}

async function getOrCreatePrimaryAIThread(userId: string) {
  const existing = await prisma.conversation.findFirst({
    where: {
      kind: ConversationKind.AI,
      participants: { some: { userId } },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (existing) return existing;

  return prisma.conversation.create({
    data: {
      kind: ConversationKind.AI,
      title: 'Career Assistant',
      createdBy: userId,
      participants: {
        create: [{ userId }],
      },
    },
  });
}

export async function listAiThreads(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threads = await prisma.conversation.findMany({
    where: {
      kind: ConversationKind.AI,
      participants: { some: { userId: req.user.id } },
    },
    orderBy: { updatedAt: 'desc' },
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  res.json({
    items: threads.map((thread) => ({
      id: thread.id,
      title: thread.title ?? 'AI Thread',
      updatedAt: thread.updatedAt,
      lastMessage: thread.messages[0] ?? null,
    })),
  });
}

export async function createAiThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = createThreadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const thread = await prisma.conversation.create({
    data: {
      kind: ConversationKind.AI,
      title: parsed.data.title ?? 'Career Assistant',
      createdBy: req.user.id,
      participants: {
        create: [{ userId: req.user.id }],
      },
    },
  });

  res.status(201).json(thread);
}

export async function getAiThreadMessages(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threadId = req.params.threadId;
  const isMember = await ensureAiThreadMember(threadId, req.user.id);
  if (!isMember) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const messages = await prisma.message.findMany({
    where: {
      conversationId: threadId,
      deletedAt: null,
    },
    orderBy: { createdAt: 'asc' },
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

  res.json({ items: messages });
}

export async function postAiThreadMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threadId = req.params.threadId;
  const isMember = await ensureAiThreadMember(threadId, req.user.id);
  if (!isMember) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const parsed = postMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const message = await prisma.message.create({
    data: {
      conversationId: threadId,
      senderUserId: req.user.id,
      type: MessageType.user,
      body: parsed.data.body,
    },
  });

  res.status(201).json(message);
}

function initSSE(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
}

function sendSSE(res: Response, event: string, payload: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function streamAiChatInternal(
  req: Request,
  res: Response,
  user: { id: string; email: string },
  inputMessage: string,
  preferredThreadId?: string,
): Promise<void> {
  initSSE(res);

  const thread = preferredThreadId
    ? await prisma.conversation.findFirst({
        where: {
          id: preferredThreadId,
          kind: ConversationKind.AI,
          participants: { some: { userId: user.id } },
        },
      })
    : await getOrCreatePrimaryAIThread(user.id);

  if (!thread) {
    sendSSE(res, 'error', { message: 'AI thread not found' });
    res.end();
    return;
  }

  const userMessage = await prisma.message.create({
    data: {
      conversationId: thread.id,
      senderUserId: user.id,
      type: MessageType.user,
      body: inputMessage,
    },
  });

  sendSSE(res, 'user_message', {
    id: userMessage.id,
    threadId: thread.id,
    body: userMessage.body,
  });

  const contextLimit = Math.min(Number(process.env.AI_MAX_CONTEXT_MESSAGES ?? 20), 50);

  const context = await prisma.message.findMany({
    where: {
      conversationId: thread.id,
      deletedAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: contextLimit,
  });

  const orderedContext = [...context].reverse().map((message) => ({
    role: message.type === MessageType.ai ? 'assistant' : 'user',
    content: message.body,
  })) as Array<{ role: 'user' | 'assistant'; content: string }>;

  try {
    const result = await streamCareerAssistantResponse(orderedContext, (token) => {
      sendSSE(res, 'token', { token });
    });

    const aiMessage = await prisma.message.create({
      data: {
        conversationId: thread.id,
        type: MessageType.ai,
        body: result.text,
        metadataJson: {
          provider: 'anthropic',
          model: process.env.AI_MODEL ?? 'claude-sonnet-4-20250514',
          usage: result.usage,
        } as Prisma.InputJsonValue,
      },
    });

    await prisma.conversation.update({
      where: { id: thread.id },
      data: { updatedAt: new Date() },
    });

    sendSSE(res, 'message_complete', {
      threadId: thread.id,
      id: aiMessage.id,
      body: aiMessage.body,
      usage: result.usage,
    });

    sendSSE(res, 'done', { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown AI error';
    sendSSE(res, 'error', { message });
  }

  res.end();
}

export async function streamAiChatPost(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = streamBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  await streamAiChatInternal(req, res, req.user, parsed.data.message, parsed.data.threadId);
}

export async function streamAiChatGet(req: Request, res: Response): Promise<void> {
  const user = authenticateSSEToken(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const message = typeof req.query.message === 'string' ? req.query.message : '';
  const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;

  if (!message.trim()) {
    res.status(400).json({ error: 'message query is required' });
    return;
  }

  await streamAiChatInternal(req, res, user, message, threadId);
}

export async function streamAiChatFromBearerQuery(req: Request, res: Response): Promise<void> {
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const message = typeof req.query.message === 'string' ? req.query.message : '';
  const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;

  if (!queryToken) {
    res.status(401).json({ error: 'Missing token' });
    return;
  }

  try {
    const payload = verifyAccessToken(queryToken);
    if (!message.trim()) {
      res.status(400).json({ error: 'message query is required' });
      return;
    }

    await streamAiChatInternal(req, res, { id: payload.sub, email: payload.email }, message, threadId);
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}
