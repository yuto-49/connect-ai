import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisClient } from '../lib/redis.js';
import { authRateLimit, aiRateLimit } from './rate-limit.js';
import type { AuthenticatedRequest } from './auth.js';

type MockResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  setHeader: (name: string, value: string) => void;
  status: (code: number) => MockResponse;
  json: (payload: unknown) => void;
};

function createResponse(): MockResponse {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
    },
  };
}

function createRequest(overrides: Partial<AuthenticatedRequest>): AuthenticatedRequest {
  return {
    headers: {},
    ip: '127.0.0.1',
    ...overrides,
  } as AuthenticatedRequest;
}

test('authRateLimit returns 429 after limit exceeded', async () => {
  const originalIncr = redisClient.incr.bind(redisClient);
  const originalExpire = redisClient.expire.bind(redisClient);

  let count = 0;

  redisClient.incr = (async () => {
    count += 1;
    return count;
  }) as typeof redisClient.incr;

  redisClient.expire = (async () => true) as typeof redisClient.expire;

  const middleware = authRateLimit(10);

  try {
    for (let i = 0; i < 10; i += 1) {
      const req = createRequest({});
      const res = createResponse();
      let nextCalled = false;
      await middleware(req, res as never, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
    }

    const req = createRequest({});
    const res = createResponse();
    await middleware(req, res as never, () => {
      throw new Error('should not call next');
    });

    assert.equal(res.statusCode, 429);
    assert.equal(res.headers['Retry-After'], '60');
  } finally {
    redisClient.incr = originalIncr;
    redisClient.expire = originalExpire;
  }
});

test('aiRateLimit scopes counters by user id', async () => {
  const originalIncr = redisClient.incr.bind(redisClient);
  const originalExpire = redisClient.expire.bind(redisClient);

  const counters = new Map<string, number>();

  redisClient.incr = (async (key: string) => {
    const next = (counters.get(key) ?? 0) + 1;
    counters.set(key, next);
    return next;
  }) as typeof redisClient.incr;

  redisClient.expire = (async () => true) as typeof redisClient.expire;

  const middleware = aiRateLimit(1);

  try {
    const reqA = createRequest({ user: { id: 'user-a', email: 'a@test.dev' } });
    const resA = createResponse();
    let nextA = false;
    await middleware(reqA, resA as never, () => {
      nextA = true;
    });
    assert.equal(nextA, true);

    const reqB = createRequest({ user: { id: 'user-b', email: 'b@test.dev' } });
    const resB = createResponse();
    let nextB = false;
    await middleware(reqB, resB as never, () => {
      nextB = true;
    });
    assert.equal(nextB, true);

    const reqA2 = createRequest({ user: { id: 'user-a', email: 'a@test.dev' } });
    const resA2 = createResponse();
    await middleware(reqA2, resA2 as never, () => {
      throw new Error('should not call next');
    });
    assert.equal(resA2.statusCode, 429);
  } finally {
    redisClient.incr = originalIncr;
    redisClient.expire = originalExpire;
  }
});
