import type { NextFunction, Response } from 'express';
import { redisClient } from '../lib/redis.js';
import type { AuthenticatedRequest } from './auth.js';
import { rk } from '../utils/redis-keys.js';

function getClientIp(req: AuthenticatedRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]?.trim() || req.ip;
  }

  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0] ?? req.ip;
  }

  return req.ip;
}

async function incrementCounter(key: string): Promise<number | null> {
  try {
    const count = await redisClient.incr(key);
    if (count === 1) {
      await redisClient.expire(key, 60);
    }

    return count;
  } catch (err) {
    console.warn({ err, key }, 'Rate limiter Redis error, allowing request');
    return null;
  }
}

export function authRateLimit(limit: number) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const ip = getClientIp(req);
    const key = rk('ratelimit', 'auth', ip);
    const count = await incrementCounter(key);

    if (count !== null && count > limit) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'Too Many Requests' });
      return;
    }

    next();
  };
}

export function aiRateLimit(limit: number) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.user?.id;
    if (!userId) {
      next();
      return;
    }

    const key = rk('ai', 'ratelimit', userId);
    const count = await incrementCounter(key);

    if (count !== null && count > limit) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ error: 'Too Many Requests' });
      return;
    }

    next();
  };
}
