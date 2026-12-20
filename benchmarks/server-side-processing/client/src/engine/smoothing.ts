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
  private tracks: SmoothedHandTrack[] = []
  private lastUpdateMs = 0

  reset(): void {
    this.tracks = []
    this.lastUpdateMs = 0
  }

  pushServerHands(hands: HandResult[], nowMs: number): void {
    // Reset stale tracks if tracking was lost for > 350ms
    if (hands.length === 0 || nowMs - this.lastUpdateMs > 350) {
      if (hands.length === 0) {
        this.tracks = []
        return
      }
      this.tracks = []
    }

    this.lastUpdateMs = nowMs
    const tSec = nowMs / 1000.0

    // Resize track list to match detected hand count
    while (this.tracks.length > hands.length) {
      this.tracks.pop()
    }

    for (let h = 0; h < hands.length; h++) {
      const incoming = hands[h]
      if (!incoming.landmarks || incoming.landmarks.length < 21) continue

      let track = this.tracks[h]
      if (!track) {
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
        track = {
          filters,
          prevLandmarks: initial,
          currLandmarks: initial,
          prevTsMs: nowMs,
          currTsMs: nowMs,
          handedness: incoming.handedness,
          score: incoming.score,
        }
        this.tracks[h] = track
      } else {
        const filtered = incoming.landmarks.map(
          ([x, y, z], idx): [number, number, number] => [
            track.filters[idx][0].filter(x, tSec),
            track.filters[idx][1].filter(y, tSec),
            track.filters[idx][2].filter(z, tSec),
          ]
        )
        track.prevLandmarks = track.currLandmarks
        track.prevTsMs = track.currTsMs
        track.currLandmarks = filtered
        track.currTsMs = nowMs
        track.handedness = incoming.handedness
        track.score = incoming.score
      }
    }
  }

  sampleForRender(nowMs: number): HandResult[] {
    if (this.tracks.length === 0 || nowMs - this.lastUpdateMs > 400) {
      return []
    }

    return this.tracks.map((track) => {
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
      return {
        handedness: track.handedness,
        score: track.score,
        landmarks,
      }
    })
  }
}
