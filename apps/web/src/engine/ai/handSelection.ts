import type { Hand, Landmark } from '@visionflow/shared'
import { LM } from './landmarks'

/** One hand as MediaPipe returns it. */
export interface DetectedHand {
  /** MediaPipe handedness: 'Left' or 'Right'. */
  label: string
  /** Handedness confidence, 0 to 1. */
  score: number
  landmarks: readonly Landmark[]
}

export type AssignedHands = Partial<Record<Hand, DetectedHand>>

const SIDE_BY_LABEL: Partial<Record<string, Hand>> = { Left: 'left', Right: 'right' }
const OPPOSITE: Record<Hand, Hand> = { left: 'right', right: 'left' }

/**
 * Gives each detected hand a side. On a frame that is not mirrored, MediaPipe labels the
 * person's own hand, so the label decides. When both hands get the same label, the hand
 * nearer to where that side was last seen keeps it (the higher score if there is no history)
 * and the other hand takes the opposite side.
 */
export class HandAssigner {
  private lastWrist: Partial<Record<Hand, Landmark>> = {}

  reset(): void {
    this.lastWrist = {}
  }

  assign(detected: readonly DetectedHand[]): AssignedHands {
    const hands = detected.slice(0, 2)
    const sides = hands.map((h) => SIDE_BY_LABEL[h.label])
    const assigned: AssignedHands = {}

    const [first, second] = hands
    const side = sides[0]
    if (first && second && side && side === sides[1]) {
      const keep = this.nearer(side, first, second) ?? (first.score >= second.score ? first : second)
      assigned[side] = keep
      assigned[OPPOSITE[side]] = keep === first ? second : first
    } else {
      hands.forEach((hand, i) => {
        const s = sides[i]
        if (s) assigned[s] = hand
      })
    }

    for (const s of ['left', 'right'] as const) {
      const wrist = assigned[s]?.landmarks[LM.WRIST]
      if (wrist) this.lastWrist[s] = wrist
    }
    return assigned
  }

  private nearer(side: Hand, a: DetectedHand, b: DetectedHand): DetectedHand | null {
    const last = this.lastWrist[side]
    const wristA = a.landmarks[LM.WRIST]
    const wristB = b.landmarks[LM.WRIST]
    if (!last || !wristA || !wristB) return null
    const d = (p: Landmark) => Math.hypot(p.x - last.x, p.y - last.y)
    return d(wristA) <= d(wristB) ? a : b
  }
}
