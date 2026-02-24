import {
  Registry,
  Counter,
  Histogram,
  Gauge,
  collectDefaultMetrics,
} from 'prom-client';

export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

export const matchProfileLatency = new Histogram({
  name: 'match_profile_latency_ms',
  help: 'Latency for plan profiling worker execution in milliseconds',
  buckets: [50, 100, 500, 1000, 5000],
  registers: [metricsRegistry],
});

export const matchRankLatency = new Histogram({
  name: 'match_rank_latency_ms',
  help: 'Latency for match ranking worker execution in milliseconds',
  buckets: [100, 500, 1000, 5000, 10000],
  registers: [metricsRegistry],
});

export const matchCacheHits = new Counter({
  name: 'match_cache_hits_total',
  help: 'Total cache hits for match card reads',
  registers: [metricsRegistry],
});

export const matchCacheMisses = new Counter({
  name: 'match_cache_misses_total',
  help: 'Total cache misses for match card reads',
  registers: [metricsRegistry],
});

export const streamPending = new Gauge({
  name: 'stream_pending_count',
  help: 'Pending stream messages by consumer group',
  labelNames: ['group'],
  registers: [metricsRegistry],
});

export const dlqDepth = new Gauge({
  name: 'dlq_depth',
  help: 'Dead-letter queue stream depth',
  registers: [metricsRegistry],
});

export const dedupeSkips = new Counter({
  name: 'dedupe_skips_total',
  help: 'Number of events skipped due to dedupe checks',
  registers: [metricsRegistry],
});
