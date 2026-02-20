import { Router } from 'express';
import {
  addComment,
  createPost,
  deletePost,
  getComments,
  getPostById,
  getPosts,
  toggleLike,
  updatePost,
} from '../controllers/postsController.js';
import { authenticateToken } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';

const router = Router();

router.get('/feed', authenticateToken, getPosts);
router.get('/posts', authenticateToken, getPosts);
router.post('/posts', authenticateToken, upload.single('image'), createPost);
router.get('/posts/:id', authenticateToken, getPostById);
router.patch('/posts/:id', authenticateToken, upload.single('image'), updatePost);
router.delete('/posts/:id', authenticateToken, deletePost);
router.post('/posts/:id/like', authenticateToken, toggleLike);
router.post('/posts/:id/comments', authenticateToken, addComment);
router.get('/posts/:id/comments', authenticateToken, getComments);

export default router;
