import { Router } from 'express';
import {
  createAiThread,
  getAiThreadMessages,
  listAiThreads,
  postAiThreadMessage,
  streamAiChatFromBearerQuery,
  streamAiChatPost,
} from '../controllers/aiController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

router.get('/ai/threads', authenticateToken, listAiThreads);
router.post('/ai/threads', authenticateToken, createAiThread);
router.get('/ai/threads/:threadId/messages', authenticateToken, getAiThreadMessages);
router.post('/ai/threads/:threadId/messages', authenticateToken, postAiThreadMessage);

router.post('/ai/chat', authenticateToken, streamAiChatPost);
router.get('/ai/chat', streamAiChatFromBearerQuery);
router.get('/ai/chat/stream', streamAiChatFromBearerQuery);

export default router;
