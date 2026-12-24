import { MongoMemoryServer } from 'mongodb-memory-server'
import { ObjectId } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({
  configured: true,
  head: null as { sizeBytes: number; contentType: string } | null,
  deleted: [] as string[],
}))

vi.mock('../../storage/r2', () => ({
  isStorageConfigured: () => storage.configured,
  presignUpload: async (key: string, contentType: string) => ({
    url: `https://r2.test/bucket/${key}?X-Amz-Signature=x`,
    headers: { 'content-type': contentType },
  }),
  presignDownload: async (key: string) => `https://r2.test/bucket/${key}?X-Amz-Signature=x`,
  headObject: async () => storage.head,
  deleteObject: async (key: string) => {
    storage.deleted.push(key)
  },
}))

let mongo: MongoMemoryServer
let service: typeof import('./exercises.service')
let db: typeof import('../../db/collections')
let closeDb: () => Promise<void>

const doctorA = new ObjectId()
const doctorB = new ObjectId()
const defaultHand = new ObjectId()
const exerciseB = new ObjectId()
const HAND_RULES = { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 }
const THUMB_RULES = { enterThreshold: 0.25, exitThreshold: 0.4, minTrackingScore: 0.5 }

beforeAll(async () => {
  mongo = await MongoMemoryServer.create()
  process.env.MONGODB_URI = mongo.getUri('visionflow-test')
  service = await import('./exercises.service')
  db = await import('../../db/collections')
  const { mongoClient } = await import('../../db/client')
  closeDb = () => mongoClient.close()

  const base = { description: '', referenceVideo: null, createdAt: new Date('2026-12-01') }
  await db.exercises.insertMany([
    { _id: defaultHand, doctorId: null, name: 'Hand Open–Close', exerciseType: 'hand_open_close', evaluationRules: HAND_RULES, ...base },
    { _id: new ObjectId(), doctorId: null, name: 'Thumb Opposition', exerciseType: 'thumb_opposition', evaluationRules: THUMB_RULES, ...base },
    { _id: exerciseB, doctorId: doctorB, name: 'Bài của B', exerciseType: 'hand_open_close', evaluationRules: HAND_RULES, ...base },
  ])
}, 120_000)

afterAll(async () => {
  await closeDb?.()
  await mongo?.stop()
})

beforeEach(() => {
  storage.configured = true
  storage.head = null
  storage.deleted = []
})

async function createMine(name = 'Bài của A') {
  return service.createExercise(doctorA, { name, description: 'Mở hết bàn tay rồi nắm lại.', exerciseType: 'hand_open_close' })
}

describe('exercises.create and list', () => {
  it('creates a custom exercise with the preset rules of its type', async () => {
    const created = await createMine()
    expect(created).toMatchObject({ doctorId: doctorA.toHexString(), referenceVideo: null, evaluationRules: HAND_RULES, videoUrl: null })
  })

  it('lists the defaults and my own, never another doctor’s', async () => {
    const names = (await service.listExercises(doctorA)).map((exercise) => exercise.name)
    expect(names.slice(0, 2).sort()).toEqual(['Hand Open–Close', 'Thumb Opposition'])
    expect(names).toContain('Bài của A')
    expect(names).not.toContain('Bài của B')
  })

  it('counts the active assignments of my exercises, never of the shared defaults', async () => {
    const created = await createMine('Đang được giao')
    const assignment = (exerciseId: ObjectId, status: 'active' | 'completed' | 'cancelled') => ({
      _id: new ObjectId(),
      exerciseId,
      doctorId: doctorA,
      patientId: new ObjectId(),
      exerciseSnapshot: { name: 'x', description: '', exerciseType: 'hand_open_close' as const, referenceVideo: null, evaluationRules: HAND_RULES },
      configuration: { targetHand: 'right' as const, repetitions: 10, sets: 2, holdSeconds: 2 },
      status,
      createdAt: new Date(),
    })
    const mine = new ObjectId(created.id)
    await db.assignments.insertMany([
      assignment(mine, 'active'),
      assignment(mine, 'active'),
      assignment(mine, 'cancelled'),
      assignment(mine, 'completed'),
      assignment(defaultHand, 'active'),
    ])

    const list = await service.listExercises(doctorA)
    expect(list.find((exercise) => exercise.id === created.id)?.activeAssignmentCount).toBe(2)
    expect(list.find((exercise) => exercise.id === defaultHand.toHexString())?.activeAssignmentCount).toBe(0)
    await expect(service.getExercise(doctorA, created.id)).resolves.toMatchObject({ activeAssignmentCount: 2 })
  })
})

describe('exercises access control', () => {
  it('answers NOT_FOUND for another doctor’s exercise, on every endpoint', async () => {
    const id = exerciseB.toHexString()
    await expect(service.getExercise(doctorA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.updateExercise(doctorA, { id, name: 'Đổi tên' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.removeExercise(doctorA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.requestVideoUpload(doctorA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await db.exercises.findOne({ _id: exerciseB }))?.name).toBe('Bài của B')
  })

  it('lets every doctor read a default exercise but nobody change it', async () => {
    const id = defaultHand.toHexString()
    await expect(service.getExercise(doctorA, id)).resolves.toMatchObject({ name: 'Hand Open–Close' })
    await expect(service.updateExercise(doctorA, { id, name: 'Đổi tên' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(service.removeExercise(doctorA, id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(service.requestVideoUpload(doctorA, id)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('exercises.update and remove', () => {
  it('updates my exercise; a new type brings that type’s preset rules', async () => {
    const created = await createMine('Trước khi sửa')
    const updated = await service.updateExercise(doctorA, { id: created.id, name: 'Sau khi sửa', exerciseType: 'thumb_opposition' })
    expect(updated).toMatchObject({ name: 'Sau khi sửa', exerciseType: 'thumb_opposition', evaluationRules: THUMB_RULES })
  })

  it('deletes my exercise', async () => {
    const created = await createMine('Sẽ xóa')
    await service.removeExercise(doctorA, created.id)
    await expect(service.getExercise(doctorA, created.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('reference video upload', () => {
  it('gives a presigned PUT for a new key under the exercise, typed video/mp4', async () => {
    const created = await createMine()
    const first = await service.requestVideoUpload(doctorA, created.id)
    const second = await service.requestVideoUpload(doctorA, created.id)
    expect(first.objectKey).toMatch(new RegExp(`^exercises/${created.id}/[0-9a-f-]{36}\\.mp4$`))
    expect(second.objectKey).not.toBe(first.objectKey)
    expect(first.headers).toEqual({ 'content-type': 'video/mp4' })
    expect(first.expiresAt.getTime()).toBeGreaterThan(Date.now())
  })

  it('attaches a valid upload as ready and returns a play link', async () => {
    const created = await createMine()
    const { objectKey } = await service.requestVideoUpload(doctorA, created.id)
    storage.head = { sizeBytes: 5_000_000, contentType: 'video/mp4' }
    const updated = await service.confirmVideoUpload(doctorA, created.id, objectKey)
    expect(updated.referenceVideo).toEqual({ objectKey, thumbnailKey: null, status: 'ready' })
    expect(updated.videoUrl).toContain(objectKey)
  })

  it('refuses a key of another exercise, a missing file, and deletes a file over 50 MB', async () => {
    const created = await createMine()
    const other = await createMine('Bài khác')
    const { objectKey: otherKey } = await service.requestVideoUpload(doctorA, other.id)
    await expect(service.confirmVideoUpload(doctorA, created.id, otherKey)).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    const { objectKey } = await service.requestVideoUpload(doctorA, created.id)
    await expect(service.confirmVideoUpload(doctorA, created.id, objectKey)).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    storage.head = { sizeBytes: 60 * 1024 * 1024, contentType: 'video/mp4' }
    await expect(service.confirmVideoUpload(doctorA, created.id, objectKey)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(storage.deleted).toEqual([objectKey])
    expect((await service.getExercise(doctorA, created.id)).referenceVideo).toBeNull()
  })

  it('answers SERVICE_UNAVAILABLE when R2 is not configured', async () => {
    const created = await createMine()
    storage.configured = false
    await expect(service.requestVideoUpload(doctorA, created.id)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
  })
})

describe('exercises router', () => {
  it('rejects calls without a login session', async () => {
    const { call } = await import('@orpc/server')
    const { exercisesRouter } = await import('./exercises.router')
    await expect(call(exercisesRouter.list, undefined, { context: { hono: {} as never } })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })
})
