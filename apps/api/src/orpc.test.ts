import { call, ORPCError } from '@orpc/server'
import type { Context } from 'hono'
import { describe, expect, it } from 'vitest'
import { users } from './db/collections'
import { authedOs, requireRole } from './orpc'
import { VIDEO_QUEUE } from './queue/queues'
import { redis } from './queue/redis'

describe('API scaffold ergonomics', () => {
  it('allows importing DB and queue modules in unit tests without opening Redis', () => {
    expect(users.collectionName).toBe('users')
    expect(VIDEO_QUEUE).toBe('video-transcode')
    expect(redis.status).toBe('wait')
  })

  it('rejects unauthenticated requests on authedOs with UNAUTHORIZED', async () => {
    const protectedCheck = authedOs.health.check.use(requireRole('doctor')).handler(({ context }) => {
      void context.user.id
      return { status: 'ok', mongodb: 'up', redis: 'up' }
    })

    await expect(
      call(protectedCheck, undefined, { context: { hono: {} as Context } }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' } satisfies Partial<ORPCError<string, unknown>>)
  })
})
