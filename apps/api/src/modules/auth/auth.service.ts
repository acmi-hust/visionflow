import { ORPCError } from '@orpc/server'
import type { LoginInput, User } from '@visionflow/shared'
import { ObjectId } from 'mongodb'
import { users } from '../../db/collections'
import { verifyPassword } from './password'
import { toPublicUser } from './session'

// Valid scrypt format (16-byte salt : 64-byte hash) so unknown emails still spend scrypt time.
const DUMMY_PASSWORD_HASH = `${'00'.repeat(16)}:${'00'.repeat(64)}`

export async function authenticateUser(input: LoginInput): Promise<User> {
  const email = input.email.trim().toLowerCase()
  const doc = await users.findOne({ email })
  const passwordValid = await verifyPassword(input.password, doc?.passwordHash ?? DUMMY_PASSWORD_HASH)

  if (!doc || !passwordValid) {
    throw new ORPCError('UNAUTHORIZED', { message: 'Invalid email or password' })
  }

  return toPublicUser(doc)
}

export async function getUserById(userId: string): Promise<User | null> {
  if (!ObjectId.isValid(userId)) return null
  const doc = await users.findOne({ _id: new ObjectId(userId) }, { projection: { passwordHash: 0 } })
  return doc ? toPublicUser(doc) : null
}
