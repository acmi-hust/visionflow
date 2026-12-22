import type { Health } from '@visionflow/shared'
import { db } from '../../db/client'
import { redis } from '../../queue/redis'

async function isMongoUp() {
  try {
    await db.command({ ping: 1 })
    return true
  } catch {
    return false
  }
}

export async function checkHealth(): Promise<Health> {
  const mongoUp = await isMongoUp()
  // Not redis.ping(): while disconnected, ioredis would queue it and the request would hang.
  const redisUp = redis.status === 'ready'

  return {
    status: mongoUp && redisUp ? 'ok' : 'degraded',
    mongodb: mongoUp ? 'up' : 'down',
    redis: redisUp ? 'up' : 'down',
  }
}
