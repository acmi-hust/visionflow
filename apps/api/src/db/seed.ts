import type { ObjectId } from 'mongodb'
import { hashPassword } from '../modules/auth/password'
import { mongoClient } from './client'
import { exercises, users, type ExerciseDoc, type UserDoc } from './collections'
import { createIndexes } from './indexes'

/*
 * Safe to run many times: each document is looked up first and inserted only if missing
 * ($setOnInsert), so existing data is never overwritten.
 */

const seedPassword = process.env.SEED_PASSWORD
if (!seedPassword) throw new Error('SEED_PASSWORD is missing, see .env.example')

async function seedUser(
  user: Pick<UserDoc, 'name' | 'email' | 'role' | 'assignedDoctorId'>,
  password: string,
): Promise<ObjectId> {
  const { email, ...fields } = user
  const saved = await users.findOneAndUpdate(
    { email },
    { $setOnInsert: { ...fields, passwordHash: await hashPassword(password), createdAt: new Date() } },
    { upsert: true, returnDocument: 'after' },
  )
  if (!saved) throw new Error(`Could not seed ${email}`)
  return saved._id
}

async function seedDefaultExercise(
  exercise: Pick<ExerciseDoc, 'name' | 'description' | 'exerciseType' | 'evaluationRules'>,
) {
  const { exerciseType, ...fields } = exercise
  await exercises.updateOne(
    { doctorId: null, exerciseType },
    { $setOnInsert: { ...fields, referenceVideo: null, createdAt: new Date() } },
    { upsert: true },
  )
}

await createIndexes()

await seedUser(
  { name: 'Admin', email: 'admin@visionflow.local', role: 'admin', assignedDoctorId: null },
  seedPassword,
)
const doctorId = await seedUser(
  { name: 'Demo Doctor', email: 'doctor@visionflow.local', role: 'doctor', assignedDoctorId: null },
  seedPassword,
)
for (const number of [1, 2]) {
  await seedUser(
    {
      name: `Demo Patient ${number}`,
      email: `patient${number}@visionflow.local`,
      role: 'patient',
      assignedDoctorId: doctorId,
    },
    seedPassword,
  )
}

await seedDefaultExercise({
  name: 'Hand Open–Close',
  description: 'Open your hand fully, then close it into a fist. Repeat slowly.',
  exerciseType: 'hand_open_close',
  // Values tuned in the Week 1 benchmark.
  evaluationRules: { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 },
})
await seedDefaultExercise({
  name: 'Thumb Opposition',
  description: 'Touch your thumb to your index, middle, ring and little fingertips, in that order.',
  exerciseType: 'thumb_opposition',
  // Starting values, to be tuned in issue #15.
  evaluationRules: { enterThreshold: 0.25, exitThreshold: 0.4, minTrackingScore: 0.5 },
})

console.log(`Seed done: ${await users.countDocuments()} users, ${await exercises.countDocuments()} exercises`)
await mongoClient.close()
