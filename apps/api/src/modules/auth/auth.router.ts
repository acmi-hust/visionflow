import { getSessionUser, os } from '../../orpc'
import { authenticateUser } from './auth.service'
import { clearSessionCookie, setSessionCookie } from './session'

export const authRouter = {
  login: os.auth.login.handler(async ({ context, input }) => {
    const user = await authenticateUser(input)
    await setSessionCookie(context.hono, user)
    return user
  }),

  logout: os.auth.logout.handler(({ context }) => {
    clearSessionCookie(context.hono)
    return { ok: true as const }
  }),

  me: os.auth.me.handler(({ context }) => getSessionUser(context.hono)),
}
