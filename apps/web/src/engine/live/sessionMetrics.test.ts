import { describe, expect, it } from 'vitest'
import type { HandOpenCloseResult } from '../ai/evaluators'
import { SessionMetrics } from './sessionMetrics'

function result(repCount: number, trackingValid: boolean): HandOpenCloseResult {
  return {
    exerciseType: 'hand_open_close',
    trackingValid,
    pausedReason: trackingValid ? null : 'no_hand',
    repCount,
    state: trackingValid ? 'open' : null,
    openness: trackingValid ? 1 : null,
    events: [],
  }
}

describe('SessionMetrics', () => {
  it('reports the last rep count, the time since start and the share of valid frames', () => {
    const metrics = new SessionMetrics()
    metrics.start(1000)
    for (const [reps, valid] of [[0, true], [1, true], [1, false], [2, true], [2, false]] as const) metrics.add(result(reps, valid))
    expect(metrics.result(31_000)).toEqual({ repCount: 2, durationSeconds: 30, validTrackingRatio: 3 / 5 })
  })

  it('ignores results before start, and start clears the previous session', () => {
    const metrics = new SessionMetrics()
    metrics.add(result(5, true))
    expect(metrics.result(0)).toEqual({ repCount: 0, durationSeconds: 0, validTrackingRatio: 0 })
    metrics.start(0)
    metrics.add(result(3, true))
    metrics.start(10)
    expect(metrics.result(10)).toEqual({ repCount: 0, durationSeconds: 0, validTrackingRatio: 0 })
  })
})
