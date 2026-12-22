import { implement } from '@orpc/server'
import { contract } from '@visionflow/shared'
import type { Context } from 'hono'

/**
 * `os.<module>.<endpoint>.handler(...)` implements one endpoint of the shared contract.
 * Handlers receive the Hono context, e.g. to read or set the login cookie (issue #9).
 */
export const os = implement(contract).$context<{ hono: Context }>()
