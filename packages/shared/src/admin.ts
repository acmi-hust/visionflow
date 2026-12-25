import { oc } from '@orpc/contract'
import { z } from 'zod'
import { idSchema } from './common'
import { userRoleSchema, userSchema } from './user'

/*
 * Issue #9: Admin Dashboard API (BRD §2, §5).
 * Admin creates accounts (admin/doctor/patient) and assigns each patient's primary doctor.
 */

export const adminUserItemSchema = userSchema.extend({
  assignedDoctorName: z.string().nullable(),
})
export type AdminUserItem = z.infer<typeof adminUserItemSchema>

export const doctorOptionSchema = userSchema.pick({ id: true, name: true, email: true })
export type DoctorOption = z.infer<typeof doctorOptionSchema>

export const listUsersInputSchema = z.object({
  role: userRoleSchema.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
})

export const adminUserPageSchema = z.object({
  items: z.array(adminUserItemSchema),
  total: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1),
  counts: z.object({
    total: z.int().min(0),
    admin: z.int().min(0),
    doctor: z.int().min(0),
    patient: z.int().min(0),
    unassignedPatients: z.int().min(0),
  }),
})
export type AdminUserPage = z.infer<typeof adminUserPageSchema>

export const createUserInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(200),
  role: userRoleSchema,
  assignedDoctorId: idSchema.nullable().optional(),
})
export type CreateUserInput = z.infer<typeof createUserInputSchema>

export const assignDoctorInputSchema = z.object({
  patientId: idSchema,
  doctorId: idSchema.nullable(),
})
export type AssignDoctorInput = z.infer<typeof assignDoctorInputSchema>

export const adminContract = {
  listUsers: oc
    .route({ method: 'GET', path: '/admin/users', summary: 'List user accounts with filters', tags: ['admin'] })
    .input(listUsersInputSchema)
    .output(adminUserPageSchema),

  listDoctors: oc
    .route({ method: 'GET', path: '/admin/doctors', summary: 'List all doctor accounts for assignment', tags: ['admin'] })
    .output(z.array(doctorOptionSchema)),

  createUser: oc
    .route({ method: 'POST', path: '/admin/users', summary: 'Create a new user account', tags: ['admin'] })
    .input(createUserInputSchema)
    .output(adminUserItemSchema),

  assignDoctor: oc
    .route({
      method: 'PATCH',
      path: '/admin/users/{patientId}/doctor',
      summary: "Assign or unassign a patient's primary doctor",
      tags: ['admin'],
    })
    .input(assignDoctorInputSchema)
    .output(adminUserItemSchema),
}
