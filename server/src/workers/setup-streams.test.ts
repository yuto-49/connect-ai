import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';
import { setupStreams } from './setup-streams.js';

test('setupStreams creates streams and groups idempotently', async () => {
  const originalXAdd = redisClient.xAdd.bind(redisClient);
  const originalXDel = redisClient.xDel.bind(redisClient);
  const originalXGroupCreate = redisClient.xGroupCreate.bind(redisClient);

  let added = 0;
  let groups = 0;

  try {
    redisClient.xAdd = (async () => {
      added += 1;
      return `${added}-0`;
    }) as typeof redisClient.xAdd;
    redisClient.xDel = (async () => 1) as typeof redisClient.xDel;
    redisClient.xGroupCreate = (async () => {
      groups += 1;
      return 'OK';
    }) as typeof redisClient.xGroupCreate;

    await setupStreams();

    assert.equal(added, 3);
    assert.equal(groups, 3);
  } finally {
    redisClient.xAdd = originalXAdd;
    redisClient.xDel = originalXDel;
    redisClient.xGroupCreate = originalXGroupCreate;
  }
});
