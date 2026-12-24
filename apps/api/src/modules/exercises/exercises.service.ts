import { randomUUID } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import {
  MAX_VIDEO_BYTES,
  VIDEO_CONTENT_TYPE,
  type EvaluationRules,
  type ExerciseItem,
  type ExerciseType,
  type VideoUpload,
  type createExerciseInputSchema,
  type updateExerciseInputSchema,
} from '@visionflow/shared'
import { ObjectId, type Filter } from 'mongodb'
import type { z } from 'zod'
import { assignments, exercises, type ExerciseDoc } from '../../db/collections'
import * as storage from '../../storage/r2'

const UPLOAD_URL_SECONDS = 10 * 60
export const VIDEO_URL_SECONDS = 60 * 60

function usableBy(doctorId: ObjectId): Filter<ExerciseDoc> {
  return { $or: [{ doctorId: null }, { doctorId }] }
}

function videoKeyPrefix(exerciseId: string): string {
  return `exercises/${exerciseId}/`
}

export async function videoUrlOf(video: ExerciseDoc['referenceVideo']): Promise<string | null> {
  if (video?.status !== 'ready' || !storage.isStorageConfigured()) return null
  return storage.presignDownload(video.objectKey, VIDEO_URL_SECONDS)
}

// defaults are shared by all doctors, so not counted
async function activeAssignmentCounts(docs: ExerciseDoc[]): Promise<Map<string, number>> {
  const ownIds = docs.filter((doc) => doc.doctorId !== null).map((doc) => doc._id)
  if (ownIds.length === 0) return new Map()
  const rows = await assignments
    .aggregate<{ _id: ObjectId; count: number }>([
      { $match: { exerciseId: { $in: ownIds }, status: 'active' } },
      { $group: { _id: '$exerciseId', count: { $sum: 1 } } },
    ])
    .toArray()
  return new Map(rows.map((row) => [row._id.toHexString(), row.count]))
}

async function toItem(doc: ExerciseDoc, counts?: Map<string, number>): Promise<ExerciseItem> {
  const activeCounts = counts ?? (await activeAssignmentCounts([doc]))
  return {
    id: doc._id.toHexString(),
    doctorId: doc.doctorId?.toHexString() ?? null,
    name: doc.name,
    description: doc.description,
    exerciseType: doc.exerciseType,
    referenceVideo: doc.referenceVideo,
    evaluationRules: doc.evaluationRules,
    createdAt: doc.createdAt,
    videoUrl: await videoUrlOf(doc.referenceVideo),
    activeAssignmentCount: activeCounts.get(doc._id.toHexString()) ?? 0,
  }
}

// Copy the rules from the default exercise of the same type
async function presetRules(exerciseType: ExerciseType): Promise<EvaluationRules> {
  const preset = await exercises.findOne({ doctorId: null, exerciseType }, { projection: { evaluationRules: 1 } })
  if (!preset) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: `No default exercise for ${exerciseType}` })
  return preset.evaluationRules
}

export async function findUsableExercise(doctorId: ObjectId, exerciseId: string): Promise<ExerciseDoc> {
  const doc = await exercises.findOne({ _id: new ObjectId(exerciseId), ...usableBy(doctorId) })
  if (!doc) throw new ORPCError('NOT_FOUND', { message: 'Exercise not found' })
  return doc
}

async function findOwnExercise(doctorId: ObjectId, exerciseId: string): Promise<ExerciseDoc> {
  const doc = await findUsableExercise(doctorId, exerciseId)
  if (doc.doctorId === null) throw new ORPCError('FORBIDDEN', { message: 'Default exercises cannot be changed' })
  return doc
}

export async function listExercises(doctorId: ObjectId): Promise<ExerciseItem[]> {
  const docs = await exercises.find(usableBy(doctorId)).sort({ doctorId: 1, createdAt: -1, _id: -1 }).toArray()
  const counts = await activeAssignmentCounts(docs)
  return Promise.all(docs.map((doc) => toItem(doc, counts)))
}

export async function getExercise(doctorId: ObjectId, exerciseId: string): Promise<ExerciseItem> {
  return toItem(await findUsableExercise(doctorId, exerciseId))
}

export async function createExercise(
  doctorId: ObjectId,
  input: z.output<typeof createExerciseInputSchema>,
): Promise<ExerciseItem> {
  const doc: ExerciseDoc = {
    _id: new ObjectId(),
    doctorId,
    name: input.name,
    description: input.description,
    exerciseType: input.exerciseType,
    referenceVideo: null,
    evaluationRules: await presetRules(input.exerciseType),
    createdAt: new Date(),
  }
  await exercises.insertOne(doc)
  return toItem(doc, new Map())
}

export async function updateExercise(
  doctorId: ObjectId,
  input: z.output<typeof updateExerciseInputSchema>,
): Promise<ExerciseItem> {
  const current = await findOwnExercise(doctorId, input.id)
  const changes: Partial<ExerciseDoc> = {}
  if (input.name !== undefined) changes.name = input.name
  if (input.description !== undefined) changes.description = input.description
  if (input.exerciseType !== undefined && input.exerciseType !== current.exerciseType) {
    changes.exerciseType = input.exerciseType
    changes.evaluationRules = await presetRules(input.exerciseType)
  }
  const updated = await exercises.findOneAndUpdate(
    { _id: current._id, doctorId },
    { $set: changes },
    { returnDocument: 'after' },
  )
  if (!updated) throw new ORPCError('NOT_FOUND', { message: 'Exercise not found' })
  return toItem(updated)
}

// Keep the video in R2, old assignments still use it
export async function removeExercise(doctorId: ObjectId, exerciseId: string): Promise<{ id: string }> {
  const current = await findOwnExercise(doctorId, exerciseId)
  await exercises.deleteOne({ _id: current._id, doctorId })
  return { id: exerciseId }
}

function requireStorage() {
  if (!storage.isStorageConfigured()) {
    throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'File storage is not configured' })
  }
}

// New key every time so old assignments keep their video
export async function requestVideoUpload(doctorId: ObjectId, exerciseId: string): Promise<VideoUpload> {
  requireStorage()
  await findOwnExercise(doctorId, exerciseId)
  const objectKey = `${videoKeyPrefix(exerciseId)}${randomUUID()}.mp4`
  const { url, headers } = await storage.presignUpload(objectKey, VIDEO_CONTENT_TYPE, UPLOAD_URL_SECONDS)
  return { uploadUrl: url, headers, objectKey, expiresAt: new Date(Date.now() + UPLOAD_URL_SECONDS * 1000) }
}

const OBJECT_KEY_PATTERN = /^exercises\/[0-9a-f]{24}\/[0-9a-f-]{36}\.mp4$/

// Presigned URL can't limit size, so check the file after upload
export async function confirmVideoUpload(doctorId: ObjectId, exerciseId: string, objectKey: string): Promise<ExerciseItem> {
  requireStorage()
  const current = await findOwnExercise(doctorId, exerciseId)
  if (!objectKey.startsWith(videoKeyPrefix(exerciseId)) || !OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new ORPCError('BAD_REQUEST', { message: 'This file does not belong to the exercise' })
  }

  const uploaded = await storage.headObject(objectKey)
  if (!uploaded) throw new ORPCError('BAD_REQUEST', { message: 'The file was not uploaded' })
  if (uploaded.sizeBytes > MAX_VIDEO_BYTES || uploaded.contentType !== VIDEO_CONTENT_TYPE) {
    await storage.deleteObject(objectKey)
    throw new ORPCError('BAD_REQUEST', { message: 'The video must be MP4 and at most 50 MB' })
  }

  // TODO week 3: 'processing' + FFmpeg job
  const updated = await exercises.findOneAndUpdate(
    { _id: current._id, doctorId },
    { $set: { referenceVideo: { objectKey, thumbnailKey: null, status: 'ready' } } },
    { returnDocument: 'after' },
  )
  if (!updated) throw new ORPCError('NOT_FOUND', { message: 'Exercise not found' })
  return toItem(updated)
}
