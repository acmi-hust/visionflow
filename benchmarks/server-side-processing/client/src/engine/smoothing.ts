import type { HandResult } from '../types'

/**
 * CHI 2012 One-Euro Filter for low-jitter, low-lag real-time signal smoothing.
 * Stationary joints get heavy smoothing (minCutoff); fast motion adapts dynamically (beta).
 */
class OneEuro1D {
  private readonly minCutoff: number
  private readonly beta: number
  private readonly dCutoff: number
  private xPrev: number | null = null
  private dxPrev = 0
  private tPrev = 0

  constructor(minCutoff = 1.8, beta = 0.35, dCutoff = 1.0) {
    this.minCutoff = minCutoff
    this.beta = beta
    this.dCutoff = dCutoff
  }

  private alpha(dt: number, cutoff: number): number {
    const tau = 1.0 / (2.0 * Math.PI * cutoff)
    return 1.0 / (1.0 + tau / dt)
  }

  filter(value: number, timestampSec: number): number {
    if (this.xPrev === null) {
      this.xPrev = value
      this.tPrev = timestampSec
      return value
    }

    const dt = Math.max(1e-3, timestampSec - this.tPrev)
    this.tPrev = timestampSec

    const dx = (value - this.xPrev) / dt
    const aD = this.alpha(dt, this.dCutoff)
    const edx = aD * dx + (1.0 - aD) * this.dxPrev
    this.dxPrev = edx

    const cutoff = this.minCutoff + this.beta * Math.abs(edx)
    const aX = this.alpha(dt, cutoff)
    const filtered = aX * value + (1.0 - aX) * this.xPrev
    this.xPrev = filtered
    return filtered
  }
}

interface SmoothedHandTrack {
  filters: [OneEuro1D, OneEuro1D, OneEuro1D][]
  prevLandmarks: [number, number, number][]
  currLandmarks: [number, number, number][]
  prevTsMs: number
  currTsMs: number
  handedness: string
  score: number
}

/**
 * Applies per-landmark One-Euro filtering on incoming server AI results and
 * interpolates smoothly at 60 FPS on the local render loop.
 */
export class HandMotionSmoother {
  private readonly tracks = new Map<string, SmoothedHandTrack>()

  reset(): void {
    this.tracks.clear()
  }

  pushServerHands(hands: HandResult[], nowMs: number): void {
    const tSec = nowMs / 1000.0
    const seen = new Set<string>()

    for (let h = 0; h < hands.length; h++) {
      const incoming = hands[h]
      if (!incoming.landmarks || incoming.landmarks.length < 21) continue

      const key =
        incoming.handedness === 'Left' || incoming.handedness === 'Right'
          ? incoming.handedness
          : `hand-${h}`
      seen.add(key)

      const existing = this.tracks.get(key)
      // Reset track if this specific hand was absent > 350ms
      if (!existing || nowMs - existing.currTsMs > 350) {
        const filters: [OneEuro1D, OneEuro1D, OneEuro1D][] = Array.from(
          { length: 21 },
          () => [new OneEuro1D(), new OneEuro1D(), new OneEuro1D()]
        )
        const initial = incoming.landmarks.map(
          ([x, y, z], idx): [number, number, number] => [
            filters[idx][0].filter(x, tSec),
            filters[idx][1].filter(y, tSec),
            filters[idx][2].filter(z, tSec),
          ]
        )
        this.tracks.set(key, {
          filters,
          prevLandmarks: initial,
          currLandmarks: initial,
          prevTsMs: nowMs,
          currTsMs: nowMs,
          handedness: incoming.handedness,
          score: incoming.score,
        })
      } else {
        const filtered = incoming.landmarks.map(
          ([x, y, z], idx): [number, number, number] => [
            existing.filters[idx][0].filter(x, tSec),
            existing.filters[idx][1].filter(y, tSec),
            existing.filters[idx][2].filter(z, tSec),
          ]
        )
        existing.prevLandmarks = existing.currLandmarks
        existing.prevTsMs = existing.currTsMs
        existing.currLandmarks = filtered
        existing.currTsMs = nowMs
        existing.handedness = incoming.handedness
        existing.score = incoming.score
      }
    }

    // Prune hands absent for > 250ms
    for (const [key, track] of this.tracks.entries()) {
      if (!seen.has(key) && nowMs - track.currTsMs > 250) {
        this.tracks.delete(key)
      }
    }
  }

  sampleForRender(nowMs: number): HandResult[] {
    const out: HandResult[] = []
    for (const track of this.tracks.values()) {
      if (nowMs - track.currTsMs > 350) continue
      const span = Math.max(16, Math.min(180, track.currTsMs - track.prevTsMs))
      // Smoothly ease from prev -> curr over one server interval (clamped at 1.0, no overshoot)
      const alpha = Math.max(0, Math.min(1, (nowMs - track.currTsMs) / span + 0.5))
      const landmarks: [number, number, number][] = track.currLandmarks.map(
        (curr, idx) => {
          const prev = track.prevLandmarks[idx]
          return [
            prev[0] + (curr[0] - prev[0]) * alpha,
            prev[1] + (curr[1] - prev[1]) * alpha,
            prev[2] + (curr[2] - prev[2]) * alpha,
          ]
        }
      )
      out.push({
        handedness: track.handedness,
        score: track.score,
        landmarks,
      })
    }
    return out
  }
}
