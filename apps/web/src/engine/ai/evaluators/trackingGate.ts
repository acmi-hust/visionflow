import { LANDMARKS_PER_HAND } from '@visionflow/shared'
import { distance, LM, palmSize, toUniformSpace, type Vec3 } from '../landmarks'
import type { CommonOptions, EvaluatorInput, LossReason, PauseReason, TrackingEvent } from './types'

export type GateResult =
  | { valid: true; points: Vec3[]; palm: number; events: TrackingEvent[] }
  | { valid: false; reason: PauseReason; events: TrackingEvent[]; lostForMs: number }

/** Accepts or rejects each frame for evaluation. BRD §3.4: no counting while tracking is lost. */
export class TrackingGate {
  private readonly aspectRatio: number
  private readonly resumeFrames: number
  private readonly maxJumpPalms: number
  private previous: { wrist: Vec3; palm: number } | null = null
  private stableFrames = 0
  private paused = true
  private lostSinceMs: number | null = null

  constructor(
    private readonly minTrackingScore: number,
    options: CommonOptions = {},
  ) {
    this.aspectRatio = options.aspectRatio ?? 1
    this.resumeFrames = options.resumeFrames ?? 3
    this.maxJumpPalms = options.maxJumpPalms ?? 1
  }

  reset(): void {
    this.previous = null
    this.stableFrames = 0
    this.paused = true
    this.lostSinceMs = null
  }

  check(input: EvaluatorInput): GateResult {
    const now = input.timestampMs
    const problem = this.findProblem(input)
    if (problem) return this.lose(problem, now)

    const points = toUniformSpace(input.landmarks!, this.aspectRatio)
    const palm = palmSize(points)
    if (palm < 1e-4) return this.lose('invalid_landmarks', now)

    // The reference moves even on a jump, so a hand that really moved is followed again.
    const previous = this.previous
    this.previous = { wrist: points[LM.WRIST]!, palm }
    if (previous && distance(points[LM.WRIST]!, previous.wrist) / Math.max(palm, previous.palm) > this.maxJumpPalms) {
      return this.lose('jump', now)
    }

    this.stableFrames += 1
    if (this.paused && this.stableFrames < this.resumeFrames) {
      return { valid: false, reason: 'warming_up', events: [], lostForMs: this.lostForMs(now) }
    }

    const events: TrackingEvent[] = this.paused && this.lostSinceMs !== null ? [{ type: 'tracking_resumed' }] : []
    this.paused = false
    this.lostSinceMs = null
    return { valid: true, points, palm, events }
  }

  private findProblem({ landmarks, score }: EvaluatorInput): LossReason | null {
    if (!landmarks || landmarks.length === 0) return 'no_hand'
    if (score < this.minTrackingScore) return 'low_score'
    if (landmarks.length !== LANDMARKS_PER_HAND) return 'invalid_landmarks'
    if (!landmarks.every((p) => Number.isFinite(p.x + p.y + p.z))) return 'invalid_landmarks'
    return null
  }

  private lose(reason: LossReason, now: number): GateResult {
    if (reason !== 'jump') this.previous = null
    this.stableFrames = 0
    const events: TrackingEvent[] = []
    if (!this.paused) {
      events.push({ type: 'tracking_lost', reason })
      this.lostSinceMs = now
    }
    this.paused = true
    return { valid: false, reason, events, lostForMs: this.lostForMs(now) }
  }

  private lostForMs(now: number): number {
    return this.lostSinceMs === null ? 0 : now - this.lostSinceMs
  }
}
