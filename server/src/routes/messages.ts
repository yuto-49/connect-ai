import { Router } from 'express';
import {
  getConversationMessages,
  getNotifications,
  listConversations,
  markAllNotificationsRead,
  markConversationRead,
  sendMessage,
  startConversation,
} from '../controllers/messagesController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

router.get('/messages/conversations', authenticateToken, listConversations);
router.post('/messages/conversations', authenticateToken, startConversation);
router.get('/messages/:conversationId', authenticateToken, getConversationMessages);
router.post('/messages/:conversationId', authenticateToken, sendMessage);
router.post('/messages/:conversationId/read', authenticateToken, markConversationRead);

// Spec aliases for conversation-style endpoints
router.get('/conversations', authenticateToken, listConversations);
router.post('/conversations/dm', authenticateToken, startConversation);
router.get('/conversations/:conversationId/messages', authenticateToken, getConversationMessages);
router.post('/conversations/:conversationId/messages', authenticateToken, sendMessage);
router.post('/conversations/:conversationId/read', authenticateToken, markConversationRead);

router.get('/notifications', authenticateToken, getNotifications);
router.patch('/notifications/read', authenticateToken, markAllNotificationsRead);

export default router;
