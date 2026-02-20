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

const router = Router();

router.post('/auth/register', register);
router.post('/auth/login', login);
router.post('/auth/refresh', refresh);
router.post('/auth/logout', authenticateToken, logout);
router.get('/auth/google/start', googleStart);
router.get('/auth/google/callback', googleCallback);
router.get('/auth/me', authenticateToken, me);

export default router;
