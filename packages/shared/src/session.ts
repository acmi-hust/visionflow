import { oc } from '@orpc/contract'
import { z } from 'zod'
import { idSchema } from './common'

/** Two separate answers: agreeing to stream does not mean agreeing to store (BRD §3.5). */
export const sessionConsentSchema = z.object({
  livestreamConsent: z.boolean(),
  storageConsent: z.boolean(),
  updatedAt: z.date(),
})

export const resultMetricsSchema = z.object({
  repCount: z.int().min(0),
  durationSeconds: z.number().min(0),
  /** Share of frames with valid tracking, 0 to 1. */
  validTrackingRatio: z.number().min(0).max(1),
})
export type ResultMetrics = z.infer<typeof resultMetricsSchema>

/** The skeleton file is in Cloudflare R2. MongoDB keeps only this metadata. */
export const motionRecordSchema = z.object({
  objectKey: z.string(),
  frameCount: z.int().min(0),
  sizeBytes: z.int().min(0),
  status: z.enum(['processing', 'ready', 'failed']),
})

export const sessionSchema = z.object({
  id: idSchema,
  assignmentId: idSchema,
  patientId: idSchema,
  doctorId: idSchema,
  mode: z.enum(['supervised', 'self_guided']),
  consent: sessionConsentSchema,
  /** null until the session is completed. */
  resultMetrics: resultMetricsSchema.nullable(),
  /** Stays null when the patient did not give storageConsent. */
  motionRecord: motionRecordSchema.nullable(),
  startTime: z.date().nullable(),
  endTime: z.date().nullable(),
  /** `deleting` blocks access while the R2 file and this document are being removed. */
  status: z.enum(['waiting', 'active', 'completed', 'deleting']),
  createdAt: z.date(),
})
export type Session = z.infer<typeof sessionSchema>

const consentInput = {
  livestreamConsent: z.boolean(),
  storageConsent: z.boolean(),
}

/** `mode` is not sent: livestreamConsent decides it (supervised or self_guided). */
export const createSessionInputSchema = z.object({ assignmentId: idSchema, ...consentInput })

/** Changes the answers during the session; `mode` stays the one chosen at create. */
export const updateSessionConsentInputSchema = z.object({ id: idSchema, ...consentInput })

/** `repCount` counts the assignment's target hand only. */
export const completeSessionInputSchema = z.object({ id: idSchema, resultMetrics: resultMetricsSchema })

export const sessionsContract = {
  create: oc
    .route({ method: 'POST', path: '/sessions', summary: 'Start a session of one of my active assignments', tags: ['sessions'] })
    .input(createSessionInputSchema)
    .output(sessionSchema),

  updateConsent: oc
    .route({ method: 'PATCH', path: '/sessions/{id}/consent', summary: 'Change the consents of my open session', tags: ['sessions'] })
    .input(updateSessionConsentInputSchema)
    .output(sessionSchema),

  complete: oc
    .route({ method: 'POST', path: '/sessions/{id}/complete', summary: 'End my open session with its results', tags: ['sessions'] })
    .input(completeSessionInputSchema)
    .output(sessionSchema),
}
