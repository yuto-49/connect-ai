import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorkers } from './index.js';

test('startWorkers function is exported', () => {
  assert.equal(typeof startWorkers, 'function');
});
