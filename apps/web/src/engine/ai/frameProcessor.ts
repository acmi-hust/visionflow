import { handSchema, type EvaluationRules, type ExerciseType, type Hand, type HandFrame } from '@visionflow/shared'
import { createEvaluator, type EvaluationResult, type Evaluator } from './evaluators'
import { HandAssigner, type DetectedHand } from './handSelection'
import { clamp } from './landmarks'

/** The exercise being done, from the assignment snapshot. */
export interface ExerciseConfig {
  exerciseType: ExerciseType
  rules: EvaluationRules
  targetHand: Hand
}

export interface ProcessedFrame {
  /** Detected hands only, at most one per side. */
  hands: HandFrame[]
  /** Result for the target hand; null without an exercise. */
  evaluation: EvaluationResult | null
}

/**
 * Turns one MediaPipe result into hand frames and the evaluation of the target hand.
 * Each side has its own evaluator, so left and right are counted separately.
 */
export class FrameProcessor {
  private readonly assigner = new HandAssigner()
  private evaluators: Record<Hand, Evaluator> | null = null
  private targetHand: Hand = 'right'

  /** `null`: tracking only, e.g. for the device check before a session. */
  configure(config: ExerciseConfig | null, aspectRatio: number): void {
    this.assigner.reset()
    if (!config) {
      this.evaluators = null
      return
    }
    const create = () => createEvaluator(config.exerciseType, config.rules, { aspectRatio })
    this.evaluators = { left: create(), right: create() }
    this.targetHand = config.targetHand
  }

  reset(): void {
    this.assigner.reset()
    this.evaluators?.left.reset()
    this.evaluators?.right.reset()
  }

  process(detected: readonly DetectedHand[], timestampMs: number): ProcessedFrame {
    const assigned = this.assigner.assign(detected)
    const hands: HandFrame[] = []
    let evaluation: EvaluationResult | null = null

    for (const side of handSchema.options) {
      const hand = assigned[side]
      const result =
        this.evaluators?.[side].update({ landmarks: hand?.landmarks ?? null, score: hand?.score ?? 0, timestampMs }) ?? null
      if (side === this.targetHand) evaluation = result
      if (hand) {
        hands.push({
          hand: side,
          trackingValid: result?.trackingValid ?? true,
          repCount: result?.repCount ?? 0,
          score: clamp(hand.score, 0, 1),
          landmarks: hand.landmarks.map(({ x, y, z }) => ({ x, y, z })),
        })
      }
    }
    return { hands, evaluation }
  }
}
