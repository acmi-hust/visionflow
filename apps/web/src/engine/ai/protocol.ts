import type { HandFrame } from '@visionflow/shared'
import type { EvaluationResult } from './evaluators'
import type { ExerciseConfig } from './frameProcessor'

/** Where MediaPipe runs the model. CPU was faster than GPU on both test devices (PR #6). */
export type Delegate = 'CPU' | 'GPU'

/** Main thread → worker. */
export type ToWorker =
  | { type: 'init'; assetBase: string; delegate: Delegate }
  | { type: 'configure'; config: ExerciseConfig | null; aspectRatio: number }
  /** The bitmap is transferred; the worker closes it. */
  | { type: 'frame'; seq: number; timestampMs: number; bitmap: ImageBitmap }
  | { type: 'reset' }

/** Worker → main thread. */
export type FromWorker =
  /** `delegate`: the one in use; GPU falls back to CPU when it cannot start. */
  | { type: 'ready'; initMs: number; delegate: Delegate }
  | {
      type: 'result'
      seq: number
      timestampMs: number
      inferMs: number
      hands: HandFrame[]
      evaluation: EvaluationResult | null
    }
  | { type: 'error'; message: string }
