import { Router } from 'express';
import {
  acceptConnectionRequest,
  discoverUsers,
  getConnections,
  getAvatarUploadPresign,
  getNavigationMap,
  getUserProfile,
  rejectConnectionRequest,
  resolveNavigationNode,
  saveNavigationLayout,
  sendConnectionRequest,
  updateMyProfile,
  uploadMyAvatar,
} from '../controllers/usersController.js';
import { authenticateToken } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = Router();

router.get('/network/discover', authenticateToken, discoverUsers);

router.get('/users/me', authenticateToken, getUserProfile);
router.patch('/users/me', authenticateToken, updateMyProfile);
router.post('/users/me/avatar/presign', authenticateToken, getAvatarUploadPresign);
router.post('/users/me/avatar', authenticateToken, upload.single('avatar'), uploadMyAvatar);
router.get('/users/:userId/connections', authenticateToken, getConnections);
router.get('/users/:userId', authenticateToken, getUserProfile);

router.post('/connections/:userId/request', authenticateToken, sendConnectionRequest);
router.post('/connections/:requestId/accept', authenticateToken, acceptConnectionRequest);
router.post('/connections/:requestId/reject', authenticateToken, rejectConnectionRequest);

router.get('/navigation/map', authenticateToken, getNavigationMap);
router.put('/navigation/map/layout', authenticateToken, saveNavigationLayout);
router.get('/navigation/map/node/:nodeId', authenticateToken, resolveNavigationNode);

export default router;
