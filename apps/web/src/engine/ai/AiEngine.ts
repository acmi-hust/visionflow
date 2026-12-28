import type { LandmarkFrame } from '@visionflow/shared'
import { mediapipeBase } from './assets'
import type { EvaluationResult } from './evaluators'
import type { ExerciseConfig } from './frameProcessor'
import type { Delegate, FromWorker, ToWorker } from './protocol'
import { LandmarkSmoother, type SmoothedHand, type SmootherOptions } from './smoothing'

export interface StartOptions {
  /** Default CPU; GPU is an option on desktop. */
  delegate?: Delegate
  /** AI frames per second. Default 15. */
  fps?: number
  /** Longer side of the frame given to MediaPipe, in pixels. Default 640 (640×360 for 16:9). */
  maxSide?: number
  smoothing?: SmootherOptions
}

export interface EngineStats {
  delegate: Delegate | null
  initMs: number | null
  /** AI results per second over the last 2 s. */
  aiFps: number
  /** Median inference time of the last 30 frames. */
  inferMsP50: number | null
  /** Frames skipped because the worker was still busy with the previous one. */
  droppedFrames: number
}

/** What the engine needs from the worker; a Worker fits. */
export interface WorkerPort {
  postMessage(message: ToWorker, transfer?: Transferable[]): void
  terminate(): void
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

type Listener<T> = (value: T) => void

/**
 * Video frames reach requestVideoFrameCallback on display refreshes (16.7 ms at 60 Hz), so a
 * frame can arrive a little before its send slot. Waiting for the exact slot would skip to the
 * next camera frame: at 30 FPS, a 83 ms gap instead of 66.7 ms.
 */
const EARLY_MS = 8
/** Shortest gap between two frames sent, as a share of the interval, after a late send. */
const MIN_GAP = 0.75

const createWorker = (): WorkerPort => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

/**
 * AI Motion Engine (#14): sends video frames to MediaPipe in a Web Worker at 15 FPS and
 * reports the evaluation of the target hand. A frame is skipped while the worker is busy, so
 * results never queue up. Plain TypeScript: keep it out of ref()/reactive() (engine/README.md).
 *
 *   const engine = new AiEngine()
 *   await engine.start(video)
 *   engine.configure({ exerciseType, rules, targetHand })
 *   engine.onResult((evaluation) => { ... })
 *   // in requestAnimationFrame: draw engine.sampleForRender()
 *   engine.stop()
 */
export class AiEngine {
  private worker: WorkerPort | null = null
  private video: HTMLVideoElement | null = null
  private frameCallback: number | null = null
  private config: ExerciseConfig | null = null
  private smoother = new LandmarkSmoother()
  private intervalMs = 1000 / 15
  private maxSide = 640
  private startedAt = 0
  private lastSentAt = -Infinity
  private nextSendAt = -Infinity
  private busy = false
  private seq = 0

  private delegate: Delegate | null = null
  private initMs: number | null = null
  private droppedFrames = 0
  private resultTimes: number[] = []
  private inferTimes: number[] = []

  private readonly resultListeners = new Set<Listener<EvaluationResult | null>>()
  private readonly frameListeners = new Set<Listener<LandmarkFrame>>()
  private readonly errorListeners = new Set<Listener<string>>()

  constructor(private readonly spawnWorker: () => WorkerPort = createWorker) {}

  /** Loads MediaPipe in a new worker, then follows the frames of `video`. */
  async start(video: HTMLVideoElement, { delegate = 'CPU', fps = 15, maxSide = 640, smoothing }: StartOptions = {}): Promise<void> {
    this.stop()
    this.intervalMs = 1000 / fps
    this.maxSide = maxSide
    this.smoother = new LandmarkSmoother(smoothing)

    const worker = this.spawnWorker()
    this.worker = worker
    const ready = await Promise.all([waitForReady(worker, delegate), waitForMetadata(video)])
      .then(([message]) => message)
      .catch((error: unknown) => {
        if (this.worker === worker) this.stop()
        throw error
      })
    if (this.worker !== worker) return

    this.delegate = ready.delegate
    this.initMs = ready.initMs
    worker.onmessage = ({ data }) => this.handle(data)
    worker.onerror = (event) => this.fail(event.message)

    this.video = video
    this.startedAt = performance.now()
    this.sendConfig()
    this.scheduleFrame()
  }

  /** The exercise to evaluate; `null` = tracking only (device check). Resets the counters. */
  configure(config: ExerciseConfig | null): void {
    this.config = config
    this.sendConfig()
  }

  /** Restarts counting with the same exercise. */
  reset(): void {
    this.worker?.postMessage({ type: 'reset' })
  }

  /** Hands to draw now, smoothed and interpolated for the display rate. */
  sampleForRender(nowMs: number = performance.now()): SmoothedHand[] {
    return this.smoother.sample(nowMs)
  }

  onResult(listener: Listener<EvaluationResult | null>): () => void {
    return subscribe(this.resultListeners, listener)
  }

  /** Every AI result, as sent over the DataChannel and stored for replay. */
  onFrame(listener: Listener<LandmarkFrame>): () => void {
    return subscribe(this.frameListeners, listener)
  }

  onError(listener: Listener<string>): () => void {
    return subscribe(this.errorListeners, listener)
  }

  stats(): EngineStats {
    const now = performance.now()
    const recent = this.resultTimes.filter((t) => t > now - 2000)
    const span = recent.length > 1 ? recent.at(-1)! - recent[0]! : 0
    return {
      delegate: this.delegate,
      initMs: this.initMs,
      aiFps: span > 0 ? ((recent.length - 1) * 1000) / span : 0,
      inferMsP50: median(this.inferTimes),
      droppedFrames: this.droppedFrames,
    }
  }

  /** Stops the worker. The camera belongs to the caller. */
  stop(): void {
    if (this.video && this.frameCallback !== null) this.video.cancelVideoFrameCallback(this.frameCallback)
    this.worker?.terminate()
    this.worker = null
    this.video = null
    this.frameCallback = null
    this.busy = false
    this.lastSentAt = -Infinity
    this.nextSendAt = -Infinity
    this.seq = 0
    this.droppedFrames = 0
    this.resultTimes = []
    this.inferTimes = []
    this.smoother.reset()
  }

  private sendConfig(): void {
    if (!this.worker || !this.video) return
    const aspectRatio = this.video.videoWidth / this.video.videoHeight || 16 / 9
    this.worker.postMessage({ type: 'configure', config: this.config, aspectRatio })
  }

  private scheduleFrame(): void {
    const video = this.video
    if (video) this.frameCallback = video.requestVideoFrameCallback((now) => this.onVideoFrame(now))
  }

  private onVideoFrame(now: number): void {
    if (!this.worker) return
    this.scheduleFrame()
    // Slots are fixed in time, not counted from the last send, so a late frame does not delay the next ones.
    if (now < this.nextSendAt - EARLY_MS || now - this.lastSentAt < this.intervalMs * MIN_GAP) return
    if (this.busy) {
      this.droppedFrames += 1
      return
    }
    const behind = now - this.nextSendAt > this.intervalMs
    this.nextSendAt = behind ? now + this.intervalMs : this.nextSendAt + this.intervalMs
    this.lastSentAt = now
    this.busy = true
    void this.sendFrame(now - this.startedAt)
  }

  private async sendFrame(timestampMs: number): Promise<void> {
    const worker = this.worker
    const video = this.video
    if (!worker || !video) return
    try {
      const scale = Math.min(1, this.maxSide / Math.max(video.videoWidth, video.videoHeight))
      const bitmap = await createImageBitmap(video, {
        resizeWidth: Math.round(video.videoWidth * scale),
        resizeHeight: Math.round(video.videoHeight * scale),
      })
      if (this.worker !== worker) {
        bitmap.close()
        return
      }
      worker.postMessage({ type: 'frame', seq: this.seq++, timestampMs, bitmap }, [bitmap])
    } catch (error) {
      this.fail(String(error))
    }
  }

  private handle(message: FromWorker): void {
    if (message.type === 'error') return this.fail(message.message)
    if (message.type !== 'result') return

    this.busy = false
    const now = performance.now()
    this.resultTimes = [...this.resultTimes.filter((t) => t > now - 2000), now]
    this.inferTimes = [...this.inferTimes.slice(-29), message.inferMs]
    this.smoother.push(message.hands, now)

    const { seq, timestampMs, hands, evaluation } = message
    for (const listener of this.resultListeners) listener(evaluation)
    for (const listener of this.frameListeners) listener({ seq, timestampMs, hands })
  }

  private fail(message: string): void {
    this.busy = false
    for (const listener of this.errorListeners) listener(message)
  }
}

function waitForReady(worker: WorkerPort, delegate: Delegate): Promise<Extract<FromWorker, { type: 'ready' }>> {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') resolve(data)
      else if (data.type === 'error') reject(new Error(data.message))
    }
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage({ type: 'init', assetBase: mediapipeBase(), delegate })
  })
}

const HAVE_METADATA = 1

/** The frame size is needed before the first frame. */
function waitForMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HAVE_METADATA) return Promise.resolve()
  return new Promise((resolve) => video.addEventListener('loadedmetadata', () => resolve(), { once: true }))
}

function subscribe<T>(listeners: Set<Listener<T>>, listener: Listener<T>): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}
