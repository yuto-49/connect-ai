import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatchRankerWorker } from './match-ranker.js';

test('buildMatchRankerWorker returns a worker instance', () => {
  const worker = buildMatchRankerWorker('test-consumer');
  assert.ok(worker);
});
