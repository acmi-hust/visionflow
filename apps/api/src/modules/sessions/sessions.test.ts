import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let mongo: MongoMemoryServer
let service: typeof import('./sessions.service')
let patientsService: typeof import('../patients/patients.service')
let db: typeof import('../../db/collections')
let closeDb: () => Promise<void>

const doctor = new ObjectId()
const patient = new ObjectId()
const otherPatient = new ObjectId()
const configuration = { targetHand: 'right' as const, repetitions: 10, sets: 2, holdSeconds: 0 }
const snapshot = {
  name: 'Thumb Opposition',
  description: '',
  exerciseType: 'thumb_opposition' as const,
  referenceVideo: null,
  evaluationRules: { enterThreshold: 0.3, exitThreshold: 0.45, minTrackingScore: 0.5 },
}
const noConsent = { livestreamConsent: false, storageConsent: false }
const metrics = { repCount: 15, durationSeconds: 0, validTrackingRatio: 0.9 }

function user(_id: ObjectId, name: string, role: 'doctor' | 'patient', assignedDoctorId: ObjectId | null) {
  return { _id, name, email: `${name.toLowerCase().replaceAll(' ', '.')}@test.local`, role, assignedDoctorId, passwordHash: 'x', createdAt: new Date() }
}

async function assignment(patientId: ObjectId, status: 'active' | 'completed' | 'cancelled' = 'active'): Promise<string> {
  const _id = new ObjectId()
  await db.assignments.insertOne({
    _id,
    exerciseId: new ObjectId(),
    doctorId: doctor,
    patientId,
    exerciseSnapshot: snapshot,
    configuration,
    status,
    createdAt: new Date(),
  })
  return _id.toHexString()
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongo.getUri('visionflow-test')
  service = await import('./sessions.service')
  patientsService = await import('../patients/patients.service')
  db = await import('../../db/collections')
  const { mongoClient } = await import('../../db/client')
  closeDb = () => mongoClient.close()

  await db.users.insertMany([
    user(doctor, 'Doctor', 'doctor', null),
    user(patient, 'Patient', 'patient', doctor),
    user(otherPatient, 'Other Patient', 'patient', doctor),
  ])
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

describe('sessions.create', () => {
  it('starts a self-guided session now when the patient does not agree to livestream', async () => {
    const assignmentId = await assignment(patient)
    const session = await service.createSession(patient, { assignmentId, livestreamConsent: false, storageConsent: true })
    expect(session).toMatchObject({
      assignmentId,
      patientId: patient.toHexString(),
      doctorId: doctor.toHexString(),
      mode: 'self_guided',
      status: 'active',
      consent: { livestreamConsent: false, storageConsent: true },
      resultMetrics: null,
      motionRecord: null,
      endTime: null,
    })
    expect(session.startTime).toEqual(session.createdAt)
    expect(await db.sessions.countDocuments({ _id: new ObjectId(session.id) })).toBe(1)
  })

  it('makes a supervised session wait for the doctor when the patient agrees to livestream', async () => {
    const session = await service.createSession(patient, { assignmentId: await assignment(patient), livestreamConsent: true, storageConsent: false })
    expect(session).toMatchObject({ mode: 'supervised', status: 'waiting', startTime: null })
  })

  it('answers NOT_FOUND for an assignment of another patient or one that does not exist', async () => {
    const theirs = await assignment(otherPatient)
    await expect(service.createSession(patient, { assignmentId: theirs, ...noConsent })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.createSession(patient, { assignmentId: new ObjectId().toHexString(), ...noConsent })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('answers CONFLICT for an assignment that is no longer active', async () => {
    for (const status of ['cancelled', 'completed'] as const) {
      const assignmentId = await assignment(patient, status)
      await expect(service.createSession(patient, { assignmentId, ...noConsent })).rejects.toMatchObject({ code: 'CONFLICT' })
    }
  })
})

describe('sessions.updateConsent', () => {
  it('stores the new answers and keeps the mode chosen at create', async () => {
    const created = await service.createSession(patient, { assignmentId: await assignment(patient), livestreamConsent: true, storageConsent: true })
    const updated = await service.updateSessionConsent(patient, { id: created.id, livestreamConsent: false, storageConsent: true })
    expect(updated).toMatchObject({ mode: 'supervised', status: 'waiting', consent: { livestreamConsent: false, storageConsent: true } })
    expect(updated.consent.updatedAt.getTime()).toBeGreaterThanOrEqual(created.consent.updatedAt.getTime())
    expect((await db.sessions.findOne({ _id: new ObjectId(created.id) }))?.consent).toEqual(updated.consent)
  })

  it('answers NOT_FOUND to another patient and CONFLICT once the session is completed', async () => {
    const created = await service.createSession(patient, { assignmentId: await assignment(patient), ...noConsent })
    await expect(service.updateSessionConsent(otherPatient, { id: created.id, ...noConsent })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await service.completeSession(patient, { id: created.id, resultMetrics: metrics })
    await expect(service.updateSessionConsent(patient, { id: created.id, ...noConsent })).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})

describe('sessions.complete', () => {
  it('stores the results; the doctor’s patient statistics count the session', async () => {
    const created = await service.createSession(otherPatient, { assignmentId: await assignment(otherPatient), ...noConsent })
    const completed = await service.completeSession(otherPatient, { id: created.id, resultMetrics: metrics })
    expect(completed).toMatchObject({ status: 'completed', resultMetrics: metrics, startTime: created.startTime })
    expect(completed.endTime!.getTime()).toBeGreaterThanOrEqual(created.startTime!.getTime())

    const detail = await patientsService.getMyPatient(doctor, otherPatient.toHexString())
    expect(detail.completedSessionCount).toBe(1)
    expect(detail.completionRate).toBe(15 / 20)
    expect(detail.lastSessionAt).toEqual(completed.endTime)
  })

  it('completes a supervised session the doctor never joined, from the time it was created', async () => {
    const created = await service.createSession(patient, { assignmentId: await assignment(patient), livestreamConsent: true, storageConsent: false })
    const completed = await service.completeSession(patient, { id: created.id, resultMetrics: metrics })
    expect(completed).toMatchObject({ status: 'completed', startTime: created.createdAt })
  })

  it('accepts the duration of the session plus the tolerance, and refuses a longer one', async () => {
    const created = await service.createSession(patient, { assignmentId: await assignment(patient), ...noConsent })
    const startedAt = new Date(Date.now() - 60_000)
    await db.sessions.updateOne({ _id: new ObjectId(created.id) }, { $set: { startTime: startedAt } })

    const tooLong = { ...metrics, durationSeconds: 60 + service.DURATION_TOLERANCE_SECONDS + 2 }
    await expect(service.completeSession(patient, { id: created.id, resultMetrics: tooLong })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect((await db.sessions.findOne({ _id: new ObjectId(created.id) }))?.status).toBe('active')

    const ok = { ...metrics, durationSeconds: 60 + service.DURATION_TOLERANCE_SECONDS - 1 }
    await expect(service.completeSession(patient, { id: created.id, resultMetrics: ok })).resolves.toMatchObject({ status: 'completed' })
  })

  it('answers CONFLICT the second time and NOT_FOUND to another patient', async () => {
    const created = await service.createSession(patient, { assignmentId: await assignment(patient), ...noConsent })
    await expect(service.completeSession(otherPatient, { id: created.id, resultMetrics: metrics })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await service.completeSession(patient, { id: created.id, resultMetrics: metrics })
    await expect(service.completeSession(patient, { id: created.id, resultMetrics: metrics })).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})

describe('sessions router', () => {
  it('rejects calls without a login session', async () => {
    const { call } = await import('@orpc/server')
    const { sessionsRouter } = await import('./sessions.router')
    const input = { assignmentId: new ObjectId().toHexString(), ...noConsent }
    await expect(call(sessionsRouter.create, input, { context: { hono: {} as never } })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})
