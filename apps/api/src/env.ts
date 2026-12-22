import { z } from 'zod'

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  MONGODB_URI: z.string(),
  REDIS_URL: z.string(),
})

/** Fails at startup if a variable is missing, instead of later in the middle of a request. */
export const env = envSchema.parse(process.env)
