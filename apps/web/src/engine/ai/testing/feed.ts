import type { Landmark } from '@visionflow/shared'
import type { EvaluatorInput } from '../evaluators/types'

/** Landmarks with score 0.95, null for no hand, or landmarks with an explicit score. */
export type TestFrame = Landmark[] | null | { landmarks: Landmark[]; score: number }

export const hold = (frame: TestFrame, count: number): TestFrame[] => Array(count).fill(frame)

/** Feed frames at a fixed rate and return every result. */
export function feed<R>(evaluator: { update(input: EvaluatorInput): R }, frames: TestFrame[], fps = 15): R[] {
  return frames.map((frame, i) => {
    const { landmarks, score } = frame === null || Array.isArray(frame) ? { landmarks: frame, score: 0.95 } : frame
    return evaluator.update({ landmarks, score, timestampMs: (i * 1000) / fps })
  })
}
