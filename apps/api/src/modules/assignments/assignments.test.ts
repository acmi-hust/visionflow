import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../storage/r2', () => ({
  isStorageConfigured: () => true,
  presignDownload: async (key: string) => `https://r2.test/bucket/${key}?X-Amz-Signature=x`,
}))

let mongo: MongoMemoryServer
let service: typeof import('./assignments.service')
let exercisesService: typeof import('../exercises/exercises.service')
let db: typeof import('../../db/collections')
let closeDb: () => Promise<void>

const doctorA = new ObjectId()
const doctorB = new ObjectId()
const patientA1 = new ObjectId()
const patientA2 = new ObjectId()
const patientB1 = new ObjectId()
const defaultHand = new ObjectId()
const exerciseB = new ObjectId()
const HAND_RULES = { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 }
const configuration = { targetHand: 'right' as const, repetitions: 10, sets: 2, holdSeconds: 2 }

function user(_id: ObjectId, name: string, role: 'doctor' | 'patient', assignedDoctorId: ObjectId | null) {
  return { _id, name, email: `${name.toLowerCase().replaceAll(' ', '.')}@test.local`, role, assignedDoctorId, passwordHash: 'x', createdAt: new Date() }
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongo.getUri('visionflow-test')
  service = await import('./assignments.service')
  exercisesService = await import('../exercises/exercises.service')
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
  const base = { description: '', referenceVideo: null, evaluationRules: HAND_RULES, createdAt: new Date() }
  await db.exercises.insertMany([
    { _id: defaultHand, doctorId: null, name: 'Hand Open–Close', exerciseType: 'hand_open_close', ...base },
    { _id: new ObjectId(), doctorId: null, name: 'Thumb Opposition', exerciseType: 'thumb_opposition', ...base },
    { _id: exerciseB, doctorId: doctorB, name: 'Bài của B', exerciseType: 'hand_open_close', ...base },
  ])
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

describe('assignments.create', () => {
  it('creates one assignment per patient with a snapshot and the configuration', async () => {
    const created = await service.createAssignments(doctorA, {
      exerciseId: defaultHand.toHexString(),
      patientIds: [patientA1.toHexString(), patientA2.toHexString()],
      configuration,
    })
    expect(created).toHaveLength(2)
    expect(created[0]).toMatchObject({
      doctorId: doctorA.toHexString(),
      patientId: patientA1.toHexString(),
      status: 'active',
      configuration,
      exerciseSnapshot: { name: 'Hand Open–Close', exerciseType: 'hand_open_close', evaluationRules: HAND_RULES, referenceVideo: null },
    })
  })

  it('keeps the snapshot when the exercise is edited or gets a new video later (ADR-002)', async () => {
    const exercise = await exercisesService.createExercise(doctorA, { name: 'Bản gốc', description: 'Mô tả gốc', exerciseType: 'hand_open_close' })
    const firstVideo = { objectKey: `exercises/${exercise.id}/first.mp4`, thumbnailKey: null, status: 'ready' as const }
    await db.exercises.updateOne({ _id: new ObjectId(exercise.id) }, { $set: { referenceVideo: firstVideo } })
    const [assignment] = await service.createAssignments(doctorA, { exerciseId: exercise.id, patientIds: [patientA1.toHexString()], configuration })

    await exercisesService.updateExercise(doctorA, { id: exercise.id, name: 'Đã sửa', description: 'Mô tả mới', exerciseType: 'thumb_opposition' })
    await db.exercises.updateOne({ _id: new ObjectId(exercise.id) }, { $set: { 'referenceVideo.objectKey': `exercises/${exercise.id}/second.mp4` } })

    const stored = await db.assignments.findOne({ _id: new ObjectId(assignment!.id) })
    expect(stored?.exerciseSnapshot).toEqual({
      name: 'Bản gốc',
      description: 'Mô tả gốc',
      exerciseType: 'hand_open_close',
      referenceVideo: firstVideo,
      evaluationRules: HAND_RULES,
    })
  })

  it('creates nothing if one patient belongs to another doctor', async () => {
    const before = await db.assignments.countDocuments()
    await expect(
      service.createAssignments(doctorA, {
        exerciseId: defaultHand.toHexString(),
        patientIds: [patientA1.toHexString(), patientB1.toHexString()],
        configuration,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await db.assignments.countDocuments()).toBe(before)
  })

  it('answers NOT_FOUND for another doctor’s exercise and for a doctor id used as a patient', async () => {
    await expect(
      service.createAssignments(doctorA, { exerciseId: exerciseB.toHexString(), patientIds: [patientA1.toHexString()], configuration }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      service.createAssignments(doctorA, { exerciseId: defaultHand.toHexString(), patientIds: [doctorB.toHexString()], configuration }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('refuses an exercise whose video is still processing', async () => {
    const exercise = await exercisesService.createExercise(doctorA, { name: 'Video chưa xong', description: '', exerciseType: 'hand_open_close' })
    await db.exercises.updateOne(
      { _id: new ObjectId(exercise.id) },
      { $set: { referenceVideo: { objectKey: `exercises/${exercise.id}/x.mp4`, thumbnailKey: null, status: 'processing' } } },
    )
    await expect(
      service.createAssignments(doctorA, { exerciseId: exercise.id, patientIds: [patientA1.toHexString()], configuration }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})

describe('assignments.update and cancel', () => {
  async function assignToA1() {
    const [created] = await service.createAssignments(doctorA, {
      exerciseId: defaultHand.toHexString(),
      patientIds: [patientA1.toHexString()],
      configuration,
      allowDuplicate: true,
    })
    return created!
  }

  it('warns when a patient already has the exercise, and assigns again when allowed', async () => {
    const [p1, p2] = [new ObjectId(), new ObjectId()]
    await db.users.insertMany([user(p1, 'Patient C1', 'patient', doctorA), user(p2, 'Patient C2', 'patient', doctorA)])
    const exerciseId = defaultHand.toHexString()
    await service.createAssignments(doctorA, { exerciseId, patientIds: [p1.toHexString()], configuration })

    const input = { exerciseId, patientIds: [p1.toHexString(), p2.toHexString()], configuration }
    await expect(service.createAssignments(doctorA, input)).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { duplicatePatientIds: [p1.toHexString()] },
    })
    await expect(service.createAssignments(doctorA, { ...input, allowDuplicate: true })).resolves.toHaveLength(2)
  })

  it('replaces the assignment with the new settings and the same snapshot; past sessions keep the old one', async () => {
    const old = await assignToA1()
    const sessionId = new ObjectId()
    await db.sessions.insertOne({
      _id: sessionId,
      assignmentId: new ObjectId(old.id),
      patientId: patientA1,
      doctorId: doctorA,
      mode: 'self_guided',
      consent: { livestreamConsent: false, storageConsent: false, updatedAt: new Date() },
      resultMetrics: { repCount: 20, durationSeconds: 60, validTrackingRatio: 1 },
      motionRecord: null,
      startTime: new Date(),
      endTime: new Date(),
      status: 'completed',
      createdAt: new Date(),
    })

    const newSettings = { targetHand: 'left' as const, repetitions: 15, sets: 3, holdSeconds: 5 }
    const updated = await service.updateAssignment(doctorA, { id: old.id, configuration: newSettings })

    expect(updated.id).not.toBe(old.id)
    expect(updated).toMatchObject({ status: 'active', configuration: newSettings, exerciseSnapshot: old.exerciseSnapshot, patientId: old.patientId })
    expect((await db.assignments.findOne({ _id: new ObjectId(old.id) }))?.status).toBe('cancelled')
    expect((await db.assignments.findOne({ _id: new ObjectId(old.id) }))?.configuration).toEqual(configuration)
    expect((await db.sessions.findOne({ _id: sessionId }))?.assignmentId.toHexString()).toBe(old.id)
  })

  it('cancels an assignment; the patient no longer sees it', async () => {
    const created = await assignToA1()
    const cancelled = await service.cancelAssignment(doctorA, created.id)
    expect(cancelled.status).toBe('cancelled')
    const mine = await service.listAssignmentsForPatient(patientA1)
    expect(mine.some((assignment) => assignment.id === created.id)).toBe(false)
  })

  it('answers CONFLICT for an assignment that is no longer active', async () => {
    const created = await assignToA1()
    await service.cancelAssignment(doctorA, created.id)
    await expect(service.cancelAssignment(doctorA, created.id)).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(service.updateAssignment(doctorA, { id: created.id, configuration })).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('answers NOT_FOUND to another doctor and changes nothing', async () => {
    const created = await assignToA1()
    await expect(service.cancelAssignment(doctorB, created.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.updateAssignment(doctorB, { id: created.id, configuration })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.cancelAssignment(doctorA, new ObjectId().toHexString())).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await db.assignments.findOne({ _id: new ObjectId(created.id) }))?.status).toBe('active')
  })

  it('lets the new doctor adjust after the patient is reassigned, and stops the old one', async () => {
    const created = await assignToA1()
    await db.users.updateOne({ _id: patientA1 }, { $set: { assignedDoctorId: doctorB } })
    try {
      await expect(service.cancelAssignment(doctorA, created.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
      await expect(service.cancelAssignment(doctorB, created.id)).resolves.toMatchObject({ status: 'cancelled' })
    } finally {
      await db.users.updateOne({ _id: patientA1 }, { $set: { assignedDoctorId: doctorA } })
    }
  })
})

describe('assignments.listForPatient', () => {
  it('lists only my assignments, newest first, without cancelled ones, with a video link', async () => {
    await db.assignments.updateMany({ patientId: patientA2 }, { $set: { status: 'cancelled' } })
    await service.createAssignments(doctorB, { exerciseId: exerciseB.toHexString(), patientIds: [patientB1.toHexString()], configuration })

    const mine = await service.listAssignmentsForPatient(patientA1)
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((assignment) => assignment.patientId === patientA1.toHexString())).toBe(true)
    expect(mine.map((assignment) => assignment.createdAt.getTime())).toEqual(
      [...mine].map((assignment) => assignment.createdAt.getTime()).sort((a, b) => b - a),
    )
    expect(mine.find((assignment) => assignment.exerciseSnapshot.name === 'Bản gốc')?.videoUrl).toContain('first.mp4')

    expect(await service.listAssignmentsForPatient(patientA2)).toEqual([])
  })
})

describe('assignments router', () => {
  it('rejects calls without a login session', async () => {
    const { call } = await import('@orpc/server')
    const { assignmentsRouter } = await import('./assignments.router')
    await expect(call(assignmentsRouter.listForPatient, undefined, { context: { hono: {} as never } })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })
})
