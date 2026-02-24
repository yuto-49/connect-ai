import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';
import { StreamConsumer } from './stream-consumer.js';

type RedisSnapshot = {
  xGroupCreate: typeof redisClient.xGroupCreate;
  xReadGroup: typeof redisClient.xReadGroup;
  xAck: typeof redisClient.xAck;
  xAdd: typeof redisClient.xAdd;
  xAutoClaim: typeof redisClient.xAutoClaim;
  get: typeof redisClient.get;
  set: typeof redisClient.set;
  del: typeof redisClient.del;
};

function snapshotRedis(): RedisSnapshot {
  return {
    xGroupCreate: redisClient.xGroupCreate.bind(redisClient),
    xReadGroup: redisClient.xReadGroup.bind(redisClient),
    xAck: redisClient.xAck.bind(redisClient),
    xAdd: redisClient.xAdd.bind(redisClient),
    xAutoClaim: redisClient.xAutoClaim.bind(redisClient),
    get: redisClient.get.bind(redisClient),
    set: redisClient.set.bind(redisClient),
    del: redisClient.del.bind(redisClient),
  };
}

function restoreRedis(state: RedisSnapshot): void {
  redisClient.xGroupCreate = state.xGroupCreate;
  redisClient.xReadGroup = state.xReadGroup;
  redisClient.xAck = state.xAck;
  redisClient.xAdd = state.xAdd;
  redisClient.xAutoClaim = state.xAutoClaim;
  redisClient.get = state.get;
  redisClient.set = state.set;
  redisClient.del = state.del;
}

test('StreamConsumer processes and acks messages', async () => {
  const state = snapshotRedis();
  let acked = false;
  let readCount = 0;

  try {
    redisClient.xGroupCreate = (async () => 'OK') as typeof redisClient.xGroupCreate;
    redisClient.xReadGroup = (async () => {
      readCount += 1;
      if (readCount > 1) return [];
      return [
        {
          name: 's',
          messages: [{ id: '1-0', message: { type: 't' } }],
        },
      ];
    }) as typeof redisClient.xReadGroup;
    redisClient.xAck = (async () => {
      acked = true;
      return 1;
    }) as typeof redisClient.xAck;
    redisClient.xAutoClaim = (async () => ({ nextId: '0-0', messages: [] })) as typeof redisClient.xAutoClaim;
    redisClient.get = (async () => null) as typeof redisClient.get;
    redisClient.set = (async () => 'OK') as typeof redisClient.set;
    redisClient.del = (async () => 1) as typeof redisClient.del;

    const consumer = new StreamConsumer({
      streamKey: 's',
      groupName: 'g',
      consumerName: 'c',
      handler: async () => {
        await consumer.stop();
      },
    });

    await consumer.start();
    assert.equal(acked, true);
  } finally {
    restoreRedis(state);
  }
});

test('StreamConsumer moves failed message to DLQ after max retries', async () => {
  const state = snapshotRedis();
  let dlqCalled = false;
  let acked = false;
  let readCount = 0;

  try {
    redisClient.xGroupCreate = (async () => 'OK') as typeof redisClient.xGroupCreate;
    redisClient.xReadGroup = (async () => {
      readCount += 1;
      if (readCount > 1) return [];
      return [
        {
          name: 's',
          messages: [{ id: '1-1', message: { type: 't' } }],
        },
      ];
    }) as typeof redisClient.xReadGroup;
    redisClient.xAck = (async () => {
      acked = true;
      return 1;
    }) as typeof redisClient.xAck;
    redisClient.xAutoClaim = (async () => ({ nextId: '0-0', messages: [] })) as typeof redisClient.xAutoClaim;
    redisClient.get = (async () => null) as typeof redisClient.get;
    redisClient.set = (async () => 'OK') as typeof redisClient.set;
    redisClient.del = (async () => 1) as typeof redisClient.del;
    redisClient.xAdd = (async (stream: string) => {
      if (stream === 'dlq') dlqCalled = true;
      return '2-0';
    }) as typeof redisClient.xAdd;

    const consumer = new StreamConsumer({
      streamKey: 's',
      groupName: 'g',
      consumerName: 'c',
      handler: async () => {
        throw new Error('boom');
      },
      maxRetries: 1,
      dlqStreamKey: 'dlq',
    });

    const stopTimer = setTimeout(() => {
      void consumer.stop();
    }, 30);

    await consumer.start();
    clearTimeout(stopTimer);

    assert.equal(dlqCalled, true);
    assert.equal(acked, true);
  } finally {
    restoreRedis(state);
  }
});
