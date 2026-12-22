import type { Assignment, Exercise, Session, User } from '@visionflow/shared'
import type { ObjectId } from 'mongodb'
import { db } from './client'

/*
 * Shape of the stored documents. They match the shared types except that MongoDB uses
 * ObjectId (`_id`) where the API uses strings (`id`).
 */

export type UserDoc = Omit<User, 'id' | 'assignedDoctorId'> & {
  _id: ObjectId
  assignedDoctorId: ObjectId | null
  passwordHash: string
}

export type ExerciseDoc = Omit<Exercise, 'id' | 'doctorId'> & {
  _id: ObjectId
  doctorId: ObjectId | null
}

export type AssignmentDoc = Omit<Assignment, 'id' | 'exerciseId' | 'doctorId' | 'patientId'> & {
  _id: ObjectId
  exerciseId: ObjectId
  doctorId: ObjectId
  patientId: ObjectId
}

export type SessionDoc = Omit<Session, 'id' | 'assignmentId' | 'patientId' | 'doctorId'> & {
  _id: ObjectId
  assignmentId: ObjectId
  patientId: ObjectId
  doctorId: ObjectId
}

export const users = db.collection<UserDoc>('users')
export const exercises = db.collection<ExerciseDoc>('exercises')
export const assignments = db.collection<AssignmentDoc>('exercise_assignments')
export const sessions = db.collection<SessionDoc>('exercise_sessions')
