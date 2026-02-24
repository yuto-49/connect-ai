import type { Request, Response } from 'express';
import { ConversationKind, MessageType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';
import {
  authenticateSSEToken,
  verifyAccessToken,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  getOrCreateThreadAgentState,
  handleAgenticChatStream,
  revisePlanWithoutStreaming,
} from '../services/agentOrchestrator.js';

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

const revisePlanSchema = z.object({
  feedback: z.string().min(1).max(8000),
});

function streamLockKey(threadId: string): string {
  return rk('ai', 'stream', 'active', threadId);
}

async function acquireThreadStreamLock(threadId: string): Promise<boolean> {
  try {
    const value = JSON.stringify({
      startedAt: Date.now(),
      serverId: process.env.HOSTNAME ?? `pid-${process.pid}`,
    });

    const response = await redisClient.set(streamLockKey(threadId), value, {
      NX: true,
      EX: 300,
    });

    return response === 'OK';
  } catch (error) {
    console.warn({ error, threadId }, 'Failed to acquire stream lock; allowing stream');
    return true;
  }
}

async function releaseThreadStreamLock(threadId: string): Promise<void> {
  try {
    await redisClient.del(streamLockKey(threadId));
  } catch (error) {
    console.warn({ error, threadId }, 'Failed to release stream lock');
  }
}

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
      threadState: true,
    },
  });

  res.json({
    items: threads.map((thread) => ({
      id: thread.id,
      title: thread.title ?? 'AI Thread',
      updatedAt: thread.updatedAt,
      state: thread.threadState?.state ?? 'INIT',
      hasPlan: Boolean(thread.threadState?.planJson),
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

  await getOrCreateThreadAgentState(thread.id);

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

export async function getAiThreadState(req: AuthenticatedRequest, res: Response): Promise<void> {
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

  const state = await getOrCreateThreadAgentState(threadId);
  res.json(state);
}

export async function reviseAiThreadPlan(req: AuthenticatedRequest, res: Response): Promise<void> {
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

  const parsed = revisePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const result = await revisePlanWithoutStreaming({
    threadId,
    userId: req.user.id,
    feedback: parsed.data.feedback,
  });

  const state = await getOrCreateThreadAgentState(threadId);

  res.json({
    user_message: result.user_message,
    plan: result.plan,
    state,
  });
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

async function streamThreadWithOrchestrator(params: {
  threadId: string;
  userId: string;
  userEmail: string;
  userMessage: string;
  res: Response;
}): Promise<void> {
  initSSE(params.res);

  try {
    await handleAgenticChatStream({
      threadId: params.threadId,
      userId: params.userId,
      userEmail: params.userEmail,
      userMessage: params.userMessage,
      emit: (event, payload) => sendSSE(params.res, event, payload),
    });

    params.res.end();
  } finally {
    await releaseThreadStreamLock(params.threadId);
  }
}

export async function streamAiThreadPost(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = z
    .object({ message: z.string().min(1).max(8000) })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const threadId = req.params.threadId;
  const isMember = await ensureAiThreadMember(threadId, req.user.id);
  if (!isMember) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const lockAcquired = await acquireThreadStreamLock(threadId);
  if (!lockAcquired) {
    res.status(409).json({ error: 'Stream already active for this thread.' });
    return;
  }

  try {
    await streamThreadWithOrchestrator({
      threadId,
      userId: req.user.id,
      userEmail: req.user.email,
      userMessage: parsed.data.message,
      res,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown AI error';
    sendSSE(res, 'ai_error', { message });
    res.end();
  }
}

export async function streamAiThreadFromBearerQuery(req: Request, res: Response): Promise<void> {
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const threadId = req.params.threadId;
  const message = typeof req.query.message === 'string' ? req.query.message : '';

  if (!queryToken) {
    res.status(401).json({ error: 'Missing token' });
    return;
  }

  if (!message.trim()) {
    res.status(400).json({ error: 'message query is required' });
    return;
  }

  try {
    const payload = verifyAccessToken(queryToken);
    const isMember = await ensureAiThreadMember(threadId, payload.sub);
    if (!isMember) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const lockAcquired = await acquireThreadStreamLock(threadId);
    if (!lockAcquired) {
      res.status(409).json({ error: 'Stream already active for this thread.' });
      return;
    }

    await streamThreadWithOrchestrator({
      threadId,
      userId: payload.sub,
      userEmail: payload.email,
      userMessage: message,
      res,
    });
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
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

  const thread = parsed.data.threadId
    ? await prisma.conversation.findFirst({
        where: {
          id: parsed.data.threadId,
          kind: ConversationKind.AI,
          participants: { some: { userId: req.user.id } },
        },
      })
    : await getOrCreatePrimaryAIThread(req.user.id);

  if (!thread) {
    res.status(404).json({ error: 'AI thread not found' });
    return;
  }

  const lockAcquired = await acquireThreadStreamLock(thread.id);
  if (!lockAcquired) {
    res.status(409).json({ error: 'Stream already active for this thread.' });
    return;
  }

  try {
    await streamThreadWithOrchestrator({
      threadId: thread.id,
      userId: req.user.id,
      userEmail: req.user.email,
      userMessage: parsed.data.message,
      res,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown AI error';
    sendSSE(res, 'ai_error', { message });
    res.end();
  }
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

  const thread = threadId
    ? await prisma.conversation.findFirst({
        where: {
          id: threadId,
          kind: ConversationKind.AI,
          participants: { some: { userId: user.id } },
        },
      })
    : await getOrCreatePrimaryAIThread(user.id);

  if (!thread) {
    res.status(404).json({ error: 'AI thread not found' });
    return;
  }

  const lockAcquired = await acquireThreadStreamLock(thread.id);
  if (!lockAcquired) {
    res.status(409).json({ error: 'Stream already active for this thread.' });
    return;
  }

  try {
    await streamThreadWithOrchestrator({
      threadId: thread.id,
      userId: user.id,
      userEmail: user.email,
      userMessage: message,
      res,
    });
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : 'Unknown AI error';
    sendSSE(res, 'ai_error', { message: errMessage });
    res.end();
  }
}

export async function streamAiChatFromBearerQuery(req: Request, res: Response): Promise<void> {
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const message = typeof req.query.message === 'string' ? req.query.message : '';
  const threadId = typeof req.query.threadId === 'string' ? req.query.threadId : undefined;

  if (!queryToken) {
    res.status(401).json({ error: 'Missing token' });
    return;
  }

  if (!message.trim()) {
    res.status(400).json({ error: 'message query is required' });
    return;
  }

  try {
    const payload = verifyAccessToken(queryToken);

    const thread = threadId
      ? await prisma.conversation.findFirst({
          where: {
            id: threadId,
            kind: ConversationKind.AI,
            participants: { some: { userId: payload.sub } },
          },
        })
      : await getOrCreatePrimaryAIThread(payload.sub);

    if (!thread) {
      res.status(404).json({ error: 'AI thread not found' });
      return;
    }

    const lockAcquired = await acquireThreadStreamLock(thread.id);
    if (!lockAcquired) {
      res.status(409).json({ error: 'Stream already active for this thread.' });
      return;
    }

    await streamThreadWithOrchestrator({
      threadId: thread.id,
      userId: payload.sub,
      userEmail: payload.email,
      userMessage: message,
      res,
    });
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}
