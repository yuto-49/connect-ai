import { flags } from '../config/feature-flags.js';
import type { StreamMessage } from './stream-consumer.js';
import { StreamConsumer } from './stream-consumer.js';
import { rk } from '../utils/redis-keys.js';

async function handleEmbeddingJob(_message: StreamMessage): Promise<void> {
  if (!flags.MATCH_EMBEDDING_ENABLED) {
    return;
  }

  // Embedding worker is intentionally deferred behind feature flag.
}

export function buildPlanEmbedderWorker(consumerName = `plan-embedder-${process.pid}`): StreamConsumer {
  return new StreamConsumer({
    streamKey: rk('stream', 'plan_events'),
    groupName: 'cg:plan_embedder',
    consumerName,
    handler: handleEmbeddingJob,
    maxRetries: 5,
    retryBackoffMs: 1000,
    claimIdleMs: 60000,
    dlqStreamKey: rk('stream', 'match_jobs', 'dlq'),
  });
}
