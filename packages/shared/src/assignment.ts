import { oc } from '@orpc/contract'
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

export const createAssignmentsInputSchema = z.object({
  exerciseId: idSchema,
  patientIds: z
    .array(idSchema)
    .min(1)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate patient'),
  configuration: assignmentConfigurationSchema,
  // false: CONFLICT with data.duplicatePatientIds if a patient already has this exercise active
  allowDuplicate: z.boolean().default(false),
})

export const updateAssignmentInputSchema = z.object({
  id: idSchema,
  configuration: assignmentConfigurationSchema,
})

export const myAssignmentSchema = assignmentSchema.extend({
  videoUrl: z.string().nullable(),
})
export type MyAssignment = z.infer<typeof myAssignmentSchema>

export const assignmentsContract = {
  create: oc
    .route({ method: 'POST', path: '/assignments', summary: 'Assign an exercise to my patients', tags: ['assignments'] })
    .input(createAssignmentsInputSchema)
    .output(z.array(assignmentSchema)),

  update: oc
    .route({
      method: 'PATCH',
      path: '/assignments/{id}',
      summary: "Change an active assignment's settings (replaces it, see updateAssignmentInputSchema)",
      tags: ['assignments'],
    })
    .input(updateAssignmentInputSchema)
    .output(assignmentSchema),

  cancel: oc
    .route({ method: 'POST', path: '/assignments/{id}/cancel', summary: 'Cancel an active assignment', tags: ['assignments'] })
    .input(z.object({ id: idSchema }))
    .output(assignmentSchema),

  listForPatient: oc
    .route({
      method: 'GET',
      path: '/assignments/mine',
      summary: "The logged-in patient's assignments (active and completed)",
      tags: ['assignments'],
    })
    .output(z.array(myAssignmentSchema)),
}
