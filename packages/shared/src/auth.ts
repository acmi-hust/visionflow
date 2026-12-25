import { oc } from '@orpc/contract'
import { z } from 'zod'
import { userSchema } from './user'

/*
 * Issue #9: authentication with HttpOnly JWT cookie (BRD §3, §6.1).
 * `me` returns null when not logged in so the web app can check session state on load.
 */

export const loginInputSchema = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(200),
})
export type LoginInput = z.infer<typeof loginInputSchema>

export const authContract = {
  login: oc
    .route({ method: 'POST', path: '/auth/login', summary: 'Log in and set session cookie', tags: ['auth'] })
    .input(loginInputSchema)
    .output(userSchema),

  logout: oc
    .route({ method: 'POST', path: '/auth/logout', summary: 'Clear session cookie', tags: ['auth'] })
    .output(z.object({ ok: z.literal(true) })),

  me: oc
    .route({ method: 'GET', path: '/auth/me', summary: 'Current logged-in user, or null', tags: ['auth'] })
    .output(userSchema.nullable()),
}
