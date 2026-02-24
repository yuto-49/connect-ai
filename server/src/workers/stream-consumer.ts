import { redisClient } from '../lib/redis.js';
import { rk } from '../utils/redis-keys.js';
import { dlqDepth, streamPending } from '../metrics/index.js';

export interface StreamMessage {
  id: string;
  data: Record<string, string>;
}

export interface StreamConsumerConfig {
  streamKey: string;
  groupName: string;
  consumerName: string;
  handler: (message: StreamMessage) => Promise<void>;
  maxRetries?: number;
  retryBackoffMs?: number;
  claimIdleMs?: number;
  dlqStreamKey?: string;
}

type RawRedisMessage = {
  id: string;
  message: Record<string, string>;
};

type RawRedisStream = {
  name: string;
  messages: RawRedisMessage[];
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class StreamConsumer {
  private readonly maxRetries: number;
  private readonly retryBackoffMs: number;
  private readonly claimIdleMs: number;

  private running = false;
  private reclaimTimer: NodeJS.Timeout | null = null;

  constructor(private readonly config: StreamConsumerConfig) {
    this.maxRetries = config.maxRetries ?? 5;
    this.retryBackoffMs = config.retryBackoffMs ?? 1000;
    this.claimIdleMs = config.claimIdleMs ?? 60000;
  }

  private retryKey(messageId: string): string {
    return rk('stream', 'retry', this.config.streamKey, this.config.groupName, messageId);
  }

  private async ensureGroupExists(): Promise<void> {
    try {
      await redisClient.xGroupCreate(this.config.streamKey, this.config.groupName, '0', {
        MKSTREAM: true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('BUSYGROUP')) {
        return;
      }

      throw error;
    }
  }

  private async readBatch(id: string): Promise<StreamMessage[]> {
    const response = (await redisClient.xReadGroup(
      this.config.groupName,
      this.config.consumerName,
      { key: this.config.streamKey, id },
      { COUNT: 10, BLOCK: 5000 },
    )) as unknown as RawRedisStream[] | null;

    if (!response || response.length === 0) return [];

    const first = response[0];
    if (!first) return [];

    return first.messages.map((item) => ({
      id: item.id,
      data: item.message,
    }));
  }

  private async getRetryCount(messageId: string): Promise<number> {
    try {
      const value = await redisClient.get(this.retryKey(messageId));
      return value ? Number.parseInt(value, 10) : 0;
    } catch {
      return 0;
    }
  }

  private async setRetryCount(messageId: string, count: number): Promise<void> {
    try {
      await redisClient.set(this.retryKey(messageId), String(count), { EX: 86400 });
    } catch {
      // best effort
    }
  }

  private async clearRetryCount(messageId: string): Promise<void> {
    try {
      await redisClient.del(this.retryKey(messageId));
    } catch {
      // best effort
    }
  }

  private async moveToDlq(message: StreamMessage, retries: number, error: unknown): Promise<void> {
    if (!this.config.dlqStreamKey) return;

    const errorMessage = error instanceof Error ? error.message : 'Unknown handler error';
    const payload: Record<string, string> = {
      ...message.data,
      originalStream: this.config.streamKey,
      originalGroup: this.config.groupName,
      originalMessageId: message.id,
      retries: String(retries),
      error: errorMessage,
      failedAt: String(Date.now()),
    };

    await redisClient.xAdd(this.config.dlqStreamKey, '*', payload);
  }

  private async processMessage(message: StreamMessage): Promise<void> {
    try {
      await this.config.handler(message);
      await redisClient.xAck(this.config.streamKey, this.config.groupName, message.id);
      await this.clearRetryCount(message.id);
    } catch (error) {
      const retries = (await this.getRetryCount(message.id)) + 1;
      await this.setRetryCount(message.id, retries);

      if (retries >= this.maxRetries) {
        await this.moveToDlq(message, retries, error);
        await redisClient.xAck(this.config.streamKey, this.config.groupName, message.id);
        await this.clearRetryCount(message.id);
      } else {
        const delay = this.retryBackoffMs * Math.pow(2, Math.max(0, retries - 1));
        await sleep(Math.min(delay, 60000));
      }
    }
  }

  private async reclaimPending(): Promise<void> {
    const result = (await redisClient.xAutoClaim(
      this.config.streamKey,
      this.config.groupName,
      this.config.consumerName,
      this.claimIdleMs,
      '0-0',
      { COUNT: 25 },
    )) as unknown as { nextId: string; messages: RawRedisMessage[] };

    if (!result?.messages || result.messages.length === 0) return;

    for (const msg of result.messages) {
      await this.processMessage({ id: msg.id, data: msg.message });
    }
  }

  private async updateMetrics(): Promise<void> {
    try {
      const pendingResult = (await redisClient.xPending(
        this.config.streamKey,
        this.config.groupName,
      )) as unknown as { pending?: number };
      const pending = typeof pendingResult?.pending === 'number' ? pendingResult.pending : 0;
      streamPending.set({ group: this.config.groupName }, pending);
    } catch {
      // best effort
    }

    if (!this.config.dlqStreamKey) {
      return;
    }

    try {
      const depth = await redisClient.xLen(this.config.dlqStreamKey);
      dlqDepth.set(depth);
    } catch {
      // best effort
    }
  }

  public async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    await this.ensureGroupExists();

    this.reclaimTimer = setInterval(() => {
      if (!this.running) return;
      void this.reclaimPending().catch((error) => {
        console.warn({ error, stream: this.config.streamKey }, 'Failed reclaim cycle');
      });
      void this.updateMetrics();
    }, 30000);

    while (this.running) {
      const messages = await this.readBatch('>');
      if (messages.length === 0) continue;

      for (const message of messages) {
        if (!this.running) break;
        await this.processMessage(message);
      }
    }
  }

  public async stop(): Promise<void> {
    this.running = false;

    if (this.reclaimTimer) {
      clearInterval(this.reclaimTimer);
      this.reclaimTimer = null;
    }
  }
}
