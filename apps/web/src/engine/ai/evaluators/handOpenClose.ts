import type { EvaluationRules } from '@visionflow/shared'
import { bendCosine, clamp, distance, FINGER_CHAIN, FINGERS, LM, type Vec3 } from '../landmarks'
import { TrackingGate } from './trackingGate'
import type { CommonOptions, EvaluatorInput, PauseReason, TrackingEvent } from './types'

export type HandState = 'open' | 'closed' | 'partial'

export type HandOpenCloseEvent = TrackingEvent | { type: 'rep'; repCount: number }

export interface HandOpenCloseResult {
  exerciseType: 'hand_open_close'
  trackingValid: boolean
  pausedReason: PauseReason | null
  repCount: number
  state: HandState | null
  /** 0 = fist, 1 = open hand. */
  openness: number | null
  events: HandOpenCloseEvent[]
}

export interface HandOpenCloseOptions extends CommonOptions {
  /**
   * Time constant of the openness smoothing, in ms. The weight of a new frame depends on the time
   * since the previous one, so the count does not depend on the frame rate. Default 42: the same as
   * the weight 0.55 per frame of PR #5 at 30 FPS.
   */
  smoothingMs?: number
}

/**
 * Hand Open–Close (BRD §3.4), ported from `OpenCloseCounter` in
 * benchmarks/server-side-processing/server/app/processor.py (PR #5).
 *
 * A rep is open → closed → open. `rules.enterThreshold` is the openness counted as open,
 * `rules.exitThreshold` the openness counted as closed.
 */
export class HandOpenCloseEvaluator {
  private readonly gate: TrackingGate
  private readonly smoothingMs: number
  private readonly lostResetMs: number
  private smoothed: number | null = null
  private smoothedAtMs = 0
  private phase: 'idle' | 'open' | 'closed' = 'idle'
  private repCount = 0

  constructor(
    private readonly rules: EvaluationRules,
    options: HandOpenCloseOptions = {},
  ) {
    if (rules.enterThreshold <= rules.exitThreshold) {
      throw new Error('hand_open_close: enterThreshold must be greater than exitThreshold')
    }
    this.gate = new TrackingGate(rules.minTrackingScore, options)
    this.smoothingMs = options.smoothingMs ?? 42
    this.lostResetMs = options.lostResetMs ?? 2000
  }

  reset(): void {
    this.gate.reset()
    this.smoothed = null
    this.phase = 'idle'
    this.repCount = 0
  }

  update(input: EvaluatorInput): HandOpenCloseResult {
    const gate = this.gate.check(input)
    const events: HandOpenCloseEvent[] = [...gate.events]

    if (!gate.valid) {
      this.smoothed = null
      if (gate.lostForMs > this.lostResetMs) this.phase = 'idle'
      return this.result({ trackingValid: false, pausedReason: gate.reason, state: null, openness: null, events })
    }

    const raw = rawOpenness(gate.points, gate.palm)
    const dt = Math.max(0, input.timestampMs - this.smoothedAtMs)
    const alpha = 1 - Math.exp(-dt / this.smoothingMs)
    this.smoothed = this.smoothed === null ? raw : alpha * raw + (1 - alpha) * this.smoothed
    this.smoothedAtMs = input.timestampMs
    const openness = clamp(this.smoothed, 0, 1)

    let state: HandState = 'partial'
    if (openness >= this.rules.enterThreshold) {
      state = 'open'
      if (this.phase === 'closed') {
        this.repCount += 1
        events.push({ type: 'rep', repCount: this.repCount })
      }
      this.phase = 'open'
    } else if (openness <= this.rules.exitThreshold) {
      state = 'closed'
      if (this.phase === 'open') this.phase = 'closed'
    }
    return this.result({ trackingValid: true, pausedReason: null, state, openness, events })
  }

  private result(fields: Omit<HandOpenCloseResult, 'exerciseType' | 'repCount'>): HandOpenCloseResult {
    return { exerciseType: 'hand_open_close', repCount: this.repCount, ...fields }
  }
}

/**
 * Openness before smoothing, 0 to 1: 75% finger straightness from 3D joint angles
 * (rotation-invariant) + 25% fingertip-to-wrist distance in palm sizes.
 */
export function rawOpenness(points: readonly Vec3[], palm: number): number {
  const wrist = points[LM.WRIST]!
  let straightness = 0
  let tipDistance = 0
  for (const finger of FINGERS) {
    const [mcp, pip, dip, tip] = FINGER_CHAIN[finger].map((i) => points[i]!) as [Vec3, Vec3, Vec3, Vec3]
    const cos = 0.35 * bendCosine(wrist, mcp, pip) + 0.45 * bendCosine(mcp, pip, tip) + 0.2 * bendCosine(pip, dip, tip)
    straightness += clamp((cos + 0.25) / 1.1, 0, 1)
    tipDistance += distance(tip, wrist)
  }
  const extension = clamp((tipDistance / FINGERS.length / palm - 1) / 0.7, 0, 1)
  return 0.75 * (straightness / FINGERS.length) + 0.25 * extension
}
