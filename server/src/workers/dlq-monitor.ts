import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';
import { dlqDepth } from '../metrics/index.js';

export async function getDlqDepth(): Promise<number> {
  const dlqKey = rk('stream', 'match_jobs', 'dlq');

  try {
    const depth = await redisClient.xLen(dlqKey);
    dlqDepth.set(depth);
    return depth;
  } catch (error) {
    console.warn({ error, dlqKey }, 'Failed to read DLQ depth');
    return 0;
  }
}

export async function replayDlqBatch(batchSize = 100): Promise<number> {
  const dlqKey = rk('stream', 'match_jobs', 'dlq');
  const targetStream = rk('stream', 'match_jobs');

  const records = await redisClient.xRange(dlqKey, '-', '+', { COUNT: batchSize });
  if (records.length === 0) return 0;

  let replayed = 0;

  for (const record of records) {
    const payload = {
      ...record.message,
      replayedAt: String(Date.now()),
    };

    await redisClient.xAdd(targetStream, '*', payload);
    await redisClient.xDel(dlqKey, record.id);
    replayed += 1;
  }

  return replayed;
}

export async function startDlqMonitor(intervalMs = 30000): Promise<NodeJS.Timeout> {
  const timer = setInterval(() => {
    void getDlqDepth()
      .then((depth) => {
        console.log({ depth }, 'DLQ depth');
      })
      .catch((error) => {
        console.warn({ error }, 'DLQ monitor tick failed');
      });
  }, intervalMs);

  return timer;
}
