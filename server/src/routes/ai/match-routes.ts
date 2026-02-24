import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import {
  connectMatch,
  dismissMatch,
  getMatches,
  logMatchFeedback,
  updateMatchVisibility,
} from '../../controllers/matchController.js';

const router = Router();

router.get('/ai/threads/:threadId/matches', authenticateToken, getMatches);
router.post('/ai/threads/:threadId/matches/:targetUserId/dismiss', authenticateToken, dismissMatch);
router.post('/ai/threads/:threadId/matches/:targetUserId/connect', authenticateToken, connectMatch);
router.patch('/ai/threads/:threadId/match-visibility', authenticateToken, updateMatchVisibility);
router.post('/ai/threads/:threadId/matches/:candidateId/feedback', authenticateToken, logMatchFeedback);

export default router;
