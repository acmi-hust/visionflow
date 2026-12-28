import type { EvaluationRules, ExerciseType } from '@visionflow/shared'
import { HandOpenCloseEvaluator, type HandOpenCloseOptions, type HandOpenCloseResult } from './handOpenClose'
import { ThumbOppositionEvaluator, type ThumbOppositionOptions, type ThumbOppositionResult } from './thumbOpposition'
import type { EvaluatorInput } from './types'

export * from './feedback'
export * from './handOpenClose'
export * from './thumbOpposition'
export * from './types'

export type EvaluationResult = HandOpenCloseResult | ThumbOppositionResult

export interface Evaluator {
  update(input: EvaluatorInput): EvaluationResult
  reset(): void
}

/** Same values as the default exercises in apps/api/src/db/seed.ts. */
export const DEFAULT_RULES: Record<ExerciseType, EvaluationRules> = {
  hand_open_close: { enterThreshold: 0.72, exitThreshold: 0.35, minTrackingScore: 0.5 },
  thumb_opposition: { enterThreshold: 0.3, exitThreshold: 0.45, minTrackingScore: 0.5 },
}

/** Create one evaluator per hand. */
export function createEvaluator(
  exerciseType: ExerciseType,
  rules: EvaluationRules = DEFAULT_RULES[exerciseType],
  options: HandOpenCloseOptions & ThumbOppositionOptions = {},
): Evaluator {
  switch (exerciseType) {
    case 'hand_open_close':
      return new HandOpenCloseEvaluator(rules, options)
    case 'thumb_opposition':
      return new ThumbOppositionEvaluator(rules, options)
  }
}
