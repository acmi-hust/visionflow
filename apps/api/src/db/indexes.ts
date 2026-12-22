import { assignments, exercises, sessions, users } from './collections'

/** Runs at every startup. MongoDB skips indexes that already exist. */
export async function createIndexes() {
  await users.createIndex({ email: 1 }, { unique: true }) // Login, and no duplicate accounts
  await users.createIndex({ assignedDoctorId: 1 }) // A doctor's patient list

  await exercises.createIndex({ doctorId: 1 }) // A doctor's exercises + defaults (null)

  await assignments.createIndex({ patientId: 1, status: 1 }) // Patient dashboard
  await assignments.createIndex({ doctorId: 1, createdAt: -1 }) // Doctor dashboard, newest first

  await sessions.createIndex({ patientId: 1, createdAt: -1 }) // Session history, newest first
  await sessions.createIndex({ doctorId: 1, createdAt: -1 })
  await sessions.createIndex({ assignmentId: 1 }) // Progress of one assignment
}
