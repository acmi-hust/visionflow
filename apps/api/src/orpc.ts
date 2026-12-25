import { implement, os as baseOs, ORPCError } from '@orpc/server'
import { contract, type User, type UserRole } from '@visionflow/shared'
import type { Context } from 'hono'
import { getUserById } from './modules/auth/auth.service'
import { readSessionUserId } from './modules/auth/session'

/**
 * `os.<module>.<endpoint>.handler(...)` implements a public endpoint of the shared contract.
 * Handlers receive the Hono context, e.g. to read or set the login cookie (issue #9).
 */
export const os = implement(contract).$context<{ hono: Context }>()

/** Reads and verifies the HttpOnly JWT session cookie, then loads the fresh user from MongoDB. */
export async function getSessionUser(hono: Context | undefined): Promise<User | null> {
  const userId = await readSessionUserId(hono)
  if (!userId) return null
  return getUserById(userId)
}

/** Rejects unauthenticated calls and attaches `context.user`. */
export const requireAuth = os.middleware(async ({ context, next }) => {
  const user = await getSessionUser(context.hono)
  if (!user) throw new ORPCError('UNAUTHORIZED')
  return next({ context: { user } })
})

/**
 * Use `authedOs.<module>.<endpoint>.handler(({ context }) => ...)` for protected endpoints.
 * `context.user` is typed now so modules #12, #13 and #16 can build in parallel with #9.
 */
export const authedOs = os.use(requireAuth)

/** Restrict an authenticated endpoint to specific roles, e.g. `authedOs.exercises.create.use(requireRole('doctor'))`. */
export function requireRole(...roles: UserRole[]) {
  return baseOs.$context<{ user: User }>().middleware(async ({ context, next }) => {
    if (!roles.includes(context.user.role)) throw new ORPCError('FORBIDDEN')
    return next()
  })
}
