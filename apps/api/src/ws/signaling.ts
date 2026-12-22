import { upgradeWebSocket } from '@hono/node-server'
import { clientSignalSchema, type ServerSignal } from '@visionflow/shared'

/** Turns raw text into a checked message, or null if it is not valid. */
function parseSignal(data: unknown) {
  try {
    return clientSignalSchema.parse(JSON.parse(String(data)))
  } catch {
    return null
  }
}

/** WebSocket entry point. Issue #10 adds login checks, room authorization and forwarding. */
export const signalingSocket = upgradeWebSocket(() => ({
  onMessage(event, socket) {
    const signal = parseSignal(event.data)
    const reply: ServerSignal = {
      type: 'error',
      message: signal ? `"${signal.type}" is not implemented yet` : 'Invalid message',
    }
    socket.send(JSON.stringify(reply))
  },
}))
