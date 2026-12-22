import { adminContract } from './admin'
import { assignmentsContract } from './assignment'
import { authContract } from './auth'
import { exercisesContract } from './exercise'
import { healthContract } from './health'
import { patientsContract } from './patient'
import { sessionsContract } from './session'
import { signalingContract } from './signaling'

/**
 * The whole API in one object. The API must implement it and the web client is typed
 * from it, so a mismatch between frontend and backend is a typecheck error.
 */
export const contract = {
  health: healthContract,
  auth: authContract,
  admin: adminContract,
  patients: patientsContract,
  exercises: exercisesContract,
  assignments: assignmentsContract,
  sessions: sessionsContract,
  signaling: signalingContract,
}
