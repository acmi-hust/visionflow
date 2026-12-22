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

/** Issue #13: add list, create, update. */
export const exercisesContract = {}
