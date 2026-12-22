import { os } from '../../orpc'
import { checkHealth } from './health.service'

/** Reference example: every module implements its contract like this. */
export const healthRouter = {
  check: os.health.check.handler(() => checkHealth()),
}
