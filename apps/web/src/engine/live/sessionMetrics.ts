import type { ResultMetrics } from '@visionflow/shared'
import type { EvaluationResult } from '../ai/evaluators'

/** Collects the `resultMetrics` of a session from the AI results of the target hand. */
export class SessionMetrics {
  private startedAtMs: number | null = null
  private frames = 0
  private validFrames = 0
  private repCount = 0

  start(nowMs: number): void {
    this.startedAtMs = nowMs
    this.frames = 0
    this.validFrames = 0
    this.repCount = 0
  }

  add(result: EvaluationResult): void {
    if (this.startedAtMs === null) return
    this.frames += 1
    if (result.trackingValid) this.validFrames += 1
    this.repCount = result.repCount
  }

  get reps(): number {
    return this.repCount
  }

  result(nowMs: number): ResultMetrics {
    return {
      repCount: this.repCount,
      durationSeconds: this.startedAtMs === null ? 0 : Math.max(0, (nowMs - this.startedAtMs) / 1000),
      validTrackingRatio: this.frames === 0 ? 0 : this.validFrames / this.frames,
    }
  }
}
