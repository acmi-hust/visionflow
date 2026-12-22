import { oc } from '@orpc/contract'
import { z } from 'zod'

const serviceStatusSchema = z.enum(['up', 'down'])

export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  mongodb: serviceStatusSchema,
  redis: serviceStatusSchema,
})
export type Health = z.infer<typeof healthSchema>

/** Reference example: every module describes its endpoints like this. */
export const healthContract = {
  check: oc
    // Used by the REST version (GET /api/health) and by /openapi.json.
    .route({ method: 'GET', path: '/health', summary: 'Check MongoDB and Redis', tags: ['health'] })
    .output(healthSchema),
}
