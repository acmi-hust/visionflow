import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { ContractRouterClient } from '@orpc/contract'
import type { contract } from '@visionflow/shared'

const link = new RPCLink({
  url: `${window.location.origin}/rpc`,
  fetch: (input, init) => fetch(input, { ...init, credentials: 'same-origin' }),
})

/**
 * Typed API client: `await orpc.health.check()` calls the API like a normal function.
 * Only the contract's type is imported, so no backend code reaches the browser.
 */
export const orpc: ContractRouterClient<typeof contract> = createORPCClient(link)
