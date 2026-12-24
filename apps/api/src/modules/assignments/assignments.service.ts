import { ORPCError } from '@orpc/server'
import type { Assignment, MyAssignment, createAssignmentsInputSchema, updateAssignmentInputSchema } from '@visionflow/shared'
import { ObjectId } from 'mongodb'
import type { z } from 'zod'
import { assignments, users, type AssignmentDoc } from '../../db/collections'
import { findUsableExercise, videoUrlOf } from '../exercises/exercises.service'

function toAssignment(doc: AssignmentDoc): Assignment {
  return {
    id: doc._id.toHexString(),
    exerciseId: doc.exerciseId.toHexString(),
    doctorId: doc.doctorId.toHexString(),
    patientId: doc.patientId.toHexString(),
    exerciseSnapshot: doc.exerciseSnapshot,
    configuration: doc.configuration,
    status: doc.status,
    createdAt: doc.createdAt,
  }
}

// Each assignment keeps a snapshot of the exercise (ADR-002)
export async function createAssignments(
  doctorId: ObjectId,
  input: z.input<typeof createAssignmentsInputSchema>,
): Promise<Assignment[]> {
  const exercise = await findUsableExercise(doctorId, input.exerciseId)
  if (exercise.referenceVideo && exercise.referenceVideo.status !== 'ready') {
    throw new ORPCError('CONFLICT', { message: 'The reference video is not ready yet' })
  }

  const patientIds = input.patientIds.map((id) => new ObjectId(id))
  const mine = await users.countDocuments({ _id: { $in: patientIds }, role: 'patient', assignedDoctorId: doctorId })
  if (mine !== patientIds.length) throw new ORPCError('NOT_FOUND', { message: 'Patient not found' })

  if (!input.allowDuplicate) {
    const existing = await assignments
      .find({ exerciseId: exercise._id, patientId: { $in: patientIds }, status: 'active' }, { projection: { patientId: 1 } })
      .toArray()
    if (existing.length > 0) {
      const duplicatePatientIds = [...new Set(existing.map((doc) => doc.patientId.toHexString()))]
      throw new ORPCError('CONFLICT', { message: 'Patient already has this exercise', data: { duplicatePatientIds } })
    }
  }

  const createdAt = new Date()
  const docs: AssignmentDoc[] = patientIds.map((patientId) => ({
    _id: new ObjectId(),
    exerciseId: exercise._id,
    doctorId,
    patientId,
    exerciseSnapshot: {
      name: exercise.name,
      description: exercise.description,
      exerciseType: exercise.exerciseType,
      referenceVideo: exercise.referenceVideo,
      evaluationRules: exercise.evaluationRules,
    },
    configuration: input.configuration,
    status: 'active',
    createdAt,
  }))
  await assignments.insertMany(docs)
  return docs.map(toAssignment)
}

// Checked by patient, so a new doctor can manage a reassigned patient
async function findActiveAssignmentOfMyPatient(doctorId: ObjectId, assignmentId: string): Promise<AssignmentDoc> {
  const doc = await assignments.findOne({ _id: new ObjectId(assignmentId) })
  const isMyPatient =
    doc !== null && (await users.countDocuments({ _id: doc.patientId, role: 'patient', assignedDoctorId: doctorId })) === 1
  if (!doc || !isMyPatient) throw new ORPCError('NOT_FOUND', { message: 'Assignment not found' })
  if (doc.status !== 'active') throw new ORPCError('CONFLICT', { message: 'Only an active assignment can be changed' })
  return doc
}

async function cancelIfActive(id: ObjectId): Promise<void> {
  const result = await assignments.updateOne({ _id: id, status: 'active' }, { $set: { status: 'cancelled' } })
  if (result.modifiedCount === 0) throw new ORPCError('CONFLICT', { message: 'Only an active assignment can be changed' })
}

export async function cancelAssignment(doctorId: ObjectId, assignmentId: string): Promise<Assignment> {
  const doc = await findActiveAssignmentOfMyPatient(doctorId, assignmentId)
  await cancelIfActive(doc._id)
  return toAssignment({ ...doc, status: 'cancelled' })
}

// Cancel the old one and create a new one, so old sessions keep their old target
export async function updateAssignment(
  doctorId: ObjectId,
  input: z.output<typeof updateAssignmentInputSchema>,
): Promise<Assignment> {
  const old = await findActiveAssignmentOfMyPatient(doctorId, input.id)
  await cancelIfActive(old._id)
  const replacement: AssignmentDoc = {
    _id: new ObjectId(),
    exerciseId: old.exerciseId,
    doctorId,
    patientId: old.patientId,
    exerciseSnapshot: old.exerciseSnapshot,
    configuration: input.configuration,
    status: 'active',
    createdAt: new Date(),
  }
  try {
    await assignments.insertOne(replacement)
  } catch (error) {
    // no transaction, restore the old one
    await assignments.updateOne({ _id: old._id }, { $set: { status: 'active' } })
    throw error
  }
  return toAssignment(replacement)
}

export async function listAssignmentsForPatient(patientId: ObjectId): Promise<MyAssignment[]> {
  const docs = await assignments
    .find({ patientId, status: { $in: ['active', 'completed'] } })
    .sort({ createdAt: -1, _id: -1 })
    .toArray()
  return Promise.all(
    docs.map(async (doc) => ({
      ...toAssignment(doc),
      videoUrl: await videoUrlOf(doc.exerciseSnapshot.referenceVideo),
    })),
  )
}
