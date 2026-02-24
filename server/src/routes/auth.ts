import { Router } from 'express';
import {
  googleCallback,
  googleStart,
  login,
  logout,
  me,
  refresh,
  register,
} from '../controllers/authController.js';
import { authenticateToken } from '../middleware/auth.js';
import { authRateLimit } from '../middleware/rate-limit.js';
import { flags } from '../config/feature-flags.js';

const router = Router();

router.post('/auth/register', authRateLimit(flags.AUTH_RATE_LIMIT_PER_MIN), register);
router.post('/auth/login', authRateLimit(flags.AUTH_RATE_LIMIT_PER_MIN), login);
router.post('/auth/refresh', refresh);
router.post('/auth/logout', authenticateToken, logout);
router.get('/auth/google/start', googleStart);
router.get('/auth/google/callback', googleCallback);
router.get('/auth/me', authenticateToken, me);

export default router;
