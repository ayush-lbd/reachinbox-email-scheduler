import Redis, { RedisOptions } from 'ioredis';
import { env } from './env';

const baseRedisOptions: RedisOptions = {
  maxRetriesPerRequest: null, // Required by BullMQ
  enableReadyCheck: false,
  retryStrategy: (times: number) => {
    const delay = Math.min(times * 200, 5000);
    return delay;
  },
};

export function createRedisConnection(label: string): Redis {
  const client = new Redis(env.REDIS_URL, baseRedisOptions);

  client.on('connect', () => {
    console.log(`✅ Redis [${label}] connected`);
  });

  client.on('error', (err) => {
    console.error(`❌ Redis [${label}] error:`, err.message);
  });

  return client;
}

// Shared general-purpose Redis client (rate limiter, Slack alert dedup)
export const redisClient = createRedisConnection('shared');

// Dedicated BullMQ Queue connection
export const bullQueueRedis = createRedisConnection('bullmq-queue');
