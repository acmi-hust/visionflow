import { ORPCError } from '@orpc/server'
import type {
  completeSessionInputSchema,
  createSessionInputSchema,
  Session,
  updateSessionConsentInputSchema,
} from '@visionflow/shared'
import { ObjectId } from 'mongodb'
import type { z } from 'zod'
import { assignments, sessions, type SessionDoc } from '../../db/collections'

/** Allowance between the client's clock and the server's for the reported duration. */
export const DURATION_TOLERANCE_SECONDS = 5

const OPEN_STATUSES: SessionDoc['status'][] = ['waiting', 'active']
const notOpen = () => new ORPCError('CONFLICT', { message: 'The session is already closed' })

function toSession(doc: SessionDoc): Session {
  return {
    id: doc._id.toHexString(),
    assignmentId: doc.assignmentId.toHexString(),
    patientId: doc.patientId.toHexString(),
    doctorId: doc.doctorId.toHexString(),
    mode: doc.mode,
    consent: doc.consent,
    resultMetrics: doc.resultMetrics,
    motionRecord: doc.motionRecord,
    startTime: doc.startTime,
    endTime: doc.endTime,
    status: doc.status,
    createdAt: doc.createdAt,
  }
}

// A supervised session waits for the doctor to join (#10); a self-guided one starts now
export async function createSession(patientId: ObjectId, input: z.output<typeof createSessionInputSchema>): Promise<Session> {
  const assignment = await assignments.findOne({ _id: new ObjectId(input.assignmentId), patientId })
  if (!assignment) throw new ORPCError('NOT_FOUND', { message: 'Assignment not found' })
  if (assignment.status !== 'active') throw new ORPCError('CONFLICT', { message: 'The assignment is no longer active' })

  const now = new Date()
  const supervised = input.livestreamConsent
  const doc: SessionDoc = {
    _id: new ObjectId(),
    assignmentId: assignment._id,
    patientId,
    doctorId: assignment.doctorId,
    mode: supervised ? 'supervised' : 'self_guided',
    consent: { livestreamConsent: input.livestreamConsent, storageConsent: input.storageConsent, updatedAt: now },
    resultMetrics: null,
    motionRecord: null,
    startTime: supervised ? null : now,
    endTime: null,
    status: supervised ? 'waiting' : 'active',
    createdAt: now,
  }
  await sessions.insertOne(doc)
  return toSession(doc)
}

async function findOpenSessionOfPatient(patientId: ObjectId, sessionId: string): Promise<SessionDoc> {
  const doc = await sessions.findOne({ _id: new ObjectId(sessionId), patientId })
  if (!doc) throw new ORPCError('NOT_FOUND', { message: 'Session not found' })
  if (!OPEN_STATUSES.includes(doc.status)) throw notOpen()
  return doc
}

export async function updateSessionConsent(
  patientId: ObjectId,
  input: z.output<typeof updateSessionConsentInputSchema>,
): Promise<Session> {
  const doc = await findOpenSessionOfPatient(patientId, input.id)
  const consent = { livestreamConsent: input.livestreamConsent, storageConsent: input.storageConsent, updatedAt: new Date() }
  const result = await sessions.updateOne({ _id: doc._id, status: { $in: OPEN_STATUSES } }, { $set: { consent } })
  if (result.modifiedCount === 0) throw notOpen()
  return toSession({ ...doc, consent })
}

// status and resultMetrics are set together: patients.service counts completed sessions with metrics
export async function completeSession(patientId: ObjectId, input: z.output<typeof completeSessionInputSchema>): Promise<Session> {
  const doc = await findOpenSessionOfPatient(patientId, input.id)
  const endTime = new Date()
  // A supervised session the doctor never joined started when the patient began, at create
  const startTime = doc.startTime ?? doc.createdAt
  const elapsedSeconds = (endTime.getTime() - startTime.getTime()) / 1000
  if (input.resultMetrics.durationSeconds > elapsedSeconds + DURATION_TOLERANCE_SECONDS) {
    throw new ORPCError('BAD_REQUEST', { message: 'The duration is longer than the session' })
  }

  const update = { status: 'completed' as const, resultMetrics: input.resultMetrics, startTime, endTime }
  const result = await sessions.updateOne({ _id: doc._id, status: { $in: OPEN_STATUSES } }, { $set: update })
  if (result.modifiedCount === 0) throw notOpen()
  return toSession({ ...doc, ...update })
}
