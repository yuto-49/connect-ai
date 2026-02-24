import { PlanMatchStatus, PlanVisibility, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { flags } from '../config/feature-flags.js';
import { rk } from '../utils/redis-keys.js';
import { redisDelSafe, redisSetSafe } from '../utils/redis-safe.js';
import type { PlanFeatures } from '../matching/extract-features.js';
import { computeStructuredSimilarity } from '../matching/scoring.js';
import type { StreamMessage } from './stream-consumer.js';
import { StreamConsumer } from './stream-consumer.js';
import { dedupeSkips, matchRankLatency } from '../metrics/index.js';

type RankedCandidate = {
  targetUserId: string;
  score: number;
  reasons: Record<string, unknown>;
};

function parseLimit(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 50;
  return Math.min(parsed, 200);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
    .filter(Boolean);
}

function asBooleanArray(value: unknown): boolean[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => Boolean(item));
}

function planProfileToFeatures(profile: {
  intentCategory: string;
  timelineBucket: string;
  commitmentBucket: string;
  skillGapSet: Prisma.JsonValue;
  phaseOverlap: Prisma.JsonValue;
  locationWeight: number | null;
  planSummary: string;
  featuresJson: Prisma.JsonValue | null;
}): PlanFeatures {
  if (profile.featuresJson && typeof profile.featuresJson === 'object' && !Array.isArray(profile.featuresJson)) {
    const source = profile.featuresJson as Record<string, unknown>;

    return {
      intentCategory: typeof source.intentCategory === 'string' ? source.intentCategory : profile.intentCategory,
      timelineBucket: typeof source.timelineBucket === 'string' ? source.timelineBucket : profile.timelineBucket,
      skillGaps: asStringArray(source.skillGaps),
      commitmentBucket:
        typeof source.commitmentBucket === 'string' ? source.commitmentBucket : profile.commitmentBucket,
      phaseVector: asBooleanArray(source.phaseVector),
      locationPrefWeight:
        typeof source.locationPrefWeight === 'number' ? source.locationPrefWeight : profile.locationWeight,
      planSummary: typeof source.planSummary === 'string' ? source.planSummary : profile.planSummary,
    };
  }

  return {
    intentCategory: profile.intentCategory,
    timelineBucket: profile.timelineBucket,
    skillGaps: asStringArray(profile.skillGapSet),
    commitmentBucket: profile.commitmentBucket,
    phaseVector: asBooleanArray(profile.phaseOverlap),
    locationPrefWeight: profile.locationWeight,
    planSummary: profile.planSummary,
  };
}

function buildMatchCards(candidates: Array<{
  id: string;
  score: number;
  reasonsJson: Prisma.JsonValue;
  createdAt: Date;
  targetUser: { id: string; fullName: string; avatarUrl: string | null; headline: string | null };
}>): Record<string, unknown>[] {
  return candidates.map((candidate) => ({
    candidateId: candidate.id,
    score: candidate.score,
    reasons: candidate.reasonsJson,
    matchedAt: candidate.createdAt,
    targetUser: candidate.targetUser,
  }));
}

async function handleMatchRankJob(message: StreamMessage): Promise<void> {
  const startedAt = Date.now();

  if (!flags.MATCHING_ENABLED) return;

  if (message.data.jobType !== 'match_rank') return;

  const sourceUserId = message.data.sourceUserId;
  const threadId = message.data.threadId;
  const planHash = message.data.planHash;
  const limit = parseLimit(message.data.limit);

  if (!sourceUserId || !threadId || !planHash) return;

  const dedupeKey = rk('dedupe', 'match', sourceUserId, planHash);
  const dedupeSet = await redisClient.set(dedupeKey, '1', { NX: true, EX: 1800 });
  if (!dedupeSet) {
    dedupeSkips.inc();
    return;
  }

  const lockKey = rk('lock', 'match_rank', sourceUserId);
  const locked = await redisClient.set(lockKey, String(process.pid), { NX: true, EX: 60 });
  if (!locked) {
    return;
  }

  try {
    const sourceProfile = await prisma.planProfile.findUnique({
      where: { userId: sourceUserId },
      select: {
        userId: true,
        intentCategory: true,
        timelineBucket: true,
        commitmentBucket: true,
        skillGapSet: true,
        phaseOverlap: true,
        locationWeight: true,
        planSummary: true,
        featuresJson: true,
        allowPlanMatching: true,
      },
    });

    if (!sourceProfile || !sourceProfile.allowPlanMatching) {
      return;
    }

    const sourceFeatures = planProfileToFeatures(sourceProfile);

    const targetProfiles = await prisma.planProfile.findMany({
      where: {
        allowPlanMatching: true,
        userId: { not: sourceUserId },
        planVisibility: { in: [PlanVisibility.matches_only, PlanVisibility.public_preview] },
      },
      select: {
        userId: true,
        intentCategory: true,
        timelineBucket: true,
        commitmentBucket: true,
        skillGapSet: true,
        phaseOverlap: true,
        locationWeight: true,
        planSummary: true,
        featuresJson: true,
      },
      take: 200,
    });

    const ranked: RankedCandidate[] = [];

    for (const target of targetProfiles) {
      const targetFeatures = planProfileToFeatures(target);
      const similarity = computeStructuredSimilarity(sourceFeatures, targetFeatures);
      ranked.push({
        targetUserId: target.userId,
        score: similarity.score,
        reasons: similarity.reasons,
      });
    }

    ranked.sort((a, b) => b.score - a.score);
    const top = ranked.slice(0, limit);

    for (const candidate of top) {
      await prisma.planMatchCandidate.upsert({
        where: {
          sourceUserId_targetUserId_threadId: {
            sourceUserId,
            targetUserId: candidate.targetUserId,
            threadId,
          },
        },
        create: {
          sourceUserId,
          targetUserId: candidate.targetUserId,
          threadId,
          score: candidate.score,
          reasonsJson: candidate.reasons as Prisma.InputJsonValue,
          status: PlanMatchStatus.suggested,
        },
        update: {
          score: candidate.score,
          reasonsJson: candidate.reasons as Prisma.InputJsonValue,
          status: PlanMatchStatus.suggested,
        },
      });
    }

    const persisted = await prisma.planMatchCandidate.findMany({
      where: {
        sourceUserId,
        threadId,
        status: PlanMatchStatus.suggested,
      },
      orderBy: { score: 'desc' },
      take: limit,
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

    const cards = buildMatchCards(persisted);
    await redisSetSafe(rk('cache', 'matches', threadId), JSON.stringify(cards), flags.MATCH_CACHE_TTL_SEC);
  } finally {
    matchRankLatency.observe(Date.now() - startedAt);
    await redisDelSafe(lockKey);
  }
}

export function buildMatchRankerWorker(consumerName = `match-ranker-${process.pid}`): StreamConsumer {
  return new StreamConsumer({
    streamKey: rk('stream', 'match_jobs'),
    groupName: 'cg:match_ranker',
    consumerName,
    handler: handleMatchRankJob,
    maxRetries: 5,
    retryBackoffMs: 1000,
    claimIdleMs: 60000,
    dlqStreamKey: rk('stream', 'match_jobs', 'dlq'),
  });
}

export async function startMatchRankerWorker(): Promise<void> {
  const worker = buildMatchRankerWorker();

  const shutdown = async () => {
    await worker.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown();
  });

  process.once('SIGTERM', () => {
    void shutdown();
  });

  await worker.start();
}

if (process.argv[1]?.endsWith('match-ranker.ts')) {
  startMatchRankerWorker().catch((error) => {
    console.error('Match ranker worker failed', error);
    process.exit(1);
  });
}
