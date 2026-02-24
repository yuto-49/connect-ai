import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';

const STREAM_KEYS = {
  planEvents: rk('stream', 'plan_events'),
  matchJobs: rk('stream', 'match_jobs'),
  matchDlq: rk('stream', 'match_jobs', 'dlq'),
} as const;

const GROUPS: Array<{ stream: string; group: string }> = [
  { stream: STREAM_KEYS.planEvents, group: 'cg:plan_profiler' },
  { stream: STREAM_KEYS.planEvents, group: 'cg:plan_embedder' },
  { stream: STREAM_KEYS.matchJobs, group: 'cg:match_ranker' },
];

async function createStream(stream: string): Promise<void> {
  try {
    const id = await redisClient.xAdd(stream, '*', {
      type: 'bootstrap',
      ts: String(Date.now()),
    });
    await redisClient.xDel(stream, id);
    console.log({ stream }, 'Stream ensured');
  } catch (error) {
    console.warn({ error, stream }, 'Failed to ensure stream');
  }
}

async function createGroup(stream: string, group: string): Promise<void> {
  try {
    await redisClient.xGroupCreate(stream, group, '0', { MKSTREAM: true });
    console.log({ stream, group }, 'Consumer group created');
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('BUSYGROUP')) {
      console.log({ stream, group }, 'Consumer group already exists');
      return;
    }

    console.warn({ error, stream, group }, 'Failed creating consumer group');
  }
}

export async function setupStreams(): Promise<void> {
  await createStream(STREAM_KEYS.planEvents);
  await createStream(STREAM_KEYS.matchJobs);
  await createStream(STREAM_KEYS.matchDlq);

  for (const group of GROUPS) {
    await createGroup(group.stream, group.group);
  }
}

if (process.argv[1]?.endsWith('setup-streams.ts')) {
  setupStreams()
    .then(() => {
      console.log('Stream setup completed');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Stream setup failed', error);
      process.exit(1);
    });
}
