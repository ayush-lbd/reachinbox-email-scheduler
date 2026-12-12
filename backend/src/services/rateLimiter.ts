import { redisClient } from '../config/redis';

export interface RateLimitResult {
  allowed: boolean;
  reason: 'ALLOWED' | 'HOURLY_LIMIT' | 'MIN_DELAY';
  retryAtMs: number;
  currentCount: number;
  hourlyLimit: number;
  hourBucket: number;
}

/**
 * Atomic Redis Lua script that enforces:
 * 1. Per-sender UTC hour counter (rate_limit:<senderId>:YYYY-MM-DD-HH)
 * 2. Per-sender minimum delay between consecutive sends (sender:next_slot:<id>)
 *
 * Rejected jobs leave the hourly counter unchanged. Pacing retries keep the same FIFO
 * slot so only the first job at a due time can claim it.
 */
const ACQUIRE_SLOT_LUA = `
local hourlyKey = KEYS[1]
local nextSlotKey = KEYS[2]
local hourlyFifoKey = KEYS[3]

local nowMs = tonumber(ARGV[1])
local hourlyLimit = tonumber(ARGV[2])
local minDelayMs = tonumber(ARGV[3])
local windowEndMs = tonumber(ARGV[4])
local hourlyTtlSec = tonumber(ARGV[5])
local slotTtlMs = tonumber(ARGV[6])

local newCount = redis.call('INCR', hourlyKey)
if newCount == 1 then
  redis.call('EXPIRE', hourlyKey, hourlyTtlSec)
end

if newCount > hourlyLimit then
  redis.call('DECR', hourlyKey)
  local fifoPosition = redis.call('INCR', hourlyFifoKey)
  if fifoPosition == 1 then
    redis.call('EXPIRE', hourlyFifoKey, 86400)
  end
  local fifoRetryAt = windowEndMs + ((fifoPosition - 1) * minDelayMs)
  return {0, 'HOURLY_LIMIT', fifoRetryAt, newCount - 1}
end

local nextSlot = tonumber(redis.call('GET', nextSlotKey) or '0')
if nextSlot > nowMs then
  redis.call('DECR', hourlyKey)
  return {0, 'MIN_DELAY', nextSlot, newCount - 1}
end

if minDelayMs > 0 then
  local newNextSlot = nowMs + minDelayMs
  redis.call('SET', nextSlotKey, tostring(newNextSlot), 'PX', slotTtlMs)
end

return {1, 'ALLOWED', nowMs, newCount}
`;

export function getHourBucket(timestampMs: number = Date.now()): {
  hourBucket: number;
  windowStartMs: number;
  windowEndMs: number;
} {
  const ONE_HOUR_MS = 3_600_000;
  const hourBucket = Math.floor(timestampMs / ONE_HOUR_MS);
  const windowStartMs = hourBucket * ONE_HOUR_MS;
  const windowEndMs = (hourBucket + 1) * ONE_HOUR_MS;
  return { hourBucket, windowStartMs, windowEndMs };
}

export async function acquireSendSlot(params: {
  senderId: string;
  hourlyLimit: number;
  minDelayMs: number;
  nowMs?: number;
}): Promise<RateLimitResult> {
  const nowMs = params.nowMs ?? Date.now();
  const { hourBucket, windowEndMs } = getHourBucket(nowMs);

  const hour = new Date(nowMs).toISOString().slice(0, 13).replace('T', '-');
  const hourlyKey = `rate_limit:${params.senderId}:${hour}`;
  const nextHour = new Date(windowEndMs).toISOString().slice(0, 13).replace('T', '-');
  const hourlyFifoKey = `rate_limit_fifo:${params.senderId}:${nextHour}`;
  const nextSlotKey = `sender:next_slot:${params.senderId}`;
  const hourlyTtlSec = 7200; // 2 hours safety buffer
  const slotTtlMs = Math.max(params.minDelayMs * 2, 60_000);

  const rawResult = (await redisClient.eval(
    ACQUIRE_SLOT_LUA,
    3,
    hourlyKey,
    nextSlotKey,
    hourlyFifoKey,
    nowMs.toString(),
    params.hourlyLimit.toString(),
    params.minDelayMs.toString(),
    windowEndMs.toString(),
    hourlyTtlSec.toString(),
    slotTtlMs.toString()
  )) as [number, string, number, number];

  const allowed = rawResult[0] === 1;
  const reason = rawResult[1] as 'ALLOWED' | 'HOURLY_LIMIT' | 'MIN_DELAY';
  const baseRetryAtMs = Number(rawResult[2]);
  const currentCount = Number(rawResult[3]);

  return {
    allowed,
    reason,
    retryAtMs: baseRetryAtMs,
    currentCount,
    hourlyLimit: params.hourlyLimit,
    hourBucket,
  };
}

export async function getSenderHourlyUsage(senderId: string): Promise<number> {
  const hour = new Date().toISOString().slice(0, 13).replace('T', '-');
  const hourlyKey = `rate_limit:${senderId}:${hour}`;
  const val = await redisClient.get(hourlyKey);
  return val ? parseInt(val, 10) : 0;
}
