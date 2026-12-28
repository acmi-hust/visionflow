import { describe, expect, it } from 'vitest'
import { palmSize, toUniformSpace } from '../landmarks'
import { feed, hold, type TestFrame } from '../testing/feed'
import { syntheticHand, type HandPose } from '../testing/syntheticHand'
import { HandOpenCloseEvaluator, rawOpenness, type HandOpenCloseResult } from './handOpenClose'
import { DEFAULT_RULES } from './index'

const rules = DEFAULT_RULES.hand_open_close
const open = syntheticHand({ curl: 0 })
const fist = syntheticHand({ curl: 80 })

const run = (frames: TestFrame[]) => feed(new HandOpenCloseEvaluator(rules), frames)
const reps = (results: HandOpenCloseResult[]) => results.flatMap((r) => r.events).filter((e) => e.type === 'rep')
const openness = (pose: HandPose, aspect = 1) => {
  const points = toUniformSpace(syntheticHand({ ...pose, aspectRatio: aspect }), aspect)
  return rawOpenness(points, palmSize(points))
}

describe('rawOpenness', () => {
  // Reference values from the Python OpenCloseCounter (PR #5) on the same landmarks, 640×360 frame.
  it.each<[HandPose, number]>([
    [{ curl: 0 }, 1.0],
    [{ curl: 30 }, 0.951],
    [{ curl: 50 }, 0.607],
    [{ curl: 65 }, 0.314],
    [{ curl: 80 }, 0.112],
    [{ curl: { index: 10, middle: 45, ring: 70, pinky: 85 } }, 0.496],
    [{ curl: 55, rotate: [20, -30, 15] }, 0.509],
    [{ curl: 40, rotate: [-35, 50, -70], scale: 0.4 }, 0.792],
  ])('matches the Python implementation for %j', (pose, expected) => {
    expect(openness(pose, 640 / 360)).toBeCloseTo(expected, 3)
  })

  it('is rotation-invariant', () => {
    for (const curl of [0, 50, 80]) {
      expect(openness({ curl, rotate: [25, -35, 40] })).toBeCloseTo(openness({ curl }), 6)
    }
  })
})

describe('HandOpenCloseEvaluator', () => {
  it('counts open → closed → open as one rep', () => {
    const results = run([...hold(open, 4), ...hold(fist, 4), ...hold(open, 4)])

    expect(reps(results)).toEqual([{ type: 'rep', repCount: 1 }])
    expect(results.at(-1)).toMatchObject({ state: 'open', repCount: 1, trackingValid: true })
  })

  it('requires an open hand before the first close', () => {
    const results = run([...hold(fist, 4), ...hold(open, 4), ...hold(fist, 4), ...hold(open, 4)])
    expect(reps(results)).toEqual([{ type: 'rep', repCount: 1 }])
  })

  it('does not count movement between the thresholds', () => {
    const partial = [50, 60, 50, 58].map((curl) => syntheticHand({ curl }))
    const results = run([...hold(open, 4), ...partial, ...hold(open, 4)])

    expect(reps(results)).toEqual([])
    expect(results.slice(4, 8).map((r) => r.state)).not.toContain('closed')
  })

  it('smooths out a single-frame fist', () => {
    const results = run([...hold(open, 4), fist, ...hold(open, 4)])

    expect(results[4]!.state).toBe('partial')
    expect(reps(results)).toEqual([])
  })

  it('does not count a close made while tracking was lost', () => {
    const results = run([...hold(open, 4), ...hold({ landmarks: fist, score: 0.2 }, 4), ...hold(open, 4)])

    expect(results[5]).toMatchObject({ trackingValid: false, pausedReason: 'low_score', state: null, openness: null })
    expect(reps(results)).toEqual([])
    expect(results.flatMap((r) => r.events).map((e) => e.type)).toEqual(['tracking_lost', 'tracking_resumed'])
  })

  it('rejects enterThreshold <= exitThreshold', () => {
    expect(() => new HandOpenCloseEvaluator({ ...rules, enterThreshold: 0.3 })).toThrow()
  })
})
