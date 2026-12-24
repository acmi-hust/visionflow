import { oc } from '@orpc/contract'
import { z } from 'zod'
import { idSchema } from './common'

export const exerciseTypeSchema = z.enum(['hand_open_close', 'thumb_opposition'])
export type ExerciseType = z.infer<typeof exerciseTypeSchema>

/**
 * Two thresholds instead of one (hysteresis): the hand must clearly enter a pose and
 * clearly leave it before a rep counts, so jitter around one value is not counted twice.
 *
 * | exerciseType     | measured value                       | enter   | exit    |
 * | ---------------- | ------------------------------------ | ------- | ------- |
 * | hand_open_close  | openness, 0 (fist) to 1 (open)       | >= 0.72 | <= 0.35 |
 * | thumb_opposition | thumb-to-fingertip distance / palm   | <= 0.25 | >= 0.40 |
 */
export const evaluationRulesSchema = z.object({
  enterThreshold: z.number().min(0),
  exitThreshold: z.number().min(0),
  /** Below this tracking score the evaluator pauses and counts nothing (BRD §3.4). */
  minTrackingScore: z.number().min(0).max(1),
})
export type EvaluationRules = z.infer<typeof evaluationRulesSchema>

/** The video file is in Cloudflare R2. MongoDB keeps only its keys and processing status. */
export const referenceVideoSchema = z.object({
  objectKey: z.string(),
  thumbnailKey: z.string().nullable(),
  status: z.enum(['processing', 'ready', 'failed']),
})

export const exerciseSchema = z.object({
  id: idSchema,
  /** null = default exercise that every doctor can use. */
  doctorId: idSchema.nullable(),
  name: z.string().min(1).max(100),
  description: z.string().max(2000),
  exerciseType: exerciseTypeSchema,
  referenceVideo: referenceVideoSchema.nullable(),
  evaluationRules: evaluationRulesSchema,
  createdAt: z.date(),
})
export type Exercise = z.infer<typeof exerciseSchema>

export const VIDEO_CONTENT_TYPE = 'video/mp4'
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024

export const exerciseItemSchema = exerciseSchema.extend({
  videoUrl: z.string().nullable(),
  // 0 for default exercises
  activeAssignmentCount: z.int().min(0),
})
export type ExerciseItem = z.infer<typeof exerciseItemSchema>

const exerciseFieldsSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000),
  exerciseType: exerciseTypeSchema,
})

export const createExerciseInputSchema = exerciseFieldsSchema
export const updateExerciseInputSchema = exerciseFieldsSchema.partial().extend({ id: idSchema })

export const requestVideoUploadInputSchema = z.object({
  id: idSchema,
  contentType: z.literal(VIDEO_CONTENT_TYPE),
  sizeBytes: z.int().min(1).max(MAX_VIDEO_BYTES),
})

export const videoUploadSchema = z.object({
  uploadUrl: z.string(),
  headers: z.record(z.string(), z.string()),
  objectKey: z.string(),
  expiresAt: z.date(),
})
export type VideoUpload = z.infer<typeof videoUploadSchema>

export const confirmVideoUploadInputSchema = z.object({
  id: idSchema,
  objectKey: z.string().max(200),
})

export const exercisesContract = {
  list: oc
    .route({ method: 'GET', path: '/exercises', summary: 'Default exercises and my own', tags: ['exercises'] })
    .output(z.array(exerciseItemSchema)),

  getById: oc
    .route({ method: 'GET', path: '/exercises/{id}', summary: 'One exercise I can use', tags: ['exercises'] })
    .input(z.object({ id: idSchema }))
    .output(exerciseItemSchema),

  create: oc
    .route({ method: 'POST', path: '/exercises', summary: 'Create a custom exercise', tags: ['exercises'] })
    .input(createExerciseInputSchema)
    .output(exerciseItemSchema),

  update: oc
    .route({ method: 'PATCH', path: '/exercises/{id}', summary: 'Update my custom exercise', tags: ['exercises'] })
    .input(updateExerciseInputSchema)
    .output(exerciseItemSchema),

  remove: oc
    .route({ method: 'DELETE', path: '/exercises/{id}', summary: 'Delete my custom exercise', tags: ['exercises'] })
    .input(z.object({ id: idSchema }))
    .output(z.object({ id: idSchema })),

  requestVideoUpload: oc
    .route({
      method: 'POST',
      path: '/exercises/{id}/video-upload',
      summary: 'Get a presigned URL to upload the reference video to R2',
      tags: ['exercises'],
    })
    .input(requestVideoUploadInputSchema)
    .output(videoUploadSchema),

  confirmVideoUpload: oc
    .route({
      method: 'POST',
      path: '/exercises/{id}/video',
      summary: 'Attach the uploaded video to the exercise',
      tags: ['exercises'],
    })
    .input(confirmVideoUploadInputSchema)
    .output(exerciseItemSchema),
}
