import type { Response } from 'express';
import { MessageType, NotificationType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { emitNotification } from '../services/socketService.js';

const createPostSchema = z.object({
  body: z.string().min(1).max(3000),
  visibility: z.string().optional(),
});

const updatePostSchema = z.object({
  body: z.string().min(1).max(3000).optional(),
  visibility: z.string().optional(),
});

const commentSchema = z.object({
  body: z.string().min(1).max(1000),
});

function getImageUrl(fileName?: string): string | undefined {
  if (!fileName) return undefined;
  const baseUrl = process.env.UPLOAD_BASE_URL ?? `http://localhost:${process.env.SERVER_PORT ?? 3001}`;
  return `${baseUrl}/uploads/${fileName}`;
}

export async function getPosts(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const limit = Math.min(Number(req.query.limit ?? 10), 30);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

  const posts = await prisma.post.findMany({
    where: { deletedAt: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
    include: {
      author: {
        select: {
          id: true,
          fullName: true,
          headline: true,
          avatarUrl: true,
        },
      },
      _count: {
        select: {
          likes: true,
          comments: true,
        },
      },
      likes: {
        where: { userId: req.user.id },
        select: { id: true },
      },
    },
  });

  const hasMore = posts.length > limit;
  const sliced = hasMore ? posts.slice(0, limit) : posts;

  res.json({
    items: sliced.map((post) => ({
      id: post.id,
      body: post.body,
      imageUrl: post.imageUrl,
      visibility: post.visibility,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      author: post.author,
      likeCount: post._count.likes,
      commentCount: post._count.comments,
      likedByMe: post.likes.length > 0,
    })),
    nextCursor: hasMore ? sliced[sliced.length - 1]?.id : null,
  });
}

export async function createPost(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = createPostSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const post = await prisma.post.create({
    data: {
      authorId: req.user.id,
      body: parsed.data.body,
      visibility: parsed.data.visibility ?? 'public',
      imageUrl: getImageUrl(req.file?.filename),
    },
    include: {
      author: {
        select: {
          id: true,
          fullName: true,
          headline: true,
          avatarUrl: true,
        },
      },
    },
  });

  res.status(201).json({
    ...post,
    likeCount: 0,
    commentCount: 0,
    likedByMe: false,
  });
}

export async function getPostById(req: AuthenticatedRequest, res: Response): Promise<void> {
  const post = await prisma.post.findFirst({
    where: { id: req.params.id, deletedAt: null },
    include: {
      author: {
        select: {
          id: true,
          fullName: true,
          headline: true,
          avatarUrl: true,
        },
      },
      _count: { select: { likes: true, comments: true } },
      likes: req.user
        ? {
            where: { userId: req.user.id },
            select: { id: true },
          }
        : false,
    },
  });

  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  res.json({
    id: post.id,
    body: post.body,
    imageUrl: post.imageUrl,
    visibility: post.visibility,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    author: post.author,
    likeCount: post._count.likes,
    commentCount: post._count.comments,
    likedByMe: Array.isArray(post.likes) ? post.likes.length > 0 : false,
  });
}

export async function updatePost(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = updatePostSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const existing = await prisma.post.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.deletedAt) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  if (existing.authorId !== req.user.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const updated = await prisma.post.update({
    where: { id: existing.id },
    data: {
      body: parsed.data.body ?? existing.body,
      visibility: parsed.data.visibility ?? existing.visibility,
      imageUrl: req.file?.filename ? getImageUrl(req.file.filename) : existing.imageUrl,
    },
  });

  res.json(updated);
}

export async function deletePost(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const existing = await prisma.post.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.deletedAt) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  if (existing.authorId !== req.user.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  await prisma.post.update({
    where: { id: existing.id },
    data: { deletedAt: new Date() },
  });

  res.json({ success: true });
}

export async function toggleLike(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const postId = req.params.id;

  const post = await prisma.post.findFirst({ where: { id: postId, deletedAt: null } });
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  const result = await prisma.$transaction(async (tx) => {
    const existingLike = await tx.like.findUnique({
      where: {
        postId_userId: {
          postId,
          userId: req.user!.id,
        },
      },
    });

    if (existingLike) {
      await tx.like.delete({ where: { postId_userId: { postId, userId: req.user!.id } } });
      await tx.post.update({
        where: { id: postId },
        data: { likeCount: { decrement: 1 } },
      });
      return { liked: false };
    }

    await tx.like.create({
      data: {
        postId,
        userId: req.user!.id,
      },
    });

    await tx.post.update({
      where: { id: postId },
      data: { likeCount: { increment: 1 } },
    });

    if (post.authorId !== req.user!.id) {
      const notification = await tx.notification.create({
        data: {
          userId: post.authorId,
          actorUserId: req.user!.id,
          type: NotificationType.new_like,
          entityType: 'post',
          entityId: postId,
          payloadJson: {
            postId,
            actorId: req.user!.id,
            message: 'Someone liked your post',
          } as Prisma.InputJsonValue,
        },
      });
      emitNotification(post.authorId, notification);
    }

    return { liked: true };
  });

  const postWithCount = await prisma.post.findUnique({
    where: { id: postId },
    select: { likeCount: true },
  });

  res.json({ liked: result.liked, likeCount: postWithCount?.likeCount ?? 0 });
}

export async function addComment(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const parsed = commentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const postId = req.params.id;
  const post = await prisma.post.findFirst({ where: { id: postId, deletedAt: null } });
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: {
        postId,
        authorId: req.user!.id,
        body: parsed.data.body,
      },
      include: {
        author: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    await tx.post.update({
      where: { id: postId },
      data: { commentCount: { increment: 1 } },
    });

    if (post.authorId !== req.user!.id) {
      const notification = await tx.notification.create({
        data: {
          userId: post.authorId,
          actorUserId: req.user!.id,
          type: NotificationType.new_comment,
          entityType: 'post',
          entityId: postId,
          payloadJson: {
            postId,
            actorId: req.user!.id,
            message: 'Someone commented on your post',
          } as Prisma.InputJsonValue,
        },
      });

      emitNotification(post.authorId, notification);
    }

    return created;
  });

  res.status(201).json(comment);
}

export async function getComments(req: AuthenticatedRequest, res: Response): Promise<void> {
  const postId = req.params.id;
  const limit = Math.min(Number(req.query.limit ?? 15), 50);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;

  const comments = await prisma.comment.findMany({
    where: {
      postId,
      deletedAt: null,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
    include: {
      author: {
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
        },
      },
    },
  });

  const hasMore = comments.length > limit;
  const sliced = hasMore ? comments.slice(0, limit) : comments;

  res.json({
    items: sliced,
    nextCursor: hasMore ? sliced[sliced.length - 1]?.id : null,
  });
}
