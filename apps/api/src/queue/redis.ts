import { Redis } from 'ioredis'
import { env } from '../env'

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null, // Required by BullMQ: workers wait for Redis instead of failing
})

// Without this listener ioredis prints a full stack trace on every reconnect attempt.
redis.on('error', (error) => console.error('Redis error:', error.message))
