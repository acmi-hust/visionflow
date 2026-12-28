import type { ExerciseType } from '@visionflow/shared'
import type { Finger } from '../landmarks'
import type { EvaluationResult } from '../evaluators/index'

export type ComponentKey = 'completion' | 'accuracy' | 'amplitude' | 'rhythm' | 'sustain'

export interface ScoreComponent {
  key: ComponentKey
  /** Measured value: ratio, palm sizes, or coefficient of variation, depending on the component. */
  value: number
  /** 0 to 100. */
  score: number
  weight: number
}

export interface RepScore {
  repIndex: number
  durationMs: number
  /** Median movement amplitude within the rep. */
  amplitude: number | null
  wrongTouches: number
  score: number | null
}

export interface SessionScore {
  /** 0 to 100, or null when there is not enough valid data. */
  score: number | null
  components: ScoreComponent[]
  reps: RepScore[]
  movements: number
  validTrackingRatio: number
}

/** Linear map from the `poor` value (score 0) to the `good` value (score 100). */
export interface Anchor {
  poor: number
  good: number
}

export interface ScorerOptions {
  /** Reps the patient was asked to do (repetitions × sets). Without it, completion is not scored. */
  targetReps?: number
  weights?: Partial<Record<ComponentKey, number>>
  anchors?: Partial<Record<'amplitude' | 'rhythm' | 'sustain', Anchor>>
  /** Below this share of valid frames the session gets no score. Default 0.5. */
  minValidTracking?: number
}

const DEFAULT_WEIGHTS: Record<ComponentKey, number> = { completion: 25, accuracy: 20, amplitude: 25, rhythm: 15, sustain: 15 }

/** Thumb Opposition amplitude: thumb opening after a touch, in palm sizes. Open–Close: openness range of a rep. */
const DEFAULT_ANCHORS: Record<ExerciseType, Record<'amplitude' | 'rhythm' | 'sustain', Anchor>> = {
  thumb_opposition: { amplitude: { poor: 0.45, good: 1.2 }, rhythm: { poor: 0.6, good: 0.15 }, sustain: { poor: 0.5, good: 0.9 } },
  hand_open_close: { amplitude: { poor: 0.4, good: 0.8 }, rhythm: { poor: 0.6, good: 0.15 }, sustain: { poor: 0.5, good: 0.9 } },
}

/** Fewest movements for rhythm and sustain to be measured. */
const MIN_MOVEMENTS = 6

export const linear = ({ poor, good }: Anchor, value: number): number =>
  Math.round(100 * Math.min(1, Math.max(0, (value - poor) / (good - poor))))

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length

/**
 * Exercise performance score from evaluator results. Not a clinical rating (BRD §3.4: out of scope).
 *
 * A movement is one touch (Thumb Opposition) or one rep (Open–Close). Components:
 * completion (reps / target), accuracy (correct touches / all touches), amplitude (median movement size),
 * rhythm (coefficient of variation of the time between movements), sustain (amplitude of the last third
 * of movements / first third).
 */
export class SessionScorer {
  private readonly weights: Record<ComponentKey, number>
  private readonly anchors: Record<'amplitude' | 'rhythm' | 'sustain', Anchor>
  private readonly minValidTracking: number
  private frames = 0
  private validFrames = 0
  private repCount = 0
  private correctTouches = 0
  private wrongTouches = 0
  private readonly movementTimes: number[] = []
  private readonly amplitudes: number[] = []
  private readonly reps: RepScore[] = []
  private repStartMs: number | null = null
  private repAmplitudes: number[] = []
  private repWrong = 0
  /** Thumb Opposition: finger touched last and the widest opening from it since. */
  private lastTouched: Finger | null = null
  private opening = 0
  /** Open–Close: openness extremes since the last rep. */
  private minOpen = Infinity
  private maxOpen = -Infinity

  constructor(
    private readonly exercise: ExerciseType,
    private readonly options: ScorerOptions = {},
  ) {
    this.weights = { ...DEFAULT_WEIGHTS, ...options.weights }
    this.anchors = { ...DEFAULT_ANCHORS[exercise], ...options.anchors }
    this.minValidTracking = options.minValidTracking ?? 0.5
  }

  push(result: EvaluationResult, timestampMs: number): void {
    this.frames += 1
    if (result.trackingValid) this.validFrames += 1
    this.repStartMs ??= timestampMs
    if (result.exerciseType === 'thumb_opposition') this.pushThumb(result, timestampMs)
    else this.pushOpenClose(result, timestampMs)
  }

  private pushThumb(result: Extract<EvaluationResult, { exerciseType: 'thumb_opposition' }>, now: number): void {
    if (this.lastTouched && result.distances) this.opening = Math.max(this.opening, result.distances[this.lastTouched])
    for (const e of result.events) {
      if (e.type === 'touch' || e.type === 'wrong_finger') {
        if (e.type === 'touch') this.correctTouches += 1
        else {
          this.wrongTouches += 1
          this.repWrong += 1
        }
        if (this.lastTouched && this.opening > 0) {
          this.amplitudes.push(this.opening)
          this.repAmplitudes.push(this.opening)
        }
        this.movementTimes.push(now)
        this.lastTouched = e.finger
        this.opening = 0
      } else if (e.type === 'rep') {
        this.closeRep(now)
      } else if (e.type === 'sequence_reset' || e.type === 'tracking_lost') {
        this.lastTouched = null
        this.opening = 0
      }
    }
  }

  private pushOpenClose(result: Extract<EvaluationResult, { exerciseType: 'hand_open_close' }>, now: number): void {
    if (result.openness !== null) {
      this.minOpen = Math.min(this.minOpen, result.openness)
      this.maxOpen = Math.max(this.maxOpen, result.openness)
    }
    for (const e of result.events) {
      if (e.type === 'rep') {
        const range = this.maxOpen - this.minOpen
        this.amplitudes.push(range)
        this.repAmplitudes.push(range)
        this.movementTimes.push(now)
        this.closeRep(now)
        this.minOpen = Infinity
        this.maxOpen = -Infinity
      } else if (e.type === 'tracking_lost') {
        this.minOpen = Infinity
        this.maxOpen = -Infinity
      }
    }
  }

  private closeRep(now: number): void {
    this.repCount += 1
    const amplitude = this.repAmplitudes.length ? median(this.repAmplitudes) : null
    const parts: [number, number][] = []
    if (amplitude !== null) parts.push([linear(this.anchors.amplitude, amplitude), this.weights.amplitude])
    if (this.exercise === 'thumb_opposition') {
      const touches = this.repAmplitudes.length + 1
      parts.push([Math.round((100 * touches) / (touches + this.repWrong)), this.weights.accuracy])
    }
    this.reps.push({
      repIndex: this.repCount,
      durationMs: now - this.repStartMs!,
      amplitude,
      wrongTouches: this.repWrong,
      score: weighted(parts),
    })
    this.repStartMs = now
    this.repAmplitudes = []
    this.repWrong = 0
  }

  summary(): SessionScore {
    const validTrackingRatio = this.frames ? this.validFrames / this.frames : 0
    const components: ScoreComponent[] = []
    const add = (key: ComponentKey, value: number, score: number) => components.push({ key, value, score, weight: this.weights[key] })

    if (this.options.targetReps) {
      const ratio = Math.min(1, this.repCount / this.options.targetReps)
      add('completion', ratio, Math.round(100 * ratio))
    }
    const touches = this.correctTouches + this.wrongTouches
    if (this.exercise === 'thumb_opposition' && touches > 0) {
      const ratio = this.correctTouches / touches
      add('accuracy', ratio, Math.round(100 * ratio))
    }
    if (this.amplitudes.length) {
      const amplitude = median(this.amplitudes)
      add('amplitude', amplitude, linear(this.anchors.amplitude, amplitude))
    }
    const intervals = this.movementTimes.slice(1).map((t, i) => t - this.movementTimes[i]!)
    if (intervals.length >= MIN_MOVEMENTS - 1) {
      const cv = Math.sqrt(mean(intervals.map((x) => (x - mean(intervals)) ** 2))) / mean(intervals)
      add('rhythm', cv, linear(this.anchors.rhythm, cv))
    }
    if (this.amplitudes.length >= MIN_MOVEMENTS) {
      const third = Math.floor(this.amplitudes.length / 3)
      const ratio = mean(this.amplitudes.slice(-third)) / mean(this.amplitudes.slice(0, third))
      add('sustain', ratio, linear(this.anchors.sustain, ratio))
    }

    const enough = validTrackingRatio >= this.minValidTracking && components.length > 0
    return {
      score: enough ? weighted(components.map((c) => [c.score, c.weight])) : null,
      components,
      reps: [...this.reps],
      movements: this.movementTimes.length,
      validTrackingRatio,
    }
  }
}

function weighted(parts: readonly (readonly [number, number])[]): number | null {
  const total = parts.reduce((a, [, w]) => a + w, 0)
  return total > 0 ? Math.round(parts.reduce((a, [s, w]) => a + s * w, 0) / total) : null
}
