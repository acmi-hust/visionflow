import { adminRouter } from './modules/admin/admin.router'
import { assignmentsRouter } from './modules/assignments/assignments.router'
import { authRouter } from './modules/auth/auth.router'
import { exercisesRouter } from './modules/exercises/exercises.router'
import { healthRouter } from './modules/health/health.router'
import { patientsRouter } from './modules/patients/patients.router'
import { sessionsRouter } from './modules/sessions/sessions.router'
import { signalingRouter } from './modules/signaling/signaling.router'
import { os } from './orpc'

/** Typecheck fails here if a module does not implement its whole contract. */
export const router = os.router({
  health: healthRouter,
  auth: authRouter,
  admin: adminRouter,
  patients: patientsRouter,
  exercises: exercisesRouter,
  assignments: assignmentsRouter,
  sessions: sessionsRouter,
  signaling: signalingRouter,
})
