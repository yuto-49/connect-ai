import type { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';

type TokenPayload = {
  sub: string;
  email: string;
};

let ioRef: Server | null = null;
const localSocketsByUser = new Map<string, Set<string>>();

function getPresenceKey(userId: string): string {
  return rk('presence', userId);
}

function extractSocketToken(socket: Socket): string | null {
  const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
  if (authToken) return authToken;

  const queryToken = typeof socket.handshake.query?.token === 'string' ? socket.handshake.query.token : null;
  if (queryToken) return queryToken;

  const headerAuth = socket.handshake.headers.authorization;
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice('Bearer '.length);
  }

  return null;
}

function verifySocketToken(token: string): TokenPayload {
  const secret = process.env.JWT_SECRET ?? 'dev-secret';
  return jwt.verify(token, secret) as TokenPayload;
}

async function setUserOnline(userId: string): Promise<void> {
  await redisClient.set(getPresenceKey(userId), '1', { EX: 120 });
}

async function setUserOffline(userId: string): Promise<void> {
  await redisClient.del(getPresenceKey(userId));
}

export async function isUserOnline(userId: string): Promise<boolean> {
  const value = await redisClient.get(getPresenceKey(userId));
  return value === '1';
}

export function initializeSocketService(io: Server): void {
  ioRef = io;

  io.use((socket, next) => {
    const token = extractSocketToken(socket);
    if (!token) {
      next(new Error('Authentication token missing'));
      return;
    }

    try {
      const payload = verifySocketToken(token);
      socket.data.userId = payload.sub;
      socket.data.email = payload.email;
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string;

    if (!localSocketsByUser.has(userId)) {
      localSocketsByUser.set(userId, new Set());
    }
    localSocketsByUser.get(userId)?.add(socket.id);

    socket.join(`user:${userId}`);

    await setUserOnline(userId).catch((error) => {
      console.error('Failed to set online presence:', error);
    });

    io.emit('presence:update', { userId, online: true });

    socket.on('conversation:join', (conversationId: string) => {
      if (conversationId) {
        socket.join(`conversation:${conversationId}`);
      }
    });

    socket.on('presence:ping', async () => {
      await setUserOnline(userId).catch((error) => {
        console.error('Failed to refresh presence:', error);
      });
    });

    socket.on('disconnect', async () => {
      const sockets = localSocketsByUser.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          localSocketsByUser.delete(userId);
          await setUserOffline(userId).catch((error) => {
            console.error('Failed to clear presence:', error);
          });
          io.emit('presence:update', { userId, online: false });
        }
      }
    });
  });
}

export function emitDMMessage(conversationId: string, payload: unknown): void {
  if (!ioRef) return;
  ioRef.to(`conversation:${conversationId}`).emit('dm:message', payload);
}

export function emitNotification(userId: string, payload: unknown): void {
  if (!ioRef) return;
  ioRef.to(`user:${userId}`).emit('notification:new', payload);
}
