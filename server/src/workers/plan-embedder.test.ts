import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlanEmbedderWorker } from './plan-embedder.js';

test('buildPlanEmbedderWorker returns a worker instance', () => {
  const worker = buildPlanEmbedderWorker('test-consumer');
  assert.ok(worker);
});
