import { createClient } from 'redis';

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

export const redisClient = createClient({ url: redisUrl });

redisClient.on('error', (error) => {
  console.error('Redis error:', error);
});

let connected = false;

export async function connectRedis(): Promise<void> {
  if (connected) return;
  await redisClient.connect();
  connected = true;
}

export async function disconnectRedis(): Promise<void> {
  if (!connected) return;
  await redisClient.quit();
  connected = false;
}
