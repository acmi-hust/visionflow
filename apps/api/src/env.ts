import { z } from 'zod'

const DEV_JWT_SECRET = 'visionflow-dev-jwt-secret-change-in-production'

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  MONGODB_URI: z.string(),
  REDIS_URL: z.string(),
  JWT_SECRET: z.string().min(32).optional(),
})

const parsed = envSchema.parse(process.env)

if (parsed.NODE_ENV === 'production' && !parsed.JWT_SECRET) {
  throw new Error('JWT_SECRET (min 32 characters) is required in production')
}

/** Fails at startup if a variable is missing, instead of later in the middle of a request. */
export const env = {
  ...parsed,
  JWT_SECRET: parsed.JWT_SECRET ?? DEV_JWT_SECRET,
}
