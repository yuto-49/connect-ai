import { Router } from 'express';
import {
  createAiThread,
  getAiThreadState,
  getAiThreadMessages,
  listAiThreads,
  postAiThreadMessage,
  reviseAiThreadPlan,
  streamAiChatFromBearerQuery,
  streamAiThreadFromBearerQuery,
  streamAiThreadPost,
  streamAiChatPost,
} from '../controllers/aiController.js';
import { authenticateToken } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { flags } from '../config/feature-flags.js';
import matchRoutes from './ai/match-routes.js';

const router = Router();

router.get('/ai/threads', authenticateToken, listAiThreads);
router.post('/ai/threads', authenticateToken, createAiThread);
router.get('/ai/threads/:threadId/messages', authenticateToken, getAiThreadMessages);
router.post(
  '/ai/threads/:threadId/messages',
  authenticateToken,
  aiRateLimit(flags.AI_RATE_LIMIT_PER_MIN),
  postAiThreadMessage,
);
router.get('/ai/threads/:threadId/state', authenticateToken, getAiThreadState);
router.post('/ai/threads/:threadId/plan/revise', authenticateToken, reviseAiThreadPlan);
router.post('/ai/threads/:threadId/stream', authenticateToken, streamAiThreadPost);
router.get('/ai/threads/:threadId/stream', streamAiThreadFromBearerQuery);

router.post('/ai/chat', authenticateToken, aiRateLimit(flags.AI_RATE_LIMIT_PER_MIN), streamAiChatPost);
router.get('/ai/chat', streamAiChatFromBearerQuery);
router.get('/ai/chat/stream', streamAiChatFromBearerQuery);

router.use(matchRoutes);

export default router;
