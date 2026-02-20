import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

export type AuthUser = {
  id: string;
  email: string;
};

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

type TokenPayload = {
  sub: string;
  email: string;
  type?: 'access' | 'refresh';
};

const ACCESS_SECRET = process.env.JWT_SECRET ?? 'dev-secret';

function getTokenFromHeader(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token;
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, ACCESS_SECRET) as TokenPayload;
}

export function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const token = getTokenFromHeader(req);
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token' });
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function authenticateSSEToken(req: Request): AuthUser | null {
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
  if (!queryToken) return null;

  try {
    const payload = verifyAccessToken(queryToken);
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign({ sub: user.id, email: user.email, type: 'access' }, ACCESS_SECRET, {
    expiresIn: process.env.ACCESS_TOKEN_TTL ?? '1d',
  });
}

export function signRefreshToken(user: AuthUser): string {
  const refreshSecret = process.env.JWT_REFRESH_SECRET ?? ACCESS_SECRET;
  return jwt.sign({ sub: user.id, email: user.email, type: 'refresh' }, refreshSecret, {
    expiresIn: process.env.REFRESH_TOKEN_TTL ?? '30d',
  });
}

export function verifyRefreshToken(token: string): TokenPayload {
  const refreshSecret = process.env.JWT_REFRESH_SECRET ?? ACCESS_SECRET;
  return jwt.verify(token, refreshSecret) as TokenPayload;
}
