import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { runReconciliationCycle } from './reconciliation.js';

test('reconciliation emits events for missing profiles', async () => {
  const originalFindMany = prisma.threadAgentState.findMany.bind(prisma.threadAgentState);
  const originalFindUnique = prisma.planProfile.findUnique.bind(prisma.planProfile);
  const originalXAdd = redisClient.xAdd.bind(redisClient);

  let emitted = 0;

  try {
    prisma.threadAgentState.findMany = (async () => [
      {
        threadId: 'thread-1',
        contextMap: { goal: 'Learn', timeline: '3 months' },
        planJson: { plan_title: 'Plan', phases: [{ phase_number: 1 }] },
        matchRedactionJson: { redactedFields: ['constraints'] },
        conversation: { createdBy: 'user-1' },
      },
    ]) as typeof prisma.threadAgentState.findMany;

    prisma.planProfile.findUnique = (async () => null) as typeof prisma.planProfile.findUnique;

    redisClient.xAdd = (async () => {
      emitted += 1;
      return '1-0';
    }) as typeof redisClient.xAdd;

    const count = await runReconciliationCycle();

    assert.equal(count, 1);
    assert.equal(emitted, 1);
  } finally {
    prisma.threadAgentState.findMany = originalFindMany;
    prisma.planProfile.findUnique = originalFindUnique;
    redisClient.xAdd = originalXAdd;
  }
});
