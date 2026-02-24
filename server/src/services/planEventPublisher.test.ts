import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';

test('emitPlanEvent writes to plan stream asynchronously when enabled', async () => {
  process.env.MATCHING_ENABLED = 'true';
  const mod = await import(`./planEventPublisher.js?enabled=${Date.now()}`);

  const originalXAdd = redisClient.xAdd.bind(redisClient);
  let called = false;

  redisClient.xAdd = (async (_stream: string, _id: string, payload: Record<string, string>) => {
    called = payload.type === 'plan.delivered';
    return '1-0';
  }) as typeof redisClient.xAdd;

  try {
    mod.emitPlanEvent({
      type: 'plan.delivered',
      threadId: 'thread-1',
      userId: 'user-1',
      contextMap: { goal: 'Learn', timeline: '3 months' },
      planJson: { plan_title: 'Plan', phases: [{ phase_number: 1 }] },
      redactedFields: ['constraints'],
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(called, true);
  } finally {
    redisClient.xAdd = originalXAdd;
  }
});
