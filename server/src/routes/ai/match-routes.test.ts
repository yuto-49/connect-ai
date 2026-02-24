import { test } from 'node:test';
import assert from 'node:assert/strict';
import router from './match-routes.js';

test('match routes exports an express router', () => {
  assert.ok(router);
  assert.equal(typeof (router as { use?: unknown }).use, 'function');
});
