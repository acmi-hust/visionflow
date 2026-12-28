export interface CameraSession {
  stream: MediaStream
  /** False when only the camera could be opened: self-guided sessions still work. */
  hasMicrophone: boolean
}

export type CameraErrorKind = 'denied' | 'not_found' | 'unavailable'

const VIDEO: MediaTrackConstraints = { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }

/** Opens the front camera and the microphone; falls back to the camera alone. */
export async function openCamera(): Promise<CameraSession> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: true }), hasMicrophone: true }
  } catch {
    return { stream: await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false }), hasMicrophone: false }
  }
}

export function cameraErrorKind(error: unknown): CameraErrorKind {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'not_found'
  return 'unavailable'
}

export function stopStream(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

/** RMS of normal speech near the device; louder input shows as full. */
const FULL_SCALE_RMS = 0.2

/** Microphone loudness for the check before a session. */
export class MicLevel {
  private readonly analyser: AnalyserNode
  private readonly samples: Float32Array<ArrayBuffer>

  /**
   * Browsers start audio only from a user gesture, so create `context` in the click handler,
   * before awaiting the camera permission.
   */
  constructor(
    private readonly context: AudioContext,
    stream: MediaStream,
  ) {
    this.analyser = context.createAnalyser()
    this.analyser.fftSize = 512
    this.samples = new Float32Array(this.analyser.fftSize)
    context.createMediaStreamSource(stream).connect(this.analyser)
  }

  /** 0 = silence, 1 = loud speech. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.samples)
    let sum = 0
    for (const value of this.samples) sum += value * value
    return Math.min(1, Math.sqrt(sum / this.samples.length) / FULL_SCALE_RMS)
  }

  close(): void {
    void this.context.close()
  }
}
