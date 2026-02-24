import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type AuthenticatedRequest,
} from '../middleware/auth.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(2),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

function getOAuthClient(): OAuth2Client {
  return new OAuth2Client(
    process.env.GOOGLE_OAUTH_CLIENT_ID,
    process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    process.env.GOOGLE_OAUTH_REDIRECT_URI,
  );
}

function sanitizeUser(user: {
  id: string;
  email: string;
  fullName: string;
  headline: string | null;
  bio: string | null;
  avatarUrl: string | null;
}): Record<string, unknown> {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    headline: user.headline,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
  };
}

function parseDaysFromTTL(ttl: string): number {
  if (ttl.endsWith('d')) {
    const days = Number(ttl.slice(0, -1));
    return Number.isFinite(days) ? days : 30;
  }
  return 30;
}

async function createSession(userId: string, refreshToken: string): Promise<void> {
  const ttl = process.env.REFRESH_TOKEN_TTL ?? '30d';
  const days = parseDaysFromTTL(ttl);
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId,
      refreshToken,
      expiresAt,
    },
  });

  await redisClient
    .set(rk('session', refreshToken), userId, { EX: days * 24 * 60 * 60 })
    .catch(() => undefined);
}

async function issueTokens(user: { id: string; email: string }) {
  const accessToken = signAccessToken({ id: user.id, email: user.email });
  const refreshToken = signRefreshToken({ id: user.id, email: user.email });
  await createSession(user.id, refreshToken);
  return { accessToken, refreshToken };
}

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, password, fullName } = parsed.data;
  const normalizedEmail = email.toLowerCase();

  const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existingUser) {
    res.status(409).json({ error: 'Email is already registered' });
    return;
  }

  const rounds = Number(process.env.BCRYPT_ROUNDS ?? 10);
  const passwordHash = await bcrypt.hash(password, rounds);

  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      fullName,
      passwordHash,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      headline: true,
      bio: true,
      avatarUrl: true,
    },
  });

  const tokens = await issueTokens({ id: user.id, email: user.email });

  res.status(201).json({
    user: sanitizeUser(user),
    ...tokens,
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: {
      id: true,
      email: true,
      fullName: true,
      headline: true,
      bio: true,
      avatarUrl: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!user || !user.passwordHash || !user.isActive) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const tokens = await issueTokens({ id: user.id, email: user.email });

  res.json({
    user: sanitizeUser(user),
    ...tokens,
  });
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { refreshToken } = parsed.data;

  try {
    const payload = verifyRefreshToken(refreshToken);

    const existingSession = await prisma.session.findUnique({ where: { refreshToken } });
    if (!existingSession || existingSession.userId !== payload.sub || existingSession.expiresAt < new Date()) {
      res.status(401).json({ error: 'Invalid refresh token' });
      return;
    }

    await prisma.session.delete({ where: { refreshToken } });
    await redisClient.del(rk('session', refreshToken)).catch(() => undefined);

    const tokens = await issueTokens({ id: payload.sub, email: payload.email });
    res.json(tokens);
  } catch {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
}

export async function logout(req: AuthenticatedRequest, res: Response): Promise<void> {
  const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;

  if (refreshToken) {
    await prisma.session.deleteMany({ where: { refreshToken } });
    await redisClient.del(rk('session', refreshToken)).catch(() => undefined);
  } else if (req.user?.id) {
    const sessions = await prisma.session.findMany({
      where: { userId: req.user.id },
      select: { refreshToken: true },
    });

    await prisma.session.deleteMany({ where: { userId: req.user.id } });
    await Promise.all(
      sessions.map((session) =>
        redisClient.del(rk('session', session.refreshToken)).catch(() => undefined),
      ),
    );
  }

  res.json({ success: true });
}

export async function me(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: {
      id: true,
      email: true,
      fullName: true,
      headline: true,
      bio: true,
      avatarUrl: true,
      location: true,
      websiteUrl: true,
      createdAt: true,
    },
  });

  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.json({ user });
}

export function googleStart(_req: Request, res: Response): void {
  if (!process.env.GOOGLE_OAUTH_CLIENT_ID || !process.env.GOOGLE_OAUTH_CLIENT_SECRET) {
    res.status(400).json({ error: 'Google OAuth is not configured' });
    return;
  }

  const client = getOAuthClient();
  const url = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['openid', 'email', 'profile'],
  });

  res.json({ url });
}

export async function googleCallback(req: Request, res: Response): Promise<void> {
  if (!process.env.GOOGLE_OAUTH_CLIENT_ID || !process.env.GOOGLE_OAUTH_CLIENT_SECRET) {
    res.status(400).json({ error: 'Google OAuth is not configured' });
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : null;
  if (!code) {
    res.status(400).json({ error: 'Missing authorization code' });
    return;
  }

  const client = getOAuthClient();
  const { tokens } = await client.getToken(code);

  if (!tokens.id_token) {
    res.status(400).json({ error: 'Google callback missing ID token' });
    return;
  }

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_OAUTH_CLIENT_ID,
  });

  const payload = ticket.getPayload();
  if (!payload?.email || !payload?.sub) {
    res.status(400).json({ error: 'Google profile is incomplete' });
    return;
  }

  const email = payload.email.toLowerCase();

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      fullName: payload.name ?? email.split('@')[0],
      oauthProvider: 'google',
      oauthSubject: payload.sub,
      avatarUrl: payload.picture,
      passwordHash: null,
    },
    update: {
      oauthProvider: 'google',
      oauthSubject: payload.sub,
      fullName: payload.name ?? undefined,
      avatarUrl: payload.picture ?? undefined,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      headline: true,
      bio: true,
      avatarUrl: true,
    },
  });

  const issued = await issueTokens({ id: user.id, email: user.email });

  res.json({
    user: sanitizeUser(user),
    ...issued,
  });
}
