import type { User } from '@visionflow/shared'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { sign, verify } from 'hono/jwt'
import { ObjectId } from 'mongodb'
import type { UserDoc } from '../../db/collections'
import { env } from '../../env'

export const SESSION_COOKIE = 'vf_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

export function toPublicUser(doc: Omit<UserDoc, 'passwordHash'>): User {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    assignedDoctorId: doc.assignedDoctorId?.toHexString() ?? null,
    createdAt: doc.createdAt,
  }
}

function isSecureRequest(c: Context): boolean {
  if (env.NODE_ENV === 'production') return true
  const forwardedProto = c.req.header('x-forwarded-proto')
  return forwardedProto === 'https' || c.req.url.startsWith('https://')
}

export async function createSessionToken(user: Pick<User, 'id' | 'role'>): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  return sign(
    {
      sub: user.id,
      role: user.role,
      iat: now,
      exp: now + SESSION_TTL_SECONDS,
    },
    env.JWT_SECRET,
    'HS256',
  )
}

export async function verifySessionToken(token: string): Promise<string | null> {
  try {
    const payload = await verify(token, env.JWT_SECRET, 'HS256')
    if (typeof payload.sub !== 'string' || !ObjectId.isValid(payload.sub)) return null
    return payload.sub
  } catch {
    return null
  }
}

export async function setSessionCookie(c: Context, user: Pick<User, 'id' | 'role'>): Promise<void> {
  const token = await createSessionToken(user)
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
  })
}

export async function readSessionUserId(c: Context | undefined): Promise<string | null> {
  if (!c?.req) return null
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  return verifySessionToken(token)
}
