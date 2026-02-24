import { test } from 'node:test';
import assert from 'node:assert/strict';

test('rk prefixes keys with environment and namespace', async () => {
  process.env.NODE_ENV = 'test';

  const mod = await import(`./redis-keys.js?env=${Date.now()}`);
  const key = mod.rk('cache', 'matches', 'thr_123');

  assert.equal(key, 'connectai:test:cache:matches:thr_123');
});
