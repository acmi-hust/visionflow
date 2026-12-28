import type { Landmark } from '@visionflow/shared'

/** One frame of one hand. */
export interface EvaluatorInput {
  /** 21 landmarks, or null when the hand is not detected. */
  landmarks: readonly Landmark[] | null
  /** MediaPipe confidence, 0 to 1. */
  score: number
  timestampMs: number
}

export type LossReason = 'no_hand' | 'low_score' | 'invalid_landmarks' | 'jump'

/** `warming_up`: tracking is back but has not been stable for `resumeFrames` frames yet. */
export type PauseReason = LossReason | 'warming_up'

export type TrackingEvent = { type: 'tracking_lost'; reason: LossReason } | { type: 'tracking_resumed' }

export interface CommonOptions {
  /** Frame width / height. Default 1. */
  aspectRatio?: number
  /** Consecutive valid frames required before evaluation resumes. Default 3. */
  resumeFrames?: number
  /** Maximum wrist displacement per frame, in palm sizes. Default 1. */
  maxJumpPalms?: number
  /** Tracking loss after which the unfinished rep is discarded. Default 2000. */
  lostResetMs?: number
}
