import type { Hand, Landmark } from '@visionflow/shared'

export interface OneEuroOptions {
  /** Cutoff frequency at rest, in Hz: lower = smoother, more lag. Default 1.8. */
  minCutoff?: number
  /** How fast the cutoff rises with speed: higher = less lag on fast moves. Default 0.35. */
  beta?: number
  /** Cutoff for the speed estimate, in Hz. Default 1. */
  dCutoff?: number
}

const DEFAULTS: Required<OneEuroOptions> = { minCutoff: 1.8, beta: 0.35, dCutoff: 1 }

/** Weight of the new sample for a low-pass filter at `cutoffHz` after `dtSec`. */
const smoothingFactor = (dtSec: number, cutoffHz: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dtSec))

/**
 * One-Euro filter (Casiez et al., CHI 2012), ported from
 * benchmarks/server-side-processing/client/src/engine/smoothing.ts (PR #5).
 * Smoothing depends on the time between samples, not on the frame rate.
 */
export class OneEuroFilter {
  private readonly options: Required<OneEuroOptions>
  private value: number | null = null
  private speed = 0
  private lastMs = 0

  constructor(options: OneEuroOptions = {}) {
    this.options = { ...DEFAULTS, ...options }
  }

  reset(): void {
    this.value = null
    this.speed = 0
  }

  filter(value: number, timestampMs: number): number {
    if (this.value === null) {
      this.value = value
      this.lastMs = timestampMs
      return value
    }
    const dt = Math.max(1e-3, (timestampMs - this.lastMs) / 1000)
    this.lastMs = timestampMs

    const { minCutoff, beta, dCutoff } = this.options
    const a = smoothingFactor(dt, dCutoff)
    this.speed = a * ((value - this.value) / dt) + (1 - a) * this.speed
    const b = smoothingFactor(dt, minCutoff + beta * Math.abs(this.speed))
    this.value = b * value + (1 - b) * this.value
    return this.value
  }
}

export interface SmoothedHand {
  hand: Hand
  trackingValid: boolean
  landmarks: Landmark[]
}

/** What the smoother needs from a result; a HandFrame fits. */
export type HandLandmarks = Omit<SmoothedHand, 'landmarks'> & { landmarks: readonly Landmark[] }

export interface SmootherOptions extends OneEuroOptions {
  /** A hand not updated for longer is no longer drawn and later restarts unfiltered. Default 250. */
  holdMs?: number
}

interface Track {
  filters: OneEuroFilter[]
  previous: Landmark[]
  current: Landmark[]
  previousMs: number
  currentMs: number
  trackingValid: boolean
}

/**
 * Filters each landmark of each hand with One-Euro as AI results arrive (15 FPS) and
 * interpolates between the last two results for drawing at the display rate (60 FPS).
 * For drawing only: evaluators take the raw landmarks, on which their thresholds were measured.
 */
export class LandmarkSmoother {
  private readonly tracks = new Map<Hand, Track>()
  private readonly options: OneEuroOptions
  private readonly holdMs: number

  constructor({ holdMs = 250, ...options }: SmootherOptions = {}) {
    this.options = options
    this.holdMs = holdMs
  }

  reset(): void {
    this.tracks.clear()
  }

  push(hands: readonly HandLandmarks[], nowMs: number): void {
    for (const { hand, trackingValid, landmarks } of hands) {
      let track = this.tracks.get(hand)
      if (track && nowMs - track.currentMs > this.holdMs) track = undefined

      const filters = track?.filters ?? Array.from({ length: landmarks.length * 3 }, () => new OneEuroFilter(this.options))
      const filtered = landmarks.map((p, i) => ({
        x: filters[i * 3]!.filter(p.x, nowMs),
        y: filters[i * 3 + 1]!.filter(p.y, nowMs),
        z: filters[i * 3 + 2]!.filter(p.z, nowMs),
      }))

      if (track) {
        track.previous = track.current
        track.previousMs = track.currentMs
        track.current = filtered
        track.currentMs = nowMs
        track.trackingValid = trackingValid
      } else {
        this.tracks.set(hand, { filters, previous: filtered, current: filtered, previousMs: nowMs, currentMs: nowMs, trackingValid })
      }
    }
  }

  /** Hands to draw at `nowMs`: half way between the last two results when one arrives, then easing to the last. */
  sample(nowMs: number): SmoothedHand[] {
    const out: SmoothedHand[] = []
    for (const [hand, track] of this.tracks) {
      if (nowMs - track.currentMs > this.holdMs) {
        this.tracks.delete(hand)
        continue
      }
      const span = Math.min(180, Math.max(16, track.currentMs - track.previousMs))
      const t = Math.min(1, Math.max(0, (nowMs - track.currentMs) / span + 0.5))
      const landmarks = track.current.map((c, i) => {
        const p = track.previous[i]!
        return { x: p.x + (c.x - p.x) * t, y: p.y + (c.y - p.y) * t, z: p.z + (c.z - p.z) * t }
      })
      out.push({ hand, trackingValid: track.trackingValid, landmarks })
    }
    return out
  }
}
