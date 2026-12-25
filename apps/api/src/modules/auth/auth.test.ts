import { RPCHandler } from '@orpc/server/fetch'
import { Hono } from 'hono'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashPassword } from './password'

/*
 * Issue #9 integration test: full Hono + oRPC cookie lifecycle (login -> Set-Cookie HttpOnly ->
 * me -> protected endpoint -> RBAC FORBIDDEN -> logout -> clears cookie) on throwaway MongoDB.
 */

let mongo: MongoMemoryServer
let app: Hono
let closeDb: () => Promise<void>
let session: typeof import('./session')

const adminId = new ObjectId()
const doctorId = new ObjectId()
const patientId = new ObjectId()
const NOW = new Date('2026-12-25T03:00:00Z')

function rpcRequest(path: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (cookie) headers.cookie = cookie
  return app.request(`/rpc/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ json: body }),
  })
}

function extractCookiePair(response: Response): string {
  const setCookie = response.headers.get('set-cookie') ?? ''
  return setCookie.split(';')[0] ?? ''
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongo.getUri('visionflow-auth-test')

  const [{ mongoClient }, db, { router }, { createIndexes }, sessionMod] = await Promise.all([
    import('../../db/client'),
    import('../../db/collections'),
    import('../../router'),
    import('../../db/indexes'),
    import('./session'),
  ])
  session = sessionMod
  closeDb = () => mongoClient.close()

  await createIndexes()
  const passwordHash = await hashPassword('secret1234')
  await db.users.insertMany([
    { _id: adminId, name: 'Admin', email: 'admin@test.local', role: 'admin', assignedDoctorId: null, passwordHash, createdAt: NOW },
    { _id: doctorId, name: 'Doctor', email: 'doctor@test.local', role: 'doctor', assignedDoctorId: null, passwordHash, createdAt: NOW },
    { _id: patientId, name: 'Patient', email: 'patient@test.local', role: 'patient', assignedDoctorId: doctorId, passwordHash, createdAt: NOW },
  ])

  const rpcHandler = new RPCHandler(router)
  app = new Hono()
  app.use('/rpc/*', async (c, next) => {
    const { matched, response } = await rpcHandler.handle(c.req.raw, {
      prefix: '/rpc',
      context: { hono: c },
    })
    return matched ? c.newResponse(response.body, response) : next()
  })
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

describe('auth HTTP & cookie lifecycle', () => {
  it('returns null from auth.me when unauthenticated', async () => {
    const res = await rpcRequest('auth/me')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { json: unknown }
    expect(body.json).toBeNull()
  })

  it('rejects wrong password and unknown email with UNAUTHORIZED without setting cookie', async () => {
    for (const creds of [
      { email: 'doctor@test.local', password: 'wrongpassword' },
      { email: 'nobody@test.local', password: 'secret1234' },
    ]) {
      const res = await rpcRequest('auth/login', creds)
      expect(res.status).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
  })

  it('logs in, sets HttpOnly SameSite=Lax JWT cookie, authenticates me & protected routes, enforces RBAC, and logs out', async () => {
    const loginRes = await rpcRequest('auth/login', { email: 'DOCTOR@TEST.LOCAL', password: 'secret1234' })
    expect(loginRes.status).toBe(200)

    const setCookieHeader = loginRes.headers.get('set-cookie') ?? ''
    expect(setCookieHeader).toContain(`${session.SESSION_COOKIE}=`)
    expect(setCookieHeader).toContain('HttpOnly')
    expect(setCookieHeader).toContain('SameSite=Lax')

    const loginBody = (await loginRes.json()) as { json: Record<string, unknown> }
    expect(loginBody.json).toMatchObject({ id: doctorId.toHexString(), role: 'doctor', email: 'doctor@test.local' })
    expect(loginBody.json).not.toHaveProperty('passwordHash')

    const cookie = extractCookiePair(loginRes)

    // auth.me returns current user
    const meRes = await rpcRequest('auth/me', undefined, cookie)
    expect(meRes.status).toBe(200)
    const meBody = (await meRes.json()) as { json: Record<string, unknown> }
    expect(meBody.json).toMatchObject({ id: doctorId.toHexString(), role: 'doctor' })

    // Doctor can call doctor-only endpoint
    const patientsRes = await rpcRequest('patients/listMine', { page: 1, pageSize: 20 }, cookie)
    expect(patientsRes.status).toBe(200)

    // Doctor is blocked from admin-only endpoint with 403 FORBIDDEN
    const adminRes = await rpcRequest('admin/listUsers', { page: 1, pageSize: 20 }, cookie)
    expect(adminRes.status).toBe(403)

    // Doctor is blocked from patient-only endpoint with 403 FORBIDDEN
    const mineRes = await rpcRequest('assignments/listForPatient', undefined, cookie)
    expect(mineRes.status).toBe(403)

    // Logout clears session cookie
    const logoutRes = await rpcRequest('auth/logout', undefined, cookie)
    expect(logoutRes.status).toBe(200)
    expect(logoutRes.headers.get('set-cookie') ?? '').toContain('Max-Age=0')
  })

  it('rejects tampered JWT cookies', async () => {
    const res = await rpcRequest('patients/listMine', { page: 1, pageSize: 20 }, `${session.SESSION_COOKIE}=invalid.jwt.token`)
    expect(res.status).toBe(401)
  })
})
