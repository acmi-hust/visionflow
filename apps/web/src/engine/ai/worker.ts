import { HandLandmarker } from '@mediapipe/tasks-vision'
import { loadAsset, MEDIAPIPE_FILES } from './assets'
import { FrameProcessor } from './frameProcessor'
import type { Delegate, FromWorker, ToWorker } from './protocol'

// MediaPipe Hand Landmarker and the evaluators, off the main thread (PR #6).

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
  postMessage(message: FromWorker): void
}

const processor = new FrameProcessor()
let landmarker: HandLandmarker | null = null
let lastTimestampMs = -1

scope.onmessage = ({ data }) => {
  handle(data).catch((error: unknown) => scope.postMessage({ type: 'error', message: String(error) }))
}

async function handle(message: ToWorker): Promise<void> {
  switch (message.type) {
    case 'init': {
      const start = performance.now()
      const { delegate } = await init(message.assetBase, message.delegate)
      scope.postMessage({ type: 'ready', initMs: performance.now() - start, delegate })
      return
    }
    case 'configure':
      processor.configure(message.config, message.aspectRatio)
      return
    case 'reset':
      processor.reset()
      return
    case 'frame':
      detect(message)
  }
}

async function init(assetBase: string, delegate: Delegate): Promise<{ delegate: Delegate }> {
  const [loader, binary, model] = await Promise.all(
    [MEDIAPIPE_FILES.wasmLoader, MEDIAPIPE_FILES.wasmBinary, MEDIAPIPE_FILES.model].map((file) => loadAsset(assetBase + file)),
  )
  // Object URLs of the cached files, so nothing is downloaded twice.
  const fileset = { wasmLoaderPath: URL.createObjectURL(loader!), wasmBinaryPath: URL.createObjectURL(binary!) }
  const modelAssetBuffer = new Uint8Array(await model!.arrayBuffer())

  const create = (d: Delegate) =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer, delegate: d },
      runningMode: 'VIDEO',
      // With 1 hand MediaPipe keeps the clearer one, often the resting hand (PR #6, A2).
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })

  try {
    landmarker = await create(delegate)
    return { delegate }
  } catch (error) {
    if (delegate === 'CPU') throw error
    landmarker = await create('CPU')
    return { delegate: 'CPU' }
  }
}

function detect({ seq, timestampMs, bitmap }: Extract<ToWorker, { type: 'frame' }>): void {
  try {
    if (!landmarker) throw new Error('Frame before init')
    // MediaPipe VIDEO mode needs strictly increasing timestamps.
    lastTimestampMs = Math.max(timestampMs, lastTimestampMs + 1)
    const start = performance.now()
    const result = landmarker.detectForVideo(bitmap, lastTimestampMs)
    const inferMs = performance.now() - start

    const detected = result.landmarks.map((landmarks, i) => ({
      label: result.handedness[i]?.[0]?.categoryName ?? '',
      score: result.handedness[i]?.[0]?.score ?? 0,
      landmarks,
    }))
    scope.postMessage({ type: 'result', seq, timestampMs, inferMs, ...processor.process(detected, timestampMs) })
  } finally {
    bitmap.close()
  }
}
