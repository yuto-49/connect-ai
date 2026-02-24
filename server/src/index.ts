import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import morgan from 'morgan';
import { Server as SocketIOServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';

import authRoutes from './routes/auth.js';
import postsRoutes from './routes/posts.js';
import usersRoutes from './routes/users.js';
import messagesRoutes from './routes/messages.js';
import aiRoutes from './routes/ai.js';
import { prisma } from './lib/prisma.js';
import { connectRedis, disconnectRedis, redisClient } from './lib/redis.js';
import { initializeSocketService } from './services/socketService.js';
import { metricsRegistry } from './metrics/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: envPath });

dotenv.config();

const app = express();
const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173').split(','),
    credentials: true,
  },
});

const socketPubClient = redisClient.duplicate();
const socketSubClient = redisClient.duplicate();
io.adapter(createAdapter(socketPubClient, socketSubClient));

initializeSocketService(io);

const allowedOrigins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173').split(',');

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

app.use(
  helmet({
    crossOriginResourcePolicy: false,
  }),
);

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

const uploadsPath = path.resolve(__dirname, '../uploads');
app.use('/uploads', express.static(uploadsPath));

const apiRouter = express.Router();
apiRouter.use(authRoutes);
apiRouter.use(postsRoutes);
apiRouter.use(usersRoutes);
apiRouter.use(messagesRoutes);
apiRouter.use(aiRoutes);

app.use('/api', apiRouter);
app.use('/api/v1', apiRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'connectai-server' });
});

app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', metricsRegistry.contentType);
  res.send(await metricsRegistry.metrics());
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }

  res.status(500).json({ error: 'Unexpected server error' });
});

const port = Number(process.env.SERVER_PORT ?? 3001);

async function start() {
  await prisma.$connect();
  await connectRedis();
  await Promise.all([socketPubClient.connect(), socketSubClient.connect()]);

  server.listen(port, () => {
    console.log(`ConnectAI server listening on http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}. Shutting down...`);

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

  await prisma.$disconnect();
  await Promise.all([
    socketPubClient.quit().catch(() => undefined),
    socketSubClient.quit().catch(() => undefined),
  ]);
  await disconnectRedis().catch(() => undefined);

  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
