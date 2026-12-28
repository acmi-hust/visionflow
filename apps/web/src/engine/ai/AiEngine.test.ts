import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiEngine, type WorkerPort } from './AiEngine'
import type { FromWorker, ToWorker } from './protocol'
import { syntheticHand } from './testing/syntheticHand'

class FakeWorker implements WorkerPort {
  sent: ToWorker[] = []
  terminated = false
  onmessage: WorkerPort['onmessage'] = null
  onerror: WorkerPort['onerror'] = null

  postMessage(message: ToWorker): void {
    this.sent.push(message)
    if (message.type === 'init') queueMicrotask(() => this.reply({ type: 'ready', initMs: 120, delegate: message.delegate }))
  }

  terminate(): void {
    this.terminated = true
  }

  reply(message: FromWorker): void {
    this.onmessage?.({ data: message } as MessageEvent<FromWorker>)
  }

  frames() {
    return this.sent.filter((m): m is Extract<ToWorker, { type: 'frame' }> => m.type === 'frame')
  }
}

class FakeVideo {
  readyState = 4
  private callback: ((now: number) => void) | null = null
  constructor(
    readonly videoWidth: number,
    readonly videoHeight: number,
  ) {}

  requestVideoFrameCallback(callback: (now: number) => void): number {
    this.callback = callback
    return 1
  }

  cancelVideoFrameCallback(): void {
    this.callback = null
  }

  /** Delivers one camera frame. */
  frame(now: number): void {
    const callback = this.callback
    this.callback = null
    callback?.(now)
  }
}

const bitmapSizes: { width: number; height: number }[] = []
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  bitmapSizes.length = 0
  vi.stubGlobal('createImageBitmap', async (_: unknown, options: { resizeWidth: number; resizeHeight: number }) => {
    bitmapSizes.push({ width: options.resizeWidth, height: options.resizeHeight })
    return { close() {} }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function started(width = 1280, height = 720) {
  const worker = new FakeWorker()
  const video = new FakeVideo(width, height)
  const engine = new AiEngine(() => worker)
  await engine.start(video as unknown as HTMLVideoElement)
  return { engine, worker, video }
}

/** Camera frames at 30 FPS, answering each AI frame right away. */
async function play(worker: FakeWorker, video: FakeVideo, count: number) {
  let answered = worker.frames().length
  for (let i = 0; i < count; i++) {
    video.frame((i * 1000) / 30)
    await flush()
    const frames = worker.frames()
    for (const frame of frames.slice(answered)) answer(worker, frame)
    answered = frames.length
  }
}

function answer(worker: FakeWorker, frame: Extract<ToWorker, { type: 'frame' }>) {
  worker.reply({ type: 'result', seq: frame.seq, timestampMs: frame.timestampMs, inferMs: 30, hands: [], evaluation: null })
}

describe('AiEngine', () => {
  it('loads MediaPipe, then sends the configuration with the frame aspect ratio', async () => {
    const { engine, worker } = await started()
    engine.configure({ exerciseType: 'thumb_opposition', rules: { enterThreshold: 0.3, exitThreshold: 0.45, minTrackingScore: 0.5 }, targetHand: 'left' })
    expect(worker.sent.map((m) => m.type)).toEqual(['init', 'configure', 'configure'])
    expect(worker.sent[0]).toMatchObject({ type: 'init', delegate: 'CPU' })
    expect(worker.sent.at(-1)).toMatchObject({ aspectRatio: 1280 / 720, config: { targetHand: 'left' } })
    expect(engine.stats()).toMatchObject({ delegate: 'CPU', initMs: 120 })
  })

  it('sends 15 frames per second from a 30 FPS camera, resized to 640 on the longer side', async () => {
    const { worker, video } = await started()
    await play(worker, video, 30)
    expect(worker.frames()).toHaveLength(15)
    expect(worker.frames().map((f) => f.seq)).toEqual([...Array(15).keys()])
    expect(bitmapSizes[0]).toEqual({ width: 640, height: 360 })
  })

  it('keeps 15 FPS when camera frames arrive on 60 Hz display refreshes', async () => {
    const { engine, worker, video } = await started()
    // 30 FPS camera; every third frame is shown one refresh late.
    const times = Array.from({ length: 90 }, (_, k) => Math.round(k * 2 + (k % 3 === 1 ? 1 : 0)) * (1000 / 60))
    let answered = 0
    for (const t of times) {
      video.frame(t)
      await flush()
      for (const frame of worker.frames().slice(answered)) answer(worker, frame)
      answered = worker.frames().length
    }
    const sentAt = worker.frames().map((f) => f.timestampMs)
    const gaps = sentAt.slice(1).map((t, i) => t - sentAt[i]!)

    expect(worker.frames()).toHaveLength(45)
    expect(Math.max(...gaps)).toBeLessThan(84)
    expect(Math.min(...gaps)).toBeGreaterThan(49.9)
    expect(engine.stats().droppedFrames).toBe(0)
  })

  it('sends the configuration once when configure is called before start', async () => {
    const worker = new FakeWorker()
    const engine = new AiEngine(() => worker)
    engine.configure({ exerciseType: 'hand_open_close', rules: { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 }, targetHand: 'right' })
    await engine.start(new FakeVideo(1280, 720) as unknown as HTMLVideoElement)
    expect(worker.sent.map((m) => m.type)).toEqual(['init', 'configure'])
    expect(worker.sent[1]).toMatchObject({ config: { targetHand: 'right' } })
  })

  it('keeps the aspect ratio of a portrait camera', async () => {
    const { worker, video } = await started(720, 1280)
    await play(worker, video, 1)
    expect(bitmapSizes[0]).toEqual({ width: 360, height: 640 })
  })

  it('skips frames while the worker is busy and counts them', async () => {
    const { engine, worker, video } = await started()
    for (let i = 0; i < 6; i++) {
      video.frame((i * 1000) / 15)
      await flush()
    }
    expect(worker.frames()).toHaveLength(1)
    expect(engine.stats().droppedFrames).toBe(5)

    answer(worker, worker.frames()[0]!)
    video.frame(400)
    await flush()
    expect(worker.frames()).toHaveLength(2)
  })

  it('passes results to listeners until they unsubscribe', async () => {
    const { engine, worker } = await started()
    const evaluations: unknown[] = []
    const frames: unknown[] = []
    const stopResults = engine.onResult((e) => evaluations.push(e))
    engine.onFrame((f) => frames.push(f))

    const hand = { hand: 'right' as const, trackingValid: true, repCount: 2, score: 0.9, landmarks: syntheticHand() }
    const evaluation = { exerciseType: 'hand_open_close' as const, trackingValid: true, pausedReason: null, repCount: 2, state: 'open' as const, openness: 0.9, events: [] }
    worker.reply({ type: 'result', seq: 7, timestampMs: 466, inferMs: 30, hands: [hand], evaluation })
    stopResults()
    worker.reply({ type: 'result', seq: 8, timestampMs: 533, inferMs: 30, hands: [hand], evaluation })

    expect(evaluations).toEqual([evaluation])
    expect(frames).toEqual([
      { seq: 7, timestampMs: 466, hands: [hand] },
      { seq: 8, timestampMs: 533, hands: [hand] },
    ])
    expect(engine.sampleForRender().map((h) => h.hand)).toEqual(['right'])
  })

  it('reports worker errors and accepts the next frame', async () => {
    const { engine, worker, video } = await started()
    const errors: string[] = []
    engine.onError((message) => errors.push(message))
    video.frame(0)
    await flush()
    worker.reply({ type: 'error', message: 'detect failed' })
    video.frame(100)
    await flush()
    expect(errors).toEqual(['detect failed'])
    expect(worker.frames()).toHaveLength(2)
  })

  it('stops the worker and the frame loop', async () => {
    const { engine, worker, video } = await started()
    engine.stop()
    video.frame(0)
    await flush()
    expect(worker.terminated).toBe(true)
    expect(worker.frames()).toHaveLength(0)
  })

  it('fails to start when MediaPipe cannot load', async () => {
    const worker = new FakeWorker()
    worker.postMessage = (message) => {
      if (message.type === 'init') queueMicrotask(() => worker.reply({ type: 'error', message: 'Could not load model' }))
    }
    const engine = new AiEngine(() => worker)
    await expect(engine.start(new FakeVideo(1280, 720) as unknown as HTMLVideoElement)).rejects.toThrow('Could not load model')
    expect(worker.terminated).toBe(true)
  })
})
