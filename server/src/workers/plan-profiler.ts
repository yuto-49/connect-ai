import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { flags } from '../config/feature-flags.js';
import { rk } from '../utils/redis-keys.js';
import { redisDelSafe, redisSetSafe } from '../utils/redis-safe.js';
import { canonicalizePlan } from '../matching/canonicalize.js';
import { extractFeatures } from '../matching/extract-features.js';
import type { StreamMessage } from './stream-consumer.js';
import { StreamConsumer } from './stream-consumer.js';
import { dedupeSkips, matchProfileLatency } from '../metrics/index.js';

function parseRedactedFields(value: Prisma.JsonValue | null): string[] {
  if (!value || typeof value !== 'object') {
    return ['constraints', 'motivation'];
  }

  const source = value as Record<string, unknown>;
  const redacted = source.redactedFields;
  const parsed = Array.isArray(redacted)
    ? redacted
        .map((field) => (typeof field === 'string' ? field.trim() : ''))
        .filter(Boolean)
    : [];

  return Array.from(new Set([...parsed, 'constraints', 'motivation']));
}

function asRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function parseLimit(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 50;
  return Math.min(parsed, 200);
}

async function handlePlanEvent(message: StreamMessage): Promise<void> {
  const startedAt = Date.now();

  if (!flags.MATCHING_ENABLED) {
    return;
  }

  const type = message.data.type;
  const threadId = message.data.threadId;
  const userId = message.data.userId;
  const incomingPlanHash = message.data.planHash;

  if (!threadId || !userId || !type) {
    return;
  }

  if (type === 'plan.visibility_changed') {
    await redisDelSafe(rk('cache', 'matches', threadId));
  }

  const dedupeKey = rk('dedupe', 'plan', threadId, incomingPlanHash || 'pending');
  const dedupeSet = await redisClient.set(dedupeKey, '1', { NX: true, EX: 1800 });
  if (!dedupeSet) {
    dedupeSkips.inc();
    return;
  }

  const lockKey = rk('lock', 'plan_profile', threadId);
  const lockSet = await redisClient.set(lockKey, String(process.pid), { NX: true, EX: 60 });
  if (!lockSet) {
    return;
  }

  try {
    const thread = await prisma.threadAgentState.findUnique({ where: { threadId } });
    if (!thread || !thread.planJson) return;
    if (!thread.allowPlanMatching) return;

    const redactedFields = parseRedactedFields(thread.matchRedactionJson);
    const canonical = canonicalizePlan(
      asRecord(thread.contextMap),
      asRecord(thread.planJson),
      redactedFields,
    );

    const features = extractFeatures(canonical.canonicalContextMap, canonical.canonicalPlanJson);

    await prisma.planProfile.upsert({
      where: { userId },
      create: {
        userId,
        threadId,
        intentCategory: features.intentCategory,
        timelineBucket: features.timelineBucket,
        skillGapSet: features.skillGaps as Prisma.InputJsonValue,
        commitmentBucket: features.commitmentBucket,
        phaseOverlap: features.phaseVector as Prisma.InputJsonValue,
        locationWeight: features.locationPrefWeight,
        planSummary: features.planSummary,
        planHash: canonical.planHash,
        allowPlanMatching: thread.allowPlanMatching,
        planVisibility: thread.planVisibility,
        featuresJson: features as unknown as Prisma.InputJsonValue,
        redactionsJson: {
          redactedFields,
          rulesVersion: 'v1',
        } as Prisma.InputJsonValue,
        lastProcessedAt: new Date(),
      },
      update: {
        threadId,
        intentCategory: features.intentCategory,
        timelineBucket: features.timelineBucket,
        skillGapSet: features.skillGaps as Prisma.InputJsonValue,
        commitmentBucket: features.commitmentBucket,
        phaseOverlap: features.phaseVector as Prisma.InputJsonValue,
        locationWeight: features.locationPrefWeight,
        planSummary: features.planSummary,
        planHash: canonical.planHash,
        allowPlanMatching: thread.allowPlanMatching,
        planVisibility: thread.planVisibility,
        featuresJson: features as unknown as Prisma.InputJsonValue,
        redactionsJson: {
          redactedFields,
          rulesVersion: 'v1',
        } as Prisma.InputJsonValue,
        lastProcessedAt: new Date(),
      },
    });

    await redisSetSafe(rk('cache', 'plan_profile', userId), JSON.stringify(features), 21600);

    await redisClient.xAdd(rk('stream', 'match_jobs'), '*', {
      jobType: 'match_rank',
      sourceUserId: userId,
      threadId,
      planHash: canonical.planHash,
      limit: String(parseLimit(message.data.limit)),
      ts: String(Date.now()),
    });
  } finally {
    matchProfileLatency.observe(Date.now() - startedAt);
    await redisDelSafe(lockKey);
  }
}

export function buildPlanProfilerWorker(consumerName = `plan-profiler-${process.pid}`): StreamConsumer {
  return new StreamConsumer({
    streamKey: rk('stream', 'plan_events'),
    groupName: 'cg:plan_profiler',
    consumerName,
    handler: handlePlanEvent,
    maxRetries: 5,
    retryBackoffMs: 1000,
    claimIdleMs: 60000,
    dlqStreamKey: rk('stream', 'match_jobs', 'dlq'),
  });
}

export async function startPlanProfilerWorker(): Promise<void> {
  const worker = buildPlanProfilerWorker();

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

if (process.argv[1]?.endsWith('plan-profiler.ts')) {
  startPlanProfilerWorker().catch((error) => {
    console.error('Plan profiler worker failed', error);
    process.exit(1);
  });
}
