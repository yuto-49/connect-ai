import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';
import { getDlqDepth, replayDlqBatch } from './dlq-monitor.js';

test('getDlqDepth returns stream length', async () => {
  const originalXLen = redisClient.xLen.bind(redisClient);
  try {
    redisClient.xLen = (async () => 7) as typeof redisClient.xLen;
    const depth = await getDlqDepth();
    assert.equal(depth, 7);
  } finally {
    redisClient.xLen = originalXLen;
  }
});

test('replayDlqBatch requeues and deletes messages', async () => {
  const originalXRange = redisClient.xRange.bind(redisClient);
  const originalXAdd = redisClient.xAdd.bind(redisClient);
  const originalXDel = redisClient.xDel.bind(redisClient);

  let added = 0;
  let deleted = 0;

  try {
    redisClient.xRange = (async () => [
      { id: '1-0', message: { jobType: 'match_rank' } },
      { id: '2-0', message: { jobType: 'match_rank' } },
    ]) as typeof redisClient.xRange;
    redisClient.xAdd = (async () => {
      added += 1;
      return '3-0';
    }) as typeof redisClient.xAdd;
    redisClient.xDel = (async () => {
      deleted += 1;
      return 1;
    }) as typeof redisClient.xDel;

    const replayed = await replayDlqBatch(10);

    assert.equal(replayed, 2);
    assert.equal(added, 2);
    assert.equal(deleted, 2);
  } finally {
    redisClient.xRange = originalXRange;
    redisClient.xAdd = originalXAdd;
    redisClient.xDel = originalXDel;
  }
});
