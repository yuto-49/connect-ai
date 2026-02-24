import type { Response } from 'express';
import {
  ConnectionStatus,
  ConversationKind,
  NotificationType,
  PlanMatchAction,
  PlanMatchStatus,
  PlanVisibility,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { flags } from '../config/feature-flags.js';
import { rk } from '../utils/redis-keys.js';
import { redisClient } from '../lib/redis.js';
import { redisDelSafe, redisGetOrFallback, redisSetSafe } from '../utils/redis-safe.js';
import { emitNotification } from '../services/socketService.js';
import { matchCacheHits, matchCacheMisses } from '../metrics/index.js';

const visibilitySchema = z.object({
  planVisibility: z.enum(['private', 'matches_only', 'public_preview']).optional(),
  allowPlanMatching: z.boolean().optional(),
  redactedFields: z.array(z.string().min(1)).optional(),
});

const feedbackSchema = z.object({
  action: z.enum(['shown', 'clicked', 'dismissed', 'connected', 'useful_yes', 'useful_no']),
  rating: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(500).optional(),
});

type MatchCard = {
  targetUser: {
    id: string;
    fullName: string;
    avatarUrl: string | null;
    headline: string | null;
  };
  score: number;
  reasons: Prisma.JsonValue;
  matchedAt: Date;
  candidateId: string;
};

function isMatchingDisabled(res: Response): boolean {
  if (flags.MATCHING_ENABLED) {
    return false;
  }

  res.status(404).json({ error: 'Matching not enabled' });
  return true;
}

async function ensureAiThreadOwner(threadId: string, userId: string): Promise<boolean> {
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

  if (!participant) return false;
  if (participant.conversation.kind !== ConversationKind.AI) return false;
  return participant.conversation.createdBy === userId;
}

function normalizeRedactedFields(fields: string[] | undefined): string[] {
  const base = ['constraints', 'motivation'];
  const requested = (fields ?? [])
    .map((item) => item.trim())
    .filter(Boolean);

  return Array.from(new Set([...requested, ...base]));
}

function parsePlanVisibility(value: string | undefined): PlanVisibility | undefined {
  if (!value) return undefined;
  if (value === 'matches_only') return PlanVisibility.matches_only;
  if (value === 'public_preview') return PlanVisibility.public_preview;
  return PlanVisibility.private;
}

function parseFeedbackAction(value: string): PlanMatchAction {
  if (value === 'clicked') return PlanMatchAction.clicked;
  if (value === 'dismissed') return PlanMatchAction.dismissed;
  if (value === 'connected') return PlanMatchAction.connected;
  if (value === 'useful_yes') return PlanMatchAction.useful_yes;
  if (value === 'useful_no') return PlanMatchAction.useful_no;
  return PlanMatchAction.shown;
}

export async function updateMatchVisibility(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (isMatchingDisabled(res)) return;

  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = visibilitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const threadId = req.params.threadId;
  const isOwner = await ensureAiThreadOwner(threadId, req.user.id);
  if (!isOwner) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const redactedFields = normalizeRedactedFields(parsed.data.redactedFields);

  const updated = await prisma.threadAgentState.update({
    where: { threadId },
    data: {
      allowPlanMatching: parsed.data.allowPlanMatching,
      planVisibility: parsePlanVisibility(parsed.data.planVisibility),
      matchRedactionJson: {
        redactedFields,
        rulesVersion: 'v1',
      } as Prisma.InputJsonValue,
    },
  });

  await prisma.planProfile.updateMany({
    where: {
      threadId,
      userId: req.user.id,
    },
    data: {
      allowPlanMatching: updated.allowPlanMatching,
      planVisibility: updated.planVisibility,
      redactionsJson: {
        redactedFields,
        rulesVersion: 'v1',
      } as Prisma.InputJsonValue,
    },
  });

  if (flags.MATCHING_ENABLED) {
    const planJson = updated.planJson && typeof updated.planJson === 'object'
      ? (updated.planJson as Record<string, unknown>)
      : {};

    void redisClient
      .xAdd(rk('stream', 'plan_events'), '*', {
        type: 'plan.visibility_changed',
        threadId,
        userId: req.user.id,
        planHash: '',
        ts: String(Date.now()),
      })
      .catch((err) => {
        console.warn({ err, threadId }, 'Failed to emit visibility changed event');
      });

    if (Object.keys(planJson).length > 0) {
      // no-op: event payload intentionally minimal for visibility updates.
    }
  }

  await redisDelSafe(rk('cache', 'matches', threadId));

  res.json({
    threadId,
    allowPlanMatching: updated.allowPlanMatching,
    planVisibility: updated.planVisibility,
    redactedFields,
  });
}

export async function getMatches(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (isMatchingDisabled(res)) return;

  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threadId = req.params.threadId;
  const isOwner = await ensureAiThreadOwner(threadId, req.user.id);
  if (!isOwner) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const cacheKey = rk('cache', 'matches', threadId);

  const cards = await redisGetOrFallback<MatchCard[]>(
    cacheKey,
    async () => {
      const candidates = await prisma.planMatchCandidate.findMany({
        where: {
          threadId,
          sourceUserId: req.user!.id,
          status: PlanMatchStatus.suggested,
        },
        orderBy: { score: 'desc' },
        take: 20,
        include: {
          targetUser: {
            select: {
              id: true,
              fullName: true,
              avatarUrl: true,
              headline: true,
            },
          },
        },
      });

      const nextCards: MatchCard[] = candidates.map((candidate) => ({
        targetUser: candidate.targetUser,
        score: candidate.score,
        reasons: candidate.reasonsJson,
        matchedAt: candidate.createdAt,
        candidateId: candidate.id,
      }));

      await redisSetSafe(cacheKey, JSON.stringify(nextCards), flags.MATCH_CACHE_TTL_SEC);
      return nextCards;
    },
    {
      parseFn: (raw) => JSON.parse(raw) as MatchCard[],
      onHit: () => matchCacheHits.inc(),
      onMiss: () => matchCacheMisses.inc(),
    },
  );

  res.json({ matches: cards });
}

export async function dismissMatch(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (isMatchingDisabled(res)) return;

  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threadId = req.params.threadId;
  const targetUserId = req.params.targetUserId;

  const updated = await prisma.planMatchCandidate.updateMany({
    where: {
      threadId,
      sourceUserId: req.user.id,
      targetUserId,
      status: PlanMatchStatus.suggested,
    },
    data: {
      status: PlanMatchStatus.dismissed,
      dismissedAt: new Date(),
    },
  });

  if (updated.count === 0) {
    res.status(404).json({ error: 'Match candidate not found' });
    return;
  }

  const candidate = await prisma.planMatchCandidate.findFirst({
    where: {
      threadId,
      sourceUserId: req.user.id,
      targetUserId,
    },
    select: { id: true },
  });

  if (candidate) {
    await prisma.planMatchFeedback.create({
      data: {
        candidateId: candidate.id,
        userId: req.user.id,
        action: PlanMatchAction.dismissed,
      },
    });
  }

  await redisDelSafe(rk('cache', 'matches', threadId));
  res.json({ success: true });
}

export async function connectMatch(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (isMatchingDisabled(res)) return;

  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const threadId = req.params.threadId;
  const targetUserId = req.params.targetUserId;

  if (targetUserId === req.user.id) {
    res.status(400).json({ error: 'Cannot connect to yourself' });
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

  const connection = existing
    ? await prisma.connection.update({
        where: { id: existing.id },
        data: {
          requesterId: req.user.id,
          receiverId: targetUserId,
          status:
            existing.status === ConnectionStatus.accepted
              ? ConnectionStatus.accepted
              : ConnectionStatus.pending,
          respondedAt: existing.status === ConnectionStatus.accepted ? existing.respondedAt : null,
        },
      })
    : await prisma.connection.create({
        data: {
          requesterId: req.user.id,
          receiverId: targetUserId,
          status: ConnectionStatus.pending,
        },
      });

  if (connection.status === ConnectionStatus.pending) {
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
          source: 'plan_match',
          threadId,
        } as Prisma.InputJsonValue,
      },
    });

    emitNotification(targetUserId, notification);
  }

  await prisma.planMatchCandidate.updateMany({
    where: {
      threadId,
      sourceUserId: req.user.id,
      targetUserId,
    },
    data: {
      status: PlanMatchStatus.connected,
      connectedAt: new Date(),
    },
  });

  const candidate = await prisma.planMatchCandidate.findFirst({
    where: {
      threadId,
      sourceUserId: req.user.id,
      targetUserId,
    },
    select: { id: true },
  });

  if (candidate) {
    await prisma.planMatchFeedback.create({
      data: {
        candidateId: candidate.id,
        userId: req.user.id,
        action: PlanMatchAction.connected,
      },
    });
  }

  await redisDelSafe(rk('cache', 'matches', threadId));

  res.json({
    success: true,
    connectionRequestId: connection.id,
  });
}

export async function logMatchFeedback(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (isMatchingDisabled(res)) return;

  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const threadId = req.params.threadId;
  const candidateId = req.params.candidateId;

  const candidate = await prisma.planMatchCandidate.findFirst({
    where: {
      id: candidateId,
      threadId,
      sourceUserId: req.user.id,
    },
  });

  if (!candidate) {
    res.status(404).json({ error: 'Match candidate not found' });
    return;
  }

  await prisma.planMatchFeedback.create({
    data: {
      candidateId,
      userId: req.user.id,
      action: parseFeedbackAction(parsed.data.action),
      rating: parsed.data.rating,
      comment: parsed.data.comment,
    },
  });

  res.json({ success: true });
}
