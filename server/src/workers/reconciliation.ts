import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';
import { canonicalizePlan } from '../matching/canonicalize.js';

function parseRedactedFields(value: unknown): string[] {
  if (!value || typeof value !== 'object') {
    return ['constraints', 'motivation'];
  }

  const source = value as Record<string, unknown>;
  const fields = source.redactedFields;
  if (!Array.isArray(fields)) {
    return ['constraints', 'motivation'];
  }

  const list = fields
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  return Array.from(new Set([...list, 'constraints', 'motivation']));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export async function runReconciliationCycle(): Promise<number> {
  const threads = await prisma.threadAgentState.findMany({
    where: {
      state: {
        in: ['PLAN_DELIVERED', 'PLAN_REVISION'],
      },
      allowPlanMatching: true,
    },
    select: {
      threadId: true,
      contextMap: true,
      planJson: true,
      matchRedactionJson: true,
      conversation: {
        select: {
          createdBy: true,
        },
      },
    },
  });

  let emitted = 0;

  for (const thread of threads) {
    if (!thread.planJson) continue;

    const redactedFields = parseRedactedFields(thread.matchRedactionJson);
    const canonical = canonicalizePlan(
      asRecord(thread.contextMap),
      asRecord(thread.planJson),
      redactedFields,
    );

    const existing = await prisma.planProfile.findUnique({
      where: { userId: thread.conversation.createdBy },
      select: { planHash: true },
    });

    if (existing?.planHash === canonical.planHash) {
      continue;
    }

    await redisClient.xAdd(rk('stream', 'plan_events'), '*', {
      type: 'plan.delivered',
      threadId: thread.threadId,
      userId: thread.conversation.createdBy,
      planHash: canonical.planHash,
      ts: String(Date.now()),
    });

    emitted += 1;
  }

  return emitted;
}

export async function startReconciliation(intervalMs = 15 * 60 * 1000): Promise<NodeJS.Timeout> {
  const timer = setInterval(() => {
    void runReconciliationCycle()
      .then((count) => {
        console.log({ emitted: count }, 'Reconciliation cycle completed');
      })
      .catch((error) => {
        console.warn({ error }, 'Reconciliation cycle failed');
      });
  }, intervalMs);

  return timer;
}
