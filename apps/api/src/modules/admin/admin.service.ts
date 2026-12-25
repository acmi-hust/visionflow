import { ORPCError } from '@orpc/server'
import type {
  AdminUserItem,
  AdminUserPage,
  AssignDoctorInput,
  CreateUserInput,
  DoctorOption,
  listUsersInputSchema,
} from '@visionflow/shared'
import { MongoServerError, ObjectId, type Filter } from 'mongodb'
import type { z } from 'zod'
import { users, type UserDoc } from '../../db/collections'
import { hashPassword } from '../auth/password'
import { toPublicUser } from '../auth/session'

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function resolveDoctorNames(doctorIds: ObjectId[]): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(doctorIds.map((id) => id.toHexString()))].map((id) => new ObjectId(id))
  if (uniqueIds.length === 0) return new Map()
  const doctors = await users
    .find({ _id: { $in: uniqueIds }, role: 'doctor' }, { projection: { name: 1 } })
    .toArray()
  return new Map(doctors.map((doctor) => [doctor._id.toHexString(), doctor.name]))
}

function toAdminUserItem(doc: Omit<UserDoc, 'passwordHash'>, doctorNames: Map<string, string>): AdminUserItem {
  const base = toPublicUser(doc)
  return {
    ...base,
    assignedDoctorName: base.assignedDoctorId ? (doctorNames.get(base.assignedDoctorId) ?? null) : null,
  }
}

async function requireDoctor(doctorId: string): Promise<Pick<UserDoc, '_id' | 'name'>> {
  const doctor = await users.findOne(
    { _id: new ObjectId(doctorId), role: 'doctor' },
    { projection: { name: 1 } },
  )
  if (!doctor) {
    throw new ORPCError('BAD_REQUEST', { message: 'Assigned doctor not found' })
  }
  return doctor
}

export async function listUsers(input: z.output<typeof listUsersInputSchema>): Promise<AdminUserPage> {
  const filter: Filter<UserDoc> = {}
  if (input.role) filter.role = input.role
  if (input.search) {
    const pattern = new RegExp(escapeRegex(input.search), 'i')
    filter.$or = [{ name: pattern }, { email: pattern }]
  }

  const [total, docs, roleCounts, unassignedPatients] = await Promise.all([
    users.countDocuments(filter),
    users
      .find(filter, { projection: { passwordHash: 0 } })
      .sort({ createdAt: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .toArray(),
    users
      .aggregate<{ _id: UserDoc['role']; count: number }>([
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ])
      .toArray(),
    users.countDocuments({ role: 'patient', assignedDoctorId: null }),
  ])

  const doctorIds = docs.flatMap((doc) => (doc.assignedDoctorId ? [doc.assignedDoctorId] : []))
  const doctorNames = await resolveDoctorNames(doctorIds)
  const countByRole = new Map(roleCounts.map((row) => [row._id, row.count]))
  const admin = countByRole.get('admin') ?? 0
  const doctor = countByRole.get('doctor') ?? 0
  const patient = countByRole.get('patient') ?? 0

  return {
    items: docs.map((doc) => toAdminUserItem(doc, doctorNames)),
    total,
    page: input.page,
    pageSize: input.pageSize,
    counts: {
      total: admin + doctor + patient,
      admin,
      doctor,
      patient,
      unassignedPatients,
    },
  }
}

export async function listDoctors(): Promise<DoctorOption[]> {
  const docs = await users
    .find({ role: 'doctor' }, { projection: { name: 1, email: 1 } })
    .sort({ name: 1, _id: 1 })
    .toArray()
  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    name: doc.name,
    email: doc.email,
  }))
}

export async function createUser(input: CreateUserInput): Promise<AdminUserItem> {
  if (input.role !== 'patient' && input.assignedDoctorId) {
    throw new ORPCError('BAD_REQUEST', { message: 'Only patients can have an assigned doctor' })
  }

  const assignedDoctor =
    input.role === 'patient' && input.assignedDoctorId ? await requireDoctor(input.assignedDoctorId) : null

  const doc: UserDoc = {
    _id: new ObjectId(),
    name: input.name,
    email: input.email.trim().toLowerCase(),
    role: input.role,
    assignedDoctorId: assignedDoctor?._id ?? null,
    passwordHash: await hashPassword(input.password),
    createdAt: new Date(),
  }

  try {
    await users.insertOne(doc)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      throw new ORPCError('CONFLICT', { message: 'Email already exists' })
    }
    throw error
  }

  const doctorNames = assignedDoctor ? new Map([[assignedDoctor._id.toHexString(), assignedDoctor.name]]) : new Map()
  return toAdminUserItem(doc, doctorNames)
}

export async function assignDoctor(input: AssignDoctorInput): Promise<AdminUserItem> {
  const patientId = new ObjectId(input.patientId)
  const target = await users.findOne({ _id: patientId }, { projection: { passwordHash: 0 } })
  if (!target) {
    throw new ORPCError('NOT_FOUND', { message: 'Patient not found' })
  }
  if (target.role !== 'patient') {
    throw new ORPCError('BAD_REQUEST', { message: 'Only patient accounts can be assigned a doctor' })
  }

  const assignedDoctor = input.doctorId ? await requireDoctor(input.doctorId) : null

  const updated = await users.findOneAndUpdate(
    { _id: patientId, role: 'patient' },
    { $set: { assignedDoctorId: assignedDoctor?._id ?? null } },
    { returnDocument: 'after', projection: { passwordHash: 0 } },
  )
  if (!updated) {
    throw new ORPCError('NOT_FOUND', { message: 'Patient not found' })
  }

  const doctorNames = assignedDoctor ? new Map([[assignedDoctor._id.toHexString(), assignedDoctor.name]]) : new Map()
  return toAdminUserItem(updated, doctorNames)
}
