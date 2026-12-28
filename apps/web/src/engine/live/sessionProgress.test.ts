import { describe, expect, it } from 'vitest'
import { sessionProgress } from './sessionProgress'

const plan = { repetitions: 10, sets: 2 }

describe('sessionProgress', () => {
  it('starts on set 1 with no reps', () => {
    expect(sessionProgress(0, plan)).toMatchObject({ set: 1, repInSet: 0, total: 0, target: 20, done: false })
  })

  it('stays on the set just finished, then moves to the next one', () => {
    expect(sessionProgress(9, plan)).toMatchObject({ set: 1, repInSet: 9 })
    expect(sessionProgress(10, plan)).toMatchObject({ set: 1, repInSet: 10, done: false })
    expect(sessionProgress(11, plan)).toMatchObject({ set: 2, repInSet: 1 })
  })

  it('is done at repetitions × sets and does not count past it', () => {
    expect(sessionProgress(20, plan)).toMatchObject({ set: 2, repInSet: 10, total: 20, done: true })
    expect(sessionProgress(25, plan)).toMatchObject({ set: 2, repInSet: 10, total: 20, done: true })
  })
})
