import { test } from 'node:test';
import assert from 'node:assert/strict';

test('feature flags parse environment values', async () => {
  process.env.MATCHING_ENABLED = 'true';
  process.env.MATCH_EMBEDDING_ENABLED = 'false';
  process.env.AI_RATE_LIMIT_PER_MIN = '7';
  process.env.AUTH_RATE_LIMIT_PER_MIN = '13';
  process.env.MATCH_CACHE_TTL_SEC = '1234';

  const mod = await import(`./feature-flags.js?case=${Date.now()}`);

  assert.equal(mod.flags.MATCHING_ENABLED, true);
  assert.equal(mod.flags.MATCH_EMBEDDING_ENABLED, false);
  assert.equal(mod.flags.AI_RATE_LIMIT_PER_MIN, 7);
  assert.equal(mod.flags.AUTH_RATE_LIMIT_PER_MIN, 13);
  assert.equal(mod.flags.MATCH_CACHE_TTL_SEC, 1234);
});
