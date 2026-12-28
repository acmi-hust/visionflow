import type { EvaluationRules } from '@visionflow/shared'
import { distance, FINGER_CHAIN, FINGERS, LM, type Finger, type Vec3 } from '../landmarks'
import { TrackingGate } from './trackingGate'
import type { CommonOptions, EvaluatorInput, PauseReason, TrackingEvent } from './types'

export type ThumbOppositionEvent =
  | TrackingEvent
  | { type: 'touch'; finger: Finger; step: number }
  | { type: 'wrong_finger'; finger: Finger; expected: Finger }
  | { type: 'rep'; repCount: number }
  | { type: 'sequence_reset' }

export interface ThumbOppositionResult {
  exerciseType: 'thumb_opposition'
  trackingValid: boolean
  pausedReason: PauseReason | null
  repCount: number
  nextFinger: Finger
  /** Fingers already touched in the current rep. */
  step: number
  contact: Finger | null
  /** Thumb tip to each fingertip, in palm sizes. */
  distances: Record<Finger, number> | null
  events: ThumbOppositionEvent[]
}

export interface ThumbOppositionOptions extends CommonOptions {
  /** Default: index, middle, ring, pinky. */
  sequence?: readonly Finger[]
  /** Minimum contact duration for a touch. Default 60. */
  minHoldMs?: number
  /** Weight of the z axis in distances; MediaPipe z is the noisiest axis. Default 1. */
  depthWeight?: number
  /**
   * Maximum thumb-to-fingertip / thumb-to-PIP distance for a contact to start. Rejects the thumb
   * lying across a curled finger, as in a fist. Default 0.7.
   */
  maxTipRatio?: number
}

interface Measurement {
  distances: Record<Finger, number>
  tipRatios: Record<Finger, number>
}

interface Contact {
  finger: Finger
  sinceMs: number
  /** Already reported, or not eligible to count. */
  handled: boolean
}

/**
 * Thumb Opposition (BRD §3.4): the thumb tip touches each fingertip in order.
 *
 * A contact starts when the thumb-to-fingertip distance is at most `rules.enterThreshold`
 * and ends when it is at least `rules.exitThreshold`.
 */
export class ThumbOppositionEvaluator {
  private readonly gate: TrackingGate
  private readonly sequence: readonly Finger[]
  private readonly minHoldMs: number
  private readonly lostResetMs: number
  private readonly depthWeight: number
  private readonly maxTipRatio: number
  private step = 0
  private repCount = 0
  private contact: Contact | null = null
  /** False after (re)start until the thumb is seen away from all fingers. */
  private armed = false

  constructor(
    private readonly rules: EvaluationRules,
    options: ThumbOppositionOptions = {},
  ) {
    if (rules.enterThreshold >= rules.exitThreshold) {
      throw new Error('thumb_opposition: enterThreshold must be less than exitThreshold')
    }
    this.sequence = options.sequence ?? FINGERS
    if (this.sequence.length === 0) throw new Error('thumb_opposition: sequence is empty')
    this.gate = new TrackingGate(rules.minTrackingScore, options)
    this.minHoldMs = options.minHoldMs ?? 60
    this.lostResetMs = options.lostResetMs ?? 2000
    this.depthWeight = options.depthWeight ?? 1
    this.maxTipRatio = options.maxTipRatio ?? 0.7
  }

  reset(): void {
    this.gate.reset()
    this.step = 0
    this.repCount = 0
    this.contact = null
    this.armed = false
  }

  update(input: EvaluatorInput): ThumbOppositionResult {
    const gate = this.gate.check(input)
    const events: ThumbOppositionEvent[] = [...gate.events]

    if (!gate.valid) {
      this.contact = null
      this.armed = false
      if (gate.lostForMs > this.lostResetMs && this.step > 0) {
        this.step = 0
        events.push({ type: 'sequence_reset' })
      }
      return this.result(false, gate.reason, null, events)
    }

    const measurement = this.measure(gate.points, gate.palm)
    this.updateContact(measurement, input.timestampMs)
    this.registerTouch(input.timestampMs, events)
    return this.result(true, null, measurement.distances, events)
  }

  private updateContact({ distances, tipRatios }: Measurement, now: number): void {
    const closest = FINGERS.reduce((a, b) => (distances[b] < distances[a] ? b : a))
    const touching = distances[closest] <= this.rules.enterThreshold && tipRatios[closest] <= this.maxTipRatio

    if (!this.contact) {
      // A contact already present at (re)start is never counted.
      if (touching) this.contact = { finger: closest, sinceMs: now, handled: !this.armed }
    } else if (distances[this.contact.finger] >= this.rules.exitThreshold) {
      this.contact = null
    } else if (touching && closest !== this.contact.finger && distances[this.contact.finger] > this.rules.enterThreshold) {
      // Slid onto another fingertip. While still within enterThreshold of the current one
      // (the thumb covers two adjacent tips), the contact stays. A slide before the thumb was
      // ever seen away continues a contact that existed at (re)start, so it does not count either.
      this.contact = { finger: closest, sinceMs: now, handled: !this.armed }
    }

    if (distances[closest] >= this.rules.exitThreshold) this.armed = true
  }

  private registerTouch(now: number, events: ThumbOppositionEvent[]): void {
    const contact = this.contact
    if (!contact || contact.handled || now - contact.sinceMs < this.minHoldMs) return
    contact.handled = true

    const expected = this.sequence[this.step]!
    if (contact.finger !== expected) {
      events.push({ type: 'wrong_finger', finger: contact.finger, expected })
      return
    }
    this.step += 1
    events.push({ type: 'touch', finger: contact.finger, step: this.step })
    if (this.step === this.sequence.length) {
      this.step = 0
      this.repCount += 1
      events.push({ type: 'rep', repCount: this.repCount })
    }
  }

  private measure(points: readonly Vec3[], palm: number): Measurement {
    const weighted = (p: Vec3): Vec3 => [p[0], p[1], p[2] * this.depthWeight]
    const thumb = weighted(points[LM.THUMB_TIP]!)
    const distances = {} as Record<Finger, number>
    const tipRatios = {} as Record<Finger, number>
    for (const finger of FINGERS) {
      const [, pip, , tip] = FINGER_CHAIN[finger]
      const toTip = distance(thumb, weighted(points[tip]!))
      distances[finger] = toTip / palm
      tipRatios[finger] = toTip / Math.max(distance(thumb, weighted(points[pip]!)), 1e-6)
    }
    return { distances, tipRatios }
  }

  private result(
    trackingValid: boolean,
    pausedReason: PauseReason | null,
    distances: Record<Finger, number> | null,
    events: ThumbOppositionEvent[],
  ): ThumbOppositionResult {
    return {
      exerciseType: 'thumb_opposition',
      trackingValid,
      pausedReason,
      repCount: this.repCount,
      nextFinger: this.sequence[this.step]!,
      step: this.step,
      contact: this.contact?.finger ?? null,
      distances,
      events,
    }
  }
}
