import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlanProfilerWorker } from './plan-profiler.js';

test('buildPlanProfilerWorker returns a worker instance', () => {
  const worker = buildPlanProfilerWorker('test-consumer');
  assert.ok(worker);
});
