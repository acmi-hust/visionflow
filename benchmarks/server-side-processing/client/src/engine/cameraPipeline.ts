import type {
  DisplayMode,
  ExerciseResult,
  HandResult,
  StreamConfig,
} from '../types'
import { packFramePacket } from '../services/protocol'
import { renderFrameToCanvas } from './renderer'
import { HandMotionSmoother } from './smoothing'

export interface PipelineOptions {
  getConfig: () => StreamConfig
  getDisplayMode: () => DisplayMode
  canSendFrame: () => boolean
  onSendPacket: (packet: ArrayBuffer, sendPerfMs: number, encodeMs: number, seq: number) => void
  onFrameDropped: () => void
  onVideoFrameRendered: (nowPerfMs: number) => void
}

/** Probe whether canvas.toBlob actually encodes image/webp (iOS Safari silently falls back to PNG). */
export async function detectWebpEncodeSupport(): Promise<boolean> {
  try {
    const c = document.createElement('canvas')
    c.width = 4
    c.height = 4
    const blob = await new Promise<Blob | null>((resolve) =>
      c.toBlob(resolve, 'image/webp', 0.6)
    )
    return blob !== null && blob.type === 'image/webp'
  } catch {
    return false
  }
}

/**
 * Imperative camera, RAF canvas renderer, and JPEG upload encoder.
 * Kept completely outside Vue's reactive proxy for consistent FPS (ADR-001).
 */
export class CameraPipeline {
  private videoEl: HTMLVideoElement | null = null
  private canvasEl: HTMLCanvasElement | null = null
  private stream: MediaStream | null = null
  private rafId: number | null = null
  private sendTimerId: number | null = null
  private adaptiveTimerId: number | null = null
  private captureCanvas: HTMLCanvasElement | null = null
  private captureCtx: CanvasRenderingContext2D | null = null

  private active = false
  private encoding = false
  private seq = 0
  private lastSendStartMs = 0

  private latestHands: HandResult[] = []
  private readonly smoother = new HandMotionSmoother()
  private latestExercise: ExerciseResult | null = null
  private processedBitmap: ImageBitmap | null = null
  private bitmapDecodeGen = 0

  private readonly opts: PipelineOptions

  constructor(options: PipelineOptions) {
    this.opts = options
  }

  attachElements(video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null): void {
    this.videoEl = video
    this.canvasEl = canvas
  }

  get isActive(): boolean {
    return this.active
  }

  getMediaStream(): MediaStream | null {
    return this.stream
  }

  async start(): Promise<void> {
    this.stop()

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'getUserMedia() is unavailable. Use HTTPS (Tailscale Serve/Caddy) or localhost.'
      )
    }

    const cfg = this.opts.getConfig()
    const [w, h] = this.parseResolution(cfg.resolution)

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: Math.max(w, 640) },
        height: { ideal: Math.max(h, 480) },
        facingMode: cfg.facingMode,
        frameRate: { ideal: 30 },
      },
      audio: false,
    })

    if (!this.videoEl) {
      this.stop()
      throw new Error('Video element is not mounted.')
    }

    this.videoEl.srcObject = this.stream
    await this.videoEl.play()

    this.active = true
    this.syncCaptureResolution()
    this.startRenderLoop()
    this.startSendLoop()
  }

  stop(): void {
    this.active = false
    this.stopRenderLoop()
    this.stopSendLoop()

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop())
      this.stream = null
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null
    }
    this.clearAiOverlay()
  }

  clearAiOverlay(): void {
    this.latestHands = []
    this.smoother.reset()
    this.latestExercise = null
    this.bitmapDecodeGen += 1
    if (this.processedBitmap) {
      this.processedBitmap.close()
      this.processedBitmap = null
    }
  }

  updateAiResult(
    hands: HandResult[],
    exercise: ExerciseResult,
    processedFrameBytes: Uint8Array | null,
    processedFrameMime: string | null
  ): void {
    this.latestHands = hands
    this.smoother.pushServerHands(hands, performance.now())
    this.latestExercise = exercise

    if (!processedFrameBytes || !processedFrameMime) {
      if (this.processedBitmap) {
        this.bitmapDecodeGen += 1
        this.processedBitmap.close()
        this.processedBitmap = null
      }
      return
    }

    // Off-main-thread GPU bitmap decode (zero Base64 / zero data-URI stall)
    const gen = ++this.bitmapDecodeGen
    const copy = new Uint8Array(processedFrameBytes.byteLength)
    copy.set(processedFrameBytes)
    const blob = new Blob([copy], { type: processedFrameMime })
    void createImageBitmap(blob)
      .then((bmp) => {
        if (gen !== this.bitmapDecodeGen || !this.active) {
          bmp.close()
          return
        }
        const prev = this.processedBitmap
        this.processedBitmap = bmp
        if (prev) prev.close()
      })
      .catch(() => {
        // Ignore transient decode failure
      })
  }

  syncCaptureResolution(): void {
    const [w, h] = this.parseResolution(this.opts.getConfig().resolution)
    if (!this.captureCanvas) {
      this.captureCanvas = document.createElement('canvas')
      this.captureCtx = this.captureCanvas.getContext('2d', { willReadFrequently: false })
    }
    this.captureCanvas.width = w
    this.captureCanvas.height = h
  }

  restartSendLoop(): void {
    if (this.active) {
      this.startSendLoop()
    }
  }

  /**
   * Called by the session whenever WS connects or a server response arrives.
   * In 'adaptive' mode, schedules the next capture immediately once minIntervalMs
   * has elapsed — eliminating fixed-interval quantization idle gaps.
   */
  notifyReadyToSend(): void {
    if (!this.active) return
    if (this.opts.getConfig().pacingMode !== 'adaptive') return
    this.scheduleAdaptiveSend()
  }

  private parseResolution(res: StreamConfig['resolution']): [number, number] {
    const [w, h] = res.split('x').map(Number)
    return [w, h]
  }

  private startRenderLoop(): void {
    this.stopRenderLoop()

    const tick = () => {
      if (!this.active) return
      const video = this.videoEl
      const canvas = this.canvasEl
      if (video && canvas && video.readyState >= 2) {
        // Cap display canvas longest edge to 640px (prevents 1080p 60fps main-thread blits on iPhone)
        const rawW = video.videoWidth || 640
        const rawH = video.videoHeight || 480
        const maxEdge = 640
        const scale = Math.min(1, maxEdge / Math.max(rawW, rawH))
        const vw = Math.max(1, Math.round(rawW * scale))
        const vh = Math.max(1, Math.round(rawH * scale))
        if (canvas.width !== vw || canvas.height !== vh) {
          canvas.width = vw
          canvas.height = vh
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const now = performance.now()
          const cfg = this.opts.getConfig()
          const renderHands = cfg.smoothing
            ? this.smoother.sampleForRender(now)
            : this.latestHands
          renderFrameToCanvas({
            ctx,
            width: canvas.width,
            height: canvas.height,
            video,
            processedBitmap: cfg.returnProcessedFrame ? this.processedBitmap : null,
            displayMode: this.opts.getDisplayMode(),
            filterMode: cfg.filterMode,
            mirror: cfg.mirror,
            hands: renderHands,
            exercise: this.latestExercise,
          })
          this.opts.onVideoFrameRendered(now)
        }
      }
      this.rafId = requestAnimationFrame(tick)
    }

    this.rafId = requestAnimationFrame(tick)
  }

  private stopRenderLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private startSendLoop(): void {
    this.stopSendLoop()
    const cfg = this.opts.getConfig()
    // WebRTC streams video natively via MediaStreamTrack (no JS canvas.toBlob loop)
    if (cfg.transport === 'webrtc') return
    if (cfg.pacingMode === 'adaptive') {
      // Kick off immediately + lightweight 200ms safety watchdog in case video wasn't ready yet
      this.scheduleAdaptiveSend()
      this.sendTimerId = window.setInterval(() => {
        this.scheduleAdaptiveSend()
      }, 200)
    } else {
      // Legacy v0 fixed-interval cadence (kept for live A/B comparison)
      const intervalMs = Math.max(16, Math.round(1000 / cfg.targetFps))
      this.sendTimerId = window.setInterval(() => {
        void this.captureAndEmitFrame()
      }, intervalMs)
    }
  }

  private stopSendLoop(): void {
    if (this.sendTimerId !== null) {
      clearInterval(this.sendTimerId)
      this.sendTimerId = null
    }
    if (this.adaptiveTimerId !== null) {
      clearTimeout(this.adaptiveTimerId)
      this.adaptiveTimerId = null
    }
  }

  private scheduleAdaptiveSend(): void {
    if (!this.active || this.encoding) return
    if (this.adaptiveTimerId !== null) return

    const cfg = this.opts.getConfig()
    const minIntervalMs = Math.max(16, 1000 / cfg.targetFps)
    const elapsed = performance.now() - this.lastSendStartMs
    const waitMs = Math.max(0, minIntervalMs - elapsed)

    if (waitMs <= 1) {
      void this.captureAndEmitFrame()
    } else {
      this.adaptiveTimerId = window.setTimeout(() => {
        this.adaptiveTimerId = null
        void this.captureAndEmitFrame()
      }, Math.ceil(waitMs))
    }
  }

  private async captureAndEmitFrame(): Promise<void> {
    if (!this.active || !this.videoEl || this.videoEl.readyState < 2) return
    if (!this.opts.canSendFrame()) return

    if (this.encoding) {
      this.opts.onFrameDropped()
      return
    }

    if (!this.captureCanvas || !this.captureCtx) {
      this.syncCaptureResolution()
    }
    if (!this.captureCanvas || !this.captureCtx) return

    const cfg = this.opts.getConfig()
    this.encoding = true
    const tCaptureStart = performance.now()
    this.lastSendStartMs = tCaptureStart
    try {
      const w = this.captureCanvas.width
      const h = this.captureCanvas.height
      this.captureCtx.drawImage(this.videoEl, 0, 0, w, h)

      const requestedMime = cfg.imageFormat === 'webp' ? 'image/webp' : 'image/jpeg'
      let blob = await new Promise<Blob | null>((resolve) =>
        this.captureCanvas!.toBlob(resolve, requestedMime, cfg.jpegQuality)
      )
      // Safety net: if browser ignored image/webp and returned huge PNG, re-encode as JPEG
      if (blob && requestedMime === 'image/webp' && blob.type !== 'image/webp') {
        blob = await new Promise<Blob | null>((resolve) =>
          this.captureCanvas!.toBlob(resolve, 'image/jpeg', cfg.jpegQuality)
        )
      }
      if (!blob || !this.active || !this.opts.canSendFrame()) return

      const jpegBytes = new Uint8Array(await blob.arrayBuffer())
      const sendPerfMs = performance.now()
      const encodeMs = Math.max(0, sendPerfMs - tCaptureStart)
      const seq = ++this.seq
      const packet = packFramePacket({
        seq,
        clientSendMs: sendPerfMs,
        filterMode: cfg.filterMode,
        returnProcessedFrame: cfg.returnProcessedFrame,
        maxHands: cfg.maxHands,
        width: w,
        height: h,
        jpegBytes,
      })

      this.opts.onSendPacket(packet, sendPerfMs, encodeMs, seq)
    } finally {
      this.encoding = false
      // If maxInFlight > 1 allows pipelining, schedule the next frame right away
      if (this.active && this.opts.getConfig().pacingMode === 'adaptive') {
        this.scheduleAdaptiveSend()
      }
    }
  }
}
