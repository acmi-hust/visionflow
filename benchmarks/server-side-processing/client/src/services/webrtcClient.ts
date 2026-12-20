import type { RecordingInfo, ServerFrameResponse, ServerInfo, StreamConfig } from '../types'
import { unpackBinaryResult } from './protocol'
import type { WsStatus } from './wsClient'

export interface WebRtcClientCallbacks {
  onStatus: (status: WsStatus, error: string | null) => void
  onReady: (serverInfo: ServerInfo) => void
  onResult: (
    response: ServerFrameResponse,
    byteLength: number,
    recvPerfMs: number,
    measuredRttMs: number
  ) => void
  onUplinkBytes: (nowPerfMs: number, deltaBytes: number) => void
  onRepsReset: () => void
  onRecordingSaved: (info: RecordingInfo) => void
}

/**
 * WebRTC UDP video streaming + unordered/unreliable DataChannel transport (v6).
 * Uses hardware H.264/VP8 video encoding on the browser and receives binary VFR1
 * landmark packets back over UDP without TCP head-of-line blocking.
 */
export class WebRtcClient {
  private pc: RTCPeerConnection | null = null
  private dc: RTCDataChannel | null = null
  private controlDc: RTCDataChannel | null = null
  private generation = 0
  private pingTimerId: number | null = null
  private statsTimerId: number | null = null
  private lastRttMs = 0
  private lastBytesSent = 0
  private readonly cb: WebRtcClientCallbacks

  constructor(callbacks: WebRtcClientCallbacks) {
    this.cb = callbacks
  }

  get isConnected(): boolean {
    return (
      this.pc !== null &&
      this.dc !== null &&
      this.dc.readyState === 'open'
    )
  }

  async connect(stream: MediaStream, config: StreamConfig): Promise<void> {
    this.disconnect()
    const gen = ++this.generation
    this.cb.onStatus('connecting', null)

    const iceServers = await this.fetchIceServers()
    if (gen !== this.generation) return

    const pc = new RTCPeerConnection({ iceServers })
    this.pc = pc

    // 1. Unordered, unreliable DataChannel for high-frequency binary VFR2 landmarks
    const dc = pc.createDataChannel('landmarks', {
      ordered: false,
      maxRetransmits: 0,
    })
    dc.binaryType = 'arraybuffer'
    this.dc = dc

    // 2. Reliable ordered DataChannel for config / start_recording / stop_recording / reset_reps
    const controlDc = pc.createDataChannel('control', { ordered: true })
    this.controlDc = controlDc

    const handleJsonMsg = (raw: string, recvPerfMs: number): void => {
      try {
        const msg = JSON.parse(raw)
        if (msg.type === 'ready' && msg.server_info) {
          this.cb.onReady(msg.server_info as ServerInfo)
        } else if (msg.type === 'pong' && typeof msg.client_ts === 'number') {
          const rtt = Math.max(0, recvPerfMs - msg.client_ts)
          this.lastRttMs = this.lastRttMs > 0 ? 0.6 * this.lastRttMs + 0.4 * rtt : rtt
        } else if (msg.type === 'reps_reset') {
          this.cb.onRepsReset()
        } else if (msg.type === 'recording_saved' && msg.recording) {
          this.cb.onRecordingSaved(msg.recording as RecordingInfo)
        }
      } catch {
        // Ignore malformed control messages
      }
    }

    controlDc.onmessage = (event: MessageEvent) => {
      if (gen !== this.generation || typeof event.data !== 'string') return
      handleJsonMsg(event.data, performance.now())
    }

    dc.onopen = () => {
      if (gen !== this.generation) return
      this.cb.onStatus('connected', null)
      this.startTelemetryTimers(gen)
    }

    dc.onmessage = (event: MessageEvent) => {
      if (gen !== this.generation) return
      const recvPerfMs = performance.now()

      if (event.data instanceof ArrayBuffer) {
        const res = unpackBinaryResult(event.data)
        if (res) {
          this.cb.onResult(res, event.data.byteLength, recvPerfMs, this.lastRttMs)
        }
        return
      }

      if (typeof event.data === 'string') {
        handleJsonMsg(event.data, recvPerfMs)
      }
    }

    dc.onclose = () => {
      if (gen !== this.generation) return
      this.stopTelemetryTimers()
      this.cb.onStatus('disconnected', null)
    }

    pc.onconnectionstatechange = () => {
      if (gen !== this.generation) return
      if (pc.connectionState === 'failed') {
        this.stopTelemetryTimers()
        this.cb.onStatus('error', 'WebRTC ICE connection failed (try WebSocket fallback)')
      } else if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.stopTelemetryTimers()
        this.cb.onStatus('disconnected', null)
      }
    }

    // Attach camera video track tuned for sharp moving fingers (detail hint + 1.2 Mbps + 2x downscale if HD)
    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) {
      this.cb.onStatus('error', 'No active video track for WebRTC')
      return
    }
    try {
      if ('contentHint' in videoTrack) {
        videoTrack.contentHint = 'detail'
      }
    } catch {
      // Ignore if contentHint is read-only
    }
    const sender = pc.addTrack(videoTrack, stream)
    try {
      const params = sender.getParameters()
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}]
      }
      const settings = videoTrack.getSettings()
      const trackLongest = Math.max(settings.width || 640, settings.height || 480)
      params.encodings[0].maxBitrate = 1_200_000
      params.encodings[0].maxFramerate = config.targetFps
      if (trackLongest > 480) {
        params.encodings[0].scaleResolutionDownBy = Math.min(2, trackLongest / 360)
      }
      await sender.setParameters(params)
    } catch {
      // Some mobile browsers ignore sender parameter tweaks
    }

    try {
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await this.waitForIceGathering(pc, 3500)

      if (gen !== this.generation) return

      const resp = await fetch('/api/webrtc/offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sdp: pc.localDescription?.sdp,
          type: pc.localDescription?.type,
          filter_mode: config.filterMode,
          max_hands: config.maxHands,
          target_fps: config.targetFps,
          return_processed: config.returnProcessedFrame,
        }),
      })

      if (!resp.ok) {
        const errBody = await resp.text()
        throw new Error(`WebRTC offer HTTP ${resp.status}: ${errBody}`)
      }

      const answer = await resp.json()
      if (gen !== this.generation) return
      await pc.setRemoteDescription(new RTCSessionDescription(answer))
    } catch (err) {
      if (gen !== this.generation) return
      this.disconnect()
      this.cb.onStatus(
        'error',
        err instanceof Error ? err.message : 'WebRTC signaling failed'
      )
    }
  }

  private async fetchIceServers(): Promise<RTCIceServer[]> {
    const fallback: RTCIceServer[] = [
      { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
    ]
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), 3000)
    try {
      const resp = await fetch('/api/webrtc/ice-servers', { signal: ctrl.signal })
      if (!resp.ok) return fallback
      const data = await resp.json()
      if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        return data.iceServers as RTCIceServer[]
      }
      return fallback
    } catch {
      return fallback
    } finally {
      window.clearTimeout(timer)
    }
  }

  sendConfig(config: StreamConfig): void {
    this.sendJson({
      type: 'config',
      filter_mode: config.filterMode,
      max_hands: config.maxHands,
      target_fps: config.targetFps,
      return_processed: config.returnProcessedFrame,
    })
  }

  sendJson(payload: Record<string, unknown>): boolean {
    // Prefer reliable 'control' DataChannel; fall back to 'landmarks' channel
    const target =
      this.controlDc && this.controlDc.readyState === 'open'
        ? this.controlDc
        : this.dc && this.dc.readyState === 'open'
          ? this.dc
          : null
    if (!target) return false
    target.send(JSON.stringify(payload))
    return true
  }

  disconnect(): void {
    this.generation += 1
    this.stopTelemetryTimers()
    this.lastRttMs = 0
    this.lastBytesSent = 0

    if (this.controlDc) {
      const oldCtrl = this.controlDc
      this.controlDc = null
      oldCtrl.onmessage = null
      try {
        oldCtrl.close()
      } catch {
        // ignore
      }
    }

    if (this.dc) {
      const oldDc = this.dc
      this.dc = null
      oldDc.onopen = null
      oldDc.onmessage = null
      oldDc.onclose = null
      try {
        oldDc.close()
      } catch {
        // ignore
      }
    }
    if (this.pc) {
      const oldPc = this.pc
      this.pc = null
      oldPc.onconnectionstatechange = null
      try {
        oldPc.close()
      } catch {
        // ignore
      }
    }
    this.cb.onStatus('disconnected', null)
  }

  private waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve()
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        pc.onicegatheringstatechange = null
        resolve()
      }, timeoutMs)
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer)
          pc.onicegatheringstatechange = null
          resolve()
        }
      }
    })
  }

  private startTelemetryTimers(gen: number): void {
    this.stopTelemetryTimers()

    // Measure exact UDP DataChannel RTT every 500ms
    this.pingTimerId = window.setInterval(() => {
      if (gen !== this.generation || !this.dc || this.dc.readyState !== 'open') return
      this.dc.send(JSON.stringify({ type: 'ping', client_ts: performance.now() }))
    }, 500)

    // Poll WebRTC outbound video bytesSent & ICE RTT every 500ms
    this.statsTimerId = window.setInterval(() => {
      if (gen !== this.generation || !this.pc) return
      void this.pc.getStats().then((report) => {
        if (gen !== this.generation) return
        const now = performance.now()
        report.forEach((stat) => {
          if (stat.type === 'outbound-rtp' && stat.kind === 'video' && typeof stat.bytesSent === 'number') {
            if (this.lastBytesSent > 0 && stat.bytesSent >= this.lastBytesSent) {
              this.cb.onUplinkBytes(now, stat.bytesSent - this.lastBytesSent)
            }
            this.lastBytesSent = stat.bytesSent
          }
          if (
            stat.type === 'candidate-pair' &&
            stat.state === 'succeeded' &&
            typeof stat.currentRoundTripTime === 'number' &&
            this.lastRttMs === 0
          ) {
            this.lastRttMs = stat.currentRoundTripTime * 1000
          }
        })
      })
    }, 500)
  }

  private stopTelemetryTimers(): void {
    if (this.pingTimerId !== null) {
      clearInterval(this.pingTimerId)
      this.pingTimerId = null
    }
    if (this.statsTimerId !== null) {
      clearInterval(this.statsTimerId)
      this.statsTimerId = null
    }
  }
}
