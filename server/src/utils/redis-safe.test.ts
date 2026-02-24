import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';
import { redisGetOrFallback, redisSetSafe } from './redis-safe.js';

type RedisMethodState = {
  get: typeof redisClient.get;
  set: typeof redisClient.set;
};

function snapshotMethods(): RedisMethodState {
  return {
    get: redisClient.get.bind(redisClient),
    set: redisClient.set.bind(redisClient),
  };
}

function restoreMethods(state: RedisMethodState): void {
  redisClient.get = state.get;
  redisClient.set = state.set;
}

test('redisGetOrFallback returns cached value when available', async () => {
  const state = snapshotMethods();
  try {
    redisClient.get = (async () => '{"ok":true}') as typeof redisClient.get;

    let fallbackCalled = false;
    const result = await redisGetOrFallback('k', async () => {
      fallbackCalled = true;
      return { ok: false };
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(fallbackCalled, false);
  } finally {
    restoreMethods(state);
  }
});

test('redisGetOrFallback falls back when read throws', async () => {
  const state = snapshotMethods();
  try {
    redisClient.get = (async () => {
      throw new Error('redis down');
    }) as typeof redisClient.get;

    const result = await redisGetOrFallback('k', async () => ({ ok: 'db' }));
    assert.deepEqual(result, { ok: 'db' });
  } finally {
    restoreMethods(state);
  }
});

test('redisSetSafe never throws on redis errors', async () => {
  const state = snapshotMethods();
  try {
    redisClient.set = (async () => {
      throw new Error('redis down');
    }) as typeof redisClient.set;

    await redisSetSafe('k', 'v', 60);
  } finally {
    restoreMethods(state);
  }
});
