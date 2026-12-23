import { oc } from '@orpc/contract'
import { z } from 'zod'
import { assignmentConfigurationSchema, assignmentSchema } from './assignment'
import { idSchema } from './common'
import { exerciseTypeSchema } from './exercise'
import { userSchema } from './user'

/*
 * Issue #12: a doctor's patients and the Doctor Dashboard (BRD §3, §5).
 * Every endpoint only sees patients whose assignedDoctorId is the logged-in doctor (anti-IDOR).
 */

/** Share of the prescribed reps done, 0 to 1. null until the patient completes a session. */
const completionRateSchema = z.number().min(0).max(1).nullable()

/** One row of "My Patients": who the patient is, plus their progress. */
export const patientSummarySchema = userSchema.pick({ id: true, name: true, email: true, createdAt: true }).extend({
  activeAssignmentCount: z.int().min(0),
  lastSessionAt: z.date().nullable(),
  completionRate: completionRateSchema,
})
export type PatientSummary = z.infer<typeof patientSummarySchema>

/** An exercise as it was assigned (the snapshot), for the patient detail page. */
export const patientAssignmentSchema = z.object({
  id: idSchema,
  exerciseName: z.string(),
  exerciseType: exerciseTypeSchema,
  configuration: assignmentConfigurationSchema,
  status: assignmentSchema.shape.status,
  createdAt: z.date(),
})
export type PatientAssignment = z.infer<typeof patientAssignmentSchema>

export const patientDetailSchema = patientSummarySchema.extend({
  completedSessionCount: z.int().min(0),
  assignments: z.array(patientAssignmentSchema),
})
export type PatientDetail = z.infer<typeof patientDetailSchema>

export const listMyPatientsInputSchema = z.object({
  /** Part of the name or email, case-insensitive. */
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
})

export const patientPageSchema = z.object({
  items: z.array(patientSummarySchema),
  total: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1),
})
export type PatientPage = z.infer<typeof patientPageSchema>

/** Only basic fields. Email, role and the assigned doctor are changed by an admin (#9). */
export const updatePatientInputSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
})

/** The 4 cards and the 7-day chart at the top of the Doctor Dashboard. */
export const doctorDashboardSchema = z.object({
  patientCount: z.int().min(0),
  activeAssignmentCount: z.int().min(0),
  /** Sessions completed in the last 7 days. */
  completedSessionsLast7Days: z.int().min(0),
  averageCompletionRate: completionRateSchema,
  /** Oldest first. `date` is YYYY-MM-DD in Vietnam time. */
  completionByDay: z.array(z.object({ date: z.string(), completionRate: completionRateSchema })).length(7),
})
export type DoctorDashboard = z.infer<typeof doctorDashboardSchema>

export const patientsContract = {
  listMine: oc
    .route({ method: 'GET', path: '/patients', summary: "The logged-in doctor's patients", tags: ['patients'] })
    .input(listMyPatientsInputSchema)
    .output(patientPageSchema),

  getById: oc
    .route({ method: 'GET', path: '/patients/{id}', summary: 'One of my patients, with assigned exercises', tags: ['patients'] })
    .input(z.object({ id: idSchema }))
    .output(patientDetailSchema),

  update: oc
    .route({ method: 'PATCH', path: '/patients/{id}', summary: "Update a patient's basic information", tags: ['patients'] })
    .input(updatePatientInputSchema)
    .output(patientDetailSchema),

  dashboard: oc
    .route({ method: 'GET', path: '/doctor/dashboard', summary: 'Doctor Dashboard statistics', tags: ['patients'] })
    .output(doctorDashboardSchema),
}
