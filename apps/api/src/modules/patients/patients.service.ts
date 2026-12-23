import { ORPCError } from '@orpc/server'
import type {
  DoctorDashboard,
  PatientDetail,
  PatientPage,
  PatientSummary,
  listMyPatientsInputSchema,
} from '@visionflow/shared'
import { ObjectId, type Filter } from 'mongodb'
import type { z } from 'zod'
import { assignments, sessions, users, type AssignmentDoc, type UserDoc } from '../../db/collections'

/*
 * Business logic of issue #12, separate from the router so tests can call it with any doctor
 * id without a login session. Every query includes `assignedDoctorId: doctorId`: a doctor can
 * never read or change a patient of another doctor (anti-IDOR, BRD §3.5).
 */

type Progress = Pick<PatientSummary, 'activeAssignmentCount' | 'lastSessionAt' | 'completionRate'> & {
  completedSessionCount: number
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Vietnam has no daylight saving time, so a fixed UTC+7 offset is exact. */
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

function myPatients(doctorId: ObjectId): Filter<UserDoc> {
  return { role: 'patient', assignedDoctorId: doctorId }
}

/** Calendar day in Vietnam time, as YYYY-MM-DD. */
export function vietnamDateKey(date: Date): string {
  return new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10)
}

/** Share of the prescribed reps (repetitions x sets) done in one session, capped at 1. */
export function sessionCompletion(repCount: number, configuration: AssignmentDoc['configuration']): number {
  const target = configuration.repetitions * configuration.sets
  return Math.min(1, repCount / target)
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

/** "Hương" must not match "huong.*": user text is matched literally, never as a regex. */
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Completed sessions of these patients, each with its completion rate. */
async function completedSessionsOf(patientIds: ObjectId[], since?: Date) {
  const docs = await sessions
    .find(
      {
        patientId: { $in: patientIds },
        status: 'completed',
        resultMetrics: { $ne: null },
        ...(since ? { endTime: { $gte: since } } : {}),
      },
      { projection: { patientId: 1, assignmentId: 1, resultMetrics: 1, endTime: 1 } },
    )
    .toArray()

  // The prescribed reps are in the assignment the session belongs to.
  const assignmentIds = [...new Set(docs.map((doc) => doc.assignmentId.toHexString()))].map((id) => new ObjectId(id))
  const configurations = new Map(
    (await assignments.find({ _id: { $in: assignmentIds } }, { projection: { configuration: 1 } }).toArray()).map(
      (doc) => [doc._id.toHexString(), doc.configuration],
    ),
  )

  return docs.flatMap((doc) => {
    const configuration = configurations.get(doc.assignmentId.toHexString())
    if (!configuration || !doc.resultMetrics) return []
    return [
      {
        patientId: doc.patientId.toHexString(),
        endTime: doc.endTime,
        completion: sessionCompletion(doc.resultMetrics.repCount, configuration),
      },
    ]
  })
}

async function progressOf(patientIds: ObjectId[]): Promise<Map<string, Progress>> {
  const [activeCounts, completed] = await Promise.all([
    assignments
      .aggregate<{ _id: ObjectId; count: number }>([
        { $match: { patientId: { $in: patientIds }, status: 'active' } },
        { $group: { _id: '$patientId', count: { $sum: 1 } } },
      ])
      .toArray(),
    completedSessionsOf(patientIds),
  ])
  const activeCountById = new Map(activeCounts.map((row) => [row._id.toHexString(), row.count]))

  return new Map(
    patientIds.map((objectId) => {
      const id = objectId.toHexString()
      const mine = completed.filter((session) => session.patientId === id)
      const endTimes = mine.flatMap((session) => (session.endTime ? [session.endTime.getTime()] : []))
      return [
        id,
        {
          activeAssignmentCount: activeCountById.get(id) ?? 0,
          lastSessionAt: endTimes.length ? new Date(Math.max(...endTimes)) : null,
          completionRate: average(mine.map((session) => session.completion)),
          completedSessionCount: mine.length,
        },
      ]
    }),
  )
}

function toSummary(doc: UserDoc, progress: Progress | undefined): PatientSummary {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    email: doc.email,
    createdAt: doc.createdAt,
    activeAssignmentCount: progress?.activeAssignmentCount ?? 0,
    lastSessionAt: progress?.lastSessionAt ?? null,
    completionRate: progress?.completionRate ?? null,
  }
}

export async function listMyPatients(
  doctorId: ObjectId,
  input: z.output<typeof listMyPatientsInputSchema>,
): Promise<PatientPage> {
  const filter: Filter<UserDoc> = myPatients(doctorId)
  if (input.search) {
    const pattern = new RegExp(escapeRegex(input.search), 'i')
    filter.$or = [{ name: pattern }, { email: pattern }]
  }

  const [total, docs] = await Promise.all([
    users.countDocuments(filter),
    users
      .find(filter, { projection: { passwordHash: 0 } })
      .sort({ name: 1, _id: 1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .toArray(),
  ])
  const progress = await progressOf(docs.map((doc) => doc._id))

  return {
    items: docs.map((doc) => toSummary(doc, progress.get(doc._id.toHexString()))),
    total,
    page: input.page,
    pageSize: input.pageSize,
  }
}

/** NOT_FOUND, not FORBIDDEN, for someone else's patient: the caller cannot tell which ids exist. */
async function findMyPatient(doctorId: ObjectId, patientId: string): Promise<UserDoc> {
  const doc = await users.findOne(
    { _id: new ObjectId(patientId), ...myPatients(doctorId) },
    { projection: { passwordHash: 0 } },
  )
  if (!doc) throw new ORPCError('NOT_FOUND', { message: 'Patient not found' })
  return doc
}

export async function getMyPatient(doctorId: ObjectId, patientId: string): Promise<PatientDetail> {
  const doc = await findMyPatient(doctorId, patientId)
  const [progress, assigned] = await Promise.all([
    progressOf([doc._id]),
    assignments.find({ patientId: doc._id }).sort({ createdAt: -1 }).toArray(),
  ])
  const patientProgress = progress.get(doc._id.toHexString())

  return {
    ...toSummary(doc, patientProgress),
    completedSessionCount: patientProgress?.completedSessionCount ?? 0,
    assignments: assigned.map((assignment) => ({
      id: assignment._id.toHexString(),
      exerciseName: assignment.exerciseSnapshot.name,
      exerciseType: assignment.exerciseSnapshot.exerciseType,
      configuration: assignment.configuration,
      status: assignment.status,
      createdAt: assignment.createdAt,
    })),
  }
}

export async function updateMyPatient(doctorId: ObjectId, patientId: string, name: string): Promise<PatientDetail> {
  const updated = await users.updateOne({ _id: new ObjectId(patientId), ...myPatients(doctorId) }, { $set: { name } })
  if (updated.matchedCount === 0) throw new ORPCError('NOT_FOUND', { message: 'Patient not found' })
  return getMyPatient(doctorId, patientId)
}

export async function getDoctorDashboard(doctorId: ObjectId, now = new Date()): Promise<DoctorDashboard> {
  const patientIds = (await users.find(myPatients(doctorId), { projection: { _id: 1 } }).toArray()).map(
    (doc) => doc._id,
  )

  // The chart covers today and the 6 days before it, from midnight Vietnam time.
  const days = Array.from({ length: 7 }, (_, index) => vietnamDateKey(new Date(now.getTime() - (6 - index) * DAY_MS)))
  const windowStart = new Date(`${days[0]}T00:00:00+07:00`)

  const [activeAssignmentCount, allCompleted] = await Promise.all([
    assignments.countDocuments({ patientId: { $in: patientIds }, status: 'active' }),
    completedSessionsOf(patientIds),
  ])
  const recent = allCompleted.filter((session) => session.endTime && session.endTime >= windowStart)

  return {
    patientCount: patientIds.length,
    activeAssignmentCount,
    completedSessionsLast7Days: recent.length,
    averageCompletionRate: average(allCompleted.map((session) => session.completion)),
    completionByDay: days.map((date) => ({
      date,
      completionRate: average(
        recent.filter((session) => session.endTime && vietnamDateKey(session.endTime) === date).map((s) => s.completion),
      ),
    })),
  }
}
