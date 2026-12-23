import type { Assignment } from '@visionflow/shared'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/*
 * Issue #12 integration test on a real, throwaway MongoDB (mongodb-memory-server), so it also
 * runs in CI where there is no database. Main check: doctor A can never see or change the
 * patients of doctor B (anti-IDOR, BRD §3.5).
 */

let mongo: MongoMemoryServer
let service: typeof import('./patients.service')
let db: typeof import('../../db/collections')
let closeDb: () => Promise<void>

const doctorA = new ObjectId()
const doctorB = new ObjectId()
const patientA1 = new ObjectId()
const patientA2 = new ObjectId()
const patientB1 = new ObjectId()
const assignmentA1 = new ObjectId()
const assignmentB1 = new ObjectId()
const NOW = new Date('2026-12-24T05:00:00Z') // 12:00 in Vietnam

const snapshot: Assignment['exerciseSnapshot'] = {
  name: 'Hand Open–Close',
  description: '',
  exerciseType: 'hand_open_close',
  referenceVideo: null,
  evaluationRules: { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 },
}

function user(_id: ObjectId, name: string, role: 'doctor' | 'patient', assignedDoctorId: ObjectId | null) {
  return { _id, name, email: `${name.toLowerCase().replaceAll(' ', '.')}@test.local`, role, assignedDoctorId, passwordHash: 'x', createdAt: NOW }
}

function completedSession(patientId: ObjectId, doctorId: ObjectId, assignmentId: ObjectId, repCount: number, endTime: Date) {
  return {
    _id: new ObjectId(),
    assignmentId,
    patientId,
    doctorId,
    mode: 'self_guided' as const,
    consent: { livestreamConsent: false, storageConsent: false, updatedAt: endTime },
    resultMetrics: { repCount, durationSeconds: 60, validTrackingRatio: 1 },
    motionRecord: null,
    startTime: endTime,
    endTime,
    status: 'completed' as const,
    createdAt: endTime,
  }
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  // env.ts reads MONGODB_URI when first imported, so point it at the test server first.
  process.env.MONGODB_URI = mongo.getUri('visionflow-test')
  service = await import('./patients.service')
  db = await import('../../db/collections')
  const { mongoClient } = await import('../../db/client')
  closeDb = () => mongoClient.close()

  await db.users.insertMany([
    user(doctorA, 'Doctor A', 'doctor', null),
    user(doctorB, 'Doctor B', 'doctor', null),
    user(patientA1, 'Patient A1', 'patient', doctorA),
    user(patientA2, 'Patient A2', 'patient', doctorA),
    user(patientB1, 'Patient B1', 'patient', doctorB),
  ])
  const configuration = { targetHand: 'right' as const, repetitions: 10, sets: 2, holdSeconds: 0 }
  await db.assignments.insertMany([
    { _id: assignmentA1, exerciseId: new ObjectId(), doctorId: doctorA, patientId: patientA1, exerciseSnapshot: snapshot, configuration, status: 'active', createdAt: NOW },
    { _id: assignmentB1, exerciseId: new ObjectId(), doctorId: doctorB, patientId: patientB1, exerciseSnapshot: snapshot, configuration, status: 'active', createdAt: NOW },
  ])
  await db.sessions.insertMany([
    // 20 of 20 reps = 100%, today
    completedSession(patientA1, doctorA, assignmentA1, 20, new Date('2026-12-24T03:00:00Z')),
    // 10 of 20 reps = 50%, 10 days ago: counts in the average, not in the 7-day chart
    completedSession(patientA1, doctorA, assignmentA1, 10, new Date('2026-12-14T03:00:00Z')),
    completedSession(patientB1, doctorB, assignmentB1, 20, new Date('2026-12-24T03:00:00Z')),
  ])
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

describe('patients.listMine', () => {
  it('returns only the logged-in doctor’s patients', async () => {
    const pageA = await service.listMyPatients(doctorA, { page: 1, pageSize: 20 })
    expect(pageA.items.map((patient) => patient.name)).toEqual(['Patient A1', 'Patient A2'])
    expect(pageA.total).toBe(2)

    const pageB = await service.listMyPatients(doctorB, { page: 1, pageSize: 20 })
    expect(pageB.items.map((patient) => patient.name)).toEqual(['Patient B1'])
  })

  it('searches only inside the doctor’s own patients, and treats the text literally', async () => {
    expect((await service.listMyPatients(doctorA, { search: 'b1', page: 1, pageSize: 20 })).total).toBe(0)
    expect((await service.listMyPatients(doctorA, { search: 'a2', page: 1, pageSize: 20 })).total).toBe(1)
    expect((await service.listMyPatients(doctorA, { search: '.*', page: 1, pageSize: 20 })).total).toBe(0)
  })

  it('pages the list', async () => {
    const page2 = await service.listMyPatients(doctorA, { page: 2, pageSize: 1 })
    expect(page2.items.map((patient) => patient.name)).toEqual(['Patient A2'])
    expect(page2.total).toBe(2)
  })

  it('reports progress: active assignments, last session and completion', async () => {
    const [a1] = (await service.listMyPatients(doctorA, { page: 1, pageSize: 1 })).items
    expect(a1).toMatchObject({ activeAssignmentCount: 1, completionRate: 0.75 })
    expect(a1?.lastSessionAt).toEqual(new Date('2026-12-24T03:00:00Z'))
  })
})

describe('patients.getById', () => {
  it('returns my patient with the assigned exercises', async () => {
    const detail = await service.getMyPatient(doctorA, patientA1.toHexString())
    expect(detail).toMatchObject({ name: 'Patient A1', completedSessionCount: 2, completionRate: 0.75 })
    expect(detail.assignments).toHaveLength(1)
    expect(detail.assignments[0]).toMatchObject({ exerciseName: 'Hand Open–Close', configuration: { repetitions: 10, sets: 2 } })
    expect(detail).not.toHaveProperty('passwordHash')
  })

  it('answers NOT_FOUND for another doctor’s patient, a doctor id or an unknown id', async () => {
    for (const id of [patientB1, doctorB, new ObjectId()]) {
      await expect(service.getMyPatient(doctorA, id.toHexString())).rejects.toMatchObject({ code: 'NOT_FOUND' })
    }
  })
})

describe('patients.update', () => {
  it('cannot rename another doctor’s patient', async () => {
    await expect(service.updateMyPatient(doctorA, patientB1.toHexString(), 'Hacked')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect((await db.users.findOne({ _id: patientB1 }))?.name).toBe('Patient B1')
  })

  it('renames my own patient', async () => {
    const updated = await service.updateMyPatient(doctorA, patientA2.toHexString(), 'Patient A2 Renamed')
    expect(updated.name).toBe('Patient A2 Renamed')
    await service.updateMyPatient(doctorA, patientA2.toHexString(), 'Patient A2')
  })
})

describe('patients.dashboard', () => {
  it('counts only my patients and splits the last 7 days by Vietnam date', async () => {
    const dashboard = await service.getDoctorDashboard(doctorA, NOW)
    expect(dashboard).toMatchObject({
      patientCount: 2,
      activeAssignmentCount: 1,
      completedSessionsLast7Days: 1,
      averageCompletionRate: 0.75,
    })
    expect(dashboard.completionByDay.map((day) => day.date)).toEqual([
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
    ])
    expect(dashboard.completionByDay.at(-1)?.completionRate).toBe(1)
    expect(dashboard.completionByDay[0]?.completionRate).toBeNull()
  })
})

describe('helpers', () => {
  it('caps completion at 100% when the patient does extra reps', () => {
    const configuration = { targetHand: 'left' as const, repetitions: 5, sets: 2, holdSeconds: 0 }
    expect(service.sessionCompletion(5, configuration)).toBe(0.5)
    expect(service.sessionCompletion(30, configuration)).toBe(1)
  })

  it('uses Vietnam time for dates', () => {
    expect(service.vietnamDateKey(new Date('2026-12-23T17:30:00Z'))).toBe('2026-12-24')
  })
})

describe('patients router', () => {
  it('rejects calls without a login session', async () => {
    const { call } = await import('@orpc/server')
    const { patientsRouter } = await import('./patients.router')
    await expect(
      call(patientsRouter.listMine, {}, { context: { hono: {} as never } }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})
