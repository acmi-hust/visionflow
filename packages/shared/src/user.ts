import { z } from 'zod'
import { idSchema } from './common'

export const userRoleSchema = z.enum(['admin', 'doctor', 'patient'])
export type UserRole = z.infer<typeof userRoleSchema>

/** Public user data. `passwordHash` exists only in the API, so it can never leak from here. */
export const userSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(100),
  email: z.email().toLowerCase(),
  role: userRoleSchema,
  /** The patient's primary doctor. Always null for admins and doctors. */
  assignedDoctorId: idSchema.nullable(),
  createdAt: z.date(),
})
export type User = z.infer<typeof userSchema>
