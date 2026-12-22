import { z } from 'zod'
import { handSchema, idSchema } from './common'
import { exerciseSchema } from './exercise'

/**
 * Copy of the exercise at the moment it is assigned (ADR-002).
 * Editing the exercise later must not change what the patient was given.
 */
export const exerciseSnapshotSchema = exerciseSchema.pick({
  name: true,
  description: true,
  exerciseType: true,
  referenceVideo: true,
  evaluationRules: true,
})

/** Settings the doctor personalizes for one patient. */
export const assignmentConfigurationSchema = z.object({
  targetHand: handSchema,
  repetitions: z.int().min(1).max(100),
  sets: z.int().min(1).max(20),
  holdSeconds: z.number().min(0).max(60),
})

export const assignmentSchema = z.object({
  id: idSchema,
  exerciseId: idSchema,
  doctorId: idSchema,
  patientId: idSchema,
  exerciseSnapshot: exerciseSnapshotSchema,
  configuration: assignmentConfigurationSchema,
  status: z.enum(['active', 'completed', 'cancelled']),
  createdAt: z.date(),
})
export type Assignment = z.infer<typeof assignmentSchema>

/** Issue #13: add create, listForPatient. */
export const assignmentsContract = {}
