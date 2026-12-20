import type { RecordingInfo, ServerFrameResponse, ServerInfo } from '../types'
import { unpackBinaryResult } from './protocol'

export type WsStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface WsClientCallbacks {
  onStatus: (status: WsStatus, error: string | null) => void
  onReady: (serverInfo: ServerInfo) => void
  onResult: (response: ServerFrameResponse, byteLength: number, recvPerfMs: number) => void
  onRepsReset: () => void
  onRecordingSaved: (info: RecordingInfo) => void
  onServerError: (message: string) => void
}

/**
 * Owns a single WebSocket lifecycle with generation tokens so stale sockets
 * can never clobber an active or newly opened connection.
 */
export class WsClient {
  private socket: WebSocket | null = null
  private generation = 0
  private readonly cb: WsClientCallbacks

  constructor(callbacks: WsClientCallbacks) {
    this.cb = callbacks
  }

  get isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN
  }

  connect(url: string): void {
    this.disconnect()
    const gen = ++this.generation
    this.cb.onStatus('connecting', null)

    let sock: WebSocket
    try {
      sock = new WebSocket(url)
      sock.binaryType = 'arraybuffer'
    } catch (err) {
      this.cb.onStatus('error', err instanceof Error ? err.message : 'Invalid WebSocket URL')
      return
    }

    this.socket = sock

    sock.onopen = () => {
      if (gen !== this.generation) return
      this.cb.onStatus('connected', null)
    }

    sock.onmessage = (event: MessageEvent) => {
      if (gen !== this.generation) return
      const recvPerfMs = performance.now()

      // High-frequency AI results arrive as compact binary VFR1 packets (v3)
      if (event.data instanceof ArrayBuffer) {
        const res = unpackBinaryResult(event.data)
        if (res) {
          this.cb.onResult(res, event.data.byteLength, recvPerfMs)
        }
        return
      }

      // Control messages (ready / reps_reset / error) remain lightweight JSON text
      if (typeof event.data !== 'string') return
      try {
        const msg = JSON.parse(event.data)
        if (msg.type === 'ready' && msg.server_info) {
          this.cb.onReady(msg.server_info as ServerInfo)
        } else if (msg.type === 'reps_reset') {
          this.cb.onRepsReset()
        } else if (msg.type === 'recording_saved' && msg.recording) {
          this.cb.onRecordingSaved(msg.recording as RecordingInfo)
        } else if (msg.type === 'error' && typeof msg.message === 'string') {
          this.cb.onServerError(msg.message)
        }
      } catch {
        // Ignore malformed control messages
      }
    }

    sock.onerror = () => {
      if (gen !== this.generation) return
      this.cb.onStatus('error', `WebSocket connection failed (${url})`)
    }

    sock.onclose = (ev: CloseEvent) => {
      if (gen !== this.generation) return
      this.socket = null
      const errMsg =
        ev.code !== 1000
          ? `WebSocket closed (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`
          : null
      this.cb.onStatus('disconnected', errMsg)
    }
  }

  disconnect(): void {
    this.generation += 1
    if (this.socket) {
      const old = this.socket
      this.socket = null
      old.onopen = null
      old.onmessage = null
      old.onerror = null
      old.onclose = null
      try {
        old.close(1000, 'Client disconnected')
      } catch {
        // Ignore close errors
      }
    }
    this.cb.onStatus('disconnected', null)
  }

  sendBinary(buffer: ArrayBuffer): boolean {
    if (!this.isOpen) return false
    this.socket!.send(buffer)
    return true
  }

  sendJson(payload: Record<string, unknown>): boolean {
    if (!this.isOpen) return false
    this.socket!.send(JSON.stringify(payload))
    return true
  }
}
