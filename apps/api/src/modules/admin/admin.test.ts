import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../auth/password'

/*
 * Issue #9 integration test for Admin Dashboard backend:
 * listUsers, listDoctors, createUser (unique email, role rules, scrypt hash), assignDoctor.
 */

let mongo: MongoMemoryServer
let service: typeof import('./admin.service')
let db: typeof import('../../db/collections')
let closeDb: () => Promise<void>

const adminId = new ObjectId()
const doctorA = new ObjectId()
const doctorB = new ObjectId()
const patient1 = new ObjectId()
const NOW = new Date('2026-12-25T03:00:00Z')

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongo.getUri('visionflow-admin-test')

  const [{ mongoClient }, collections, { createIndexes }, adminService] = await Promise.all([
    import('../../db/client'),
    import('../../db/collections'),
    import('../../db/indexes'),
    import('./admin.service'),
  ])
  db = collections
  service = adminService
  closeDb = () => mongoClient.close()

  await createIndexes()
  const passwordHash = await hashPassword('password123')
  await db.users.insertMany([
    { _id: adminId, name: 'Admin Root', email: 'admin@test.local', role: 'admin', assignedDoctorId: null, passwordHash, createdAt: NOW },
    { _id: doctorA, name: 'Dr. Alpha', email: 'alpha@test.local', role: 'doctor', assignedDoctorId: null, passwordHash, createdAt: NOW },
    { _id: doctorB, name: 'Dr. Beta', email: 'beta@test.local', role: 'doctor', assignedDoctorId: null, passwordHash, createdAt: NOW },
    { _id: patient1, name: 'Patient One', email: 'patient1@test.local', role: 'patient', assignedDoctorId: doctorA, passwordHash, createdAt: NOW },
  ])
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

describe('admin.listUsers & listDoctors', () => {
  it('lists users with resolved assignedDoctorName and role counts', async () => {
    const page = await service.listUsers({ page: 1, pageSize: 50 })
    expect(page.total).toBe(4)
    expect(page.counts).toEqual({ total: 4, admin: 1, doctor: 2, patient: 1, unassignedPatients: 0 })
    const p1 = page.items.find((u) => u.id === patient1.toHexString())
    expect(p1?.assignedDoctorName).toBe('Dr. Alpha')
    expect(p1).not.toHaveProperty('passwordHash')
  })

  it('filters by role and escapes regex characters in search', async () => {
    const doctorsOnly = await service.listUsers({ role: 'doctor', page: 1, pageSize: 50 })
    expect(doctorsOnly.total).toBe(2)

    const literal = await service.listUsers({ search: '.*', page: 1, pageSize: 50 })
    expect(literal.total).toBe(0)

    const byName = await service.listUsers({ search: 'beta', page: 1, pageSize: 50 })
    expect(byName.items.map((u) => u.name)).toEqual(['Dr. Beta'])
  })

  it('lists only doctors sorted by name', async () => {
    const doctors = await service.listDoctors()
    expect(doctors.map((d) => d.name)).toEqual(['Dr. Alpha', 'Dr. Beta'])
  })
})

describe('admin.createUser', () => {
  it('creates a patient with hashed password and assigned doctor', async () => {
    const created = await service.createUser({
      name: 'Patient Two',
      email: 'PATIENT2@test.local',
      password: 'newpassword123',
      role: 'patient',
      assignedDoctorId: doctorB.toHexString(),
    })

    expect(created).toMatchObject({
      name: 'Patient Two',
      email: 'patient2@test.local',
      role: 'patient',
      assignedDoctorId: doctorB.toHexString(),
      assignedDoctorName: 'Dr. Beta',
    })
    expect(created).not.toHaveProperty('passwordHash')

    const stored = await db.users.findOne({ _id: new ObjectId(created.id) })
    expect(stored?.passwordHash).not.toBe('newpassword123')
    expect(await verifyPassword('newpassword123', stored!.passwordHash)).toBe(true)
  })

  it('rejects duplicate email with CONFLICT', async () => {
    await expect(
      service.createUser({
        name: 'Duplicate',
        email: 'alpha@test.local',
        password: 'password123',
        role: 'doctor',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('rejects assigning a doctor to non-patient or assigning a non-doctor id', async () => {
    await expect(
      service.createUser({
        name: 'Bad Doctor',
        email: 'baddoc@test.local',
        password: 'password123',
        role: 'doctor',
        assignedDoctorId: doctorA.toHexString(),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    await expect(
      service.createUser({
        name: 'Bad Patient',
        email: 'badpat@test.local',
        password: 'password123',
        role: 'patient',
        assignedDoctorId: patient1.toHexString(),
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})

describe('admin.assignDoctor', () => {
  it('reassigns and unassigns a patient’s primary doctor', async () => {
    const reassigned = await service.assignDoctor({
      patientId: patient1.toHexString(),
      doctorId: doctorB.toHexString(),
    })
    expect(reassigned.assignedDoctorId).toBe(doctorB.toHexString())
    expect(reassigned.assignedDoctorName).toBe('Dr. Beta')

    const unassigned = await service.assignDoctor({
      patientId: patient1.toHexString(),
      doctorId: null,
    })
    expect(unassigned.assignedDoctorId).toBeNull()
    expect(unassigned.assignedDoctorName).toBeNull()
  })

  it('rejects unknown patient, non-patient target, or non-doctor assignee', async () => {
    await expect(
      service.assignDoctor({ patientId: new ObjectId().toHexString(), doctorId: doctorA.toHexString() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await expect(
      service.assignDoctor({ patientId: doctorA.toHexString(), doctorId: doctorB.toHexString() }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    await expect(
      service.assignDoctor({ patientId: patient1.toHexString(), doctorId: adminId.toHexString() }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})
