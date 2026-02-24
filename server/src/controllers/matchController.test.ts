import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthenticatedRequest } from '../middleware/auth.js';

type MockResponse = {
  statusCode: number;
  body: unknown;
  status: (code: number) => MockResponse;
  json: (payload: unknown) => void;
};

function createResponse(): MockResponse {
  return {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
    },
  };
}

test('updateMatchVisibility returns 404 when matching feature is disabled', async () => {
  process.env.MATCHING_ENABLED = 'false';

  const mod = await import(`./matchController.js?disabled=${Date.now()}`);

  const req = {
    user: { id: 'user-1', email: 'u@test.dev' },
    params: { threadId: 'thread-1' },
    body: {},
  } as unknown as AuthenticatedRequest;

  const res = createResponse();

  await mod.updateMatchVisibility(req, res as never);

  assert.equal(res.statusCode, 404);
});
