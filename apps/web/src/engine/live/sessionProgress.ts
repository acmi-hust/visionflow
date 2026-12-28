/** Where the patient is in the prescribed repetitions × sets. */
export interface SessionProgress {
  /** Current set, from 1. Stays on the set just finished until the next rep. */
  set: number
  sets: number
  /** Reps done in the current set. */
  repInSet: number
  repetitions: number
  /** Reps done in the whole session, at most repetitions × sets. */
  total: number
  target: number
  done: boolean
}

export function sessionProgress(repCount: number, { repetitions, sets }: { repetitions: number; sets: number }): SessionProgress {
  const target = repetitions * sets
  const total = Math.min(Math.max(0, Math.floor(repCount)), target)
  const set = total === 0 ? 1 : Math.ceil(total / repetitions)
  return { set, sets, repInSet: total - (set - 1) * repetitions, repetitions, total, target, done: total === target }
}
