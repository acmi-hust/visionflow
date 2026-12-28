import { describe, expect, it } from 'vitest'
import { fingertip, toUniformSpace, type Finger } from '../landmarks'
import { feed, hold, type TestFrame } from '../testing/feed'
import { syntheticHand, type HandPose } from '../testing/syntheticHand'
import { DEFAULT_RULES } from './index'
import { ThumbOppositionEvaluator, type ThumbOppositionOptions, type ThumbOppositionResult } from './thumbOpposition'

const rules = DEFAULT_RULES.thumb_opposition
const away = syntheticHand()
const touch = (finger: Finger, gap = 0.1, pose: HandPose = {}) => syntheticHand({ ...pose, thumbTo: { finger, gap } })

/** Thumb `gap` palm sizes from the `from` fingertip, on the side of the `to` fingertip. */
const towards = (from: Finger, to: Finger, gap: number) => {
  const tips = toUniformSpace(away, 1)
  const a = tips[fingertip(from)]!
  const b = tips[fingertip(to)]!
  return syntheticHand({ thumbTo: { finger: from, gap, direction: [b[0] - a[0], b[1] - a[1], 0] } })
}

/** 3 warm-up frames, then each finger touched for 3 frames and released for 3. */
const sequence = (...fingers: Finger[]): TestFrame[] => [
  ...hold(away, 3),
  ...fingers.flatMap((f) => [...hold(touch(f), 3), ...hold(away, 3)]),
]

const run = (frames: TestFrame[], options?: ThumbOppositionOptions) => feed(new ThumbOppositionEvaluator(rules, options), frames)
const events = (results: ThumbOppositionResult[]) => results.flatMap((r) => r.events)
const last = (results: ThumbOppositionResult[]) => results.at(-1)!

describe('ThumbOppositionEvaluator', () => {
  it('counts a rep after index, middle, ring, pinky', () => {
    const results = run(sequence('index', 'middle', 'ring', 'pinky'))

    expect(events(results)).toEqual([
      { type: 'touch', finger: 'index', step: 1 },
      { type: 'touch', finger: 'middle', step: 2 },
      { type: 'touch', finger: 'ring', step: 3 },
      { type: 'touch', finger: 'pinky', step: 4 },
      { type: 'rep', repCount: 1 },
    ])
    expect(last(results)).toMatchObject({ repCount: 1, step: 0, nextFinger: 'index', trackingValid: true })
  })

  it('reports the next finger', () => {
    expect(last(run(sequence('index', 'middle')))).toMatchObject({ nextFinger: 'ring', step: 2, contact: null })
  })

  it('reports a wrong finger without advancing', () => {
    expect(events(run(sequence('index', 'ring', 'middle')))).toEqual([
      { type: 'touch', finger: 'index', step: 1 },
      { type: 'wrong_finger', finger: 'ring', expected: 'middle' },
      { type: 'touch', finger: 'middle', step: 2 },
    ])
  })

  it('counts one touch while the distance stays below the release threshold', () => {
    const jitter = [0.1, 0.3, 0.2, 0.38, 0.22, 0.3, 0.12].flatMap((gap) => hold(touch('index', gap), 2))
    const results = run([...hold(away, 3), ...jitter, ...hold(away, 2), ...hold(touch('middle'), 3)])

    expect(events(results)).toEqual([
      { type: 'touch', finger: 'index', step: 1 },
      { type: 'touch', finger: 'middle', step: 2 },
    ])
  })

  it('ignores a contact shorter than minHoldMs', () => {
    expect(events(run([...hold(away, 3), touch('index'), ...hold(away, 3)]))).toEqual([])
  })

  it('counts a slide from one fingertip onto the next', () => {
    // Thumb 0.22 from the middle tip on the index side: left the index tip but not released from it.
    const between = towards('middle', 'index', 0.22)
    const results = run([...hold(away, 3), ...hold(touch('index', 0.05), 3), ...hold(between, 3)])

    expect(last(results).distances!.index).toBeGreaterThan(rules.enterThreshold)
    expect(last(results).distances!.index).toBeLessThan(rules.exitThreshold)
    expect(events(results)).toEqual([
      { type: 'touch', finger: 'index', step: 1 },
      { type: 'touch', finger: 'middle', step: 2 },
    ])
  })

  it('keeps one contact while the thumb covers two adjacent fingertips', () => {
    const nearRing = towards('ring', 'pinky', 0.24)
    const nearPinky = towards('pinky', 'ring', 0.24)
    const flicker = [nearRing, nearPinky, nearRing, nearPinky].flatMap((frame) => hold(frame, 2))
    const results = run([...sequence('index', 'middle'), ...flicker, ...hold(away, 3)])

    for (const r of results.slice(-11, -3)) {
      expect(r.distances!.ring).toBeLessThanOrEqual(rules.enterThreshold)
      expect(r.distances!.pinky).toBeLessThanOrEqual(rules.enterThreshold)
    }
    expect(events(results).at(-1)).toEqual({ type: 'touch', finger: 'ring', step: 3 })
    expect(last(results)).toMatchObject({ repCount: 0, nextFinger: 'pinky' })
  })

  it('does not count the thumb lying across a curled finger, as in a fist', () => {
    const fist = syntheticHand({ curl: 80, thumbTo: { finger: 'index', gap: 0.05, joint: 2, direction: [-1, 0, 0] } })
    const frames = [...hold(syntheticHand({ curl: 80 }), 3), ...hold(fist, 4)]

    expect(last(run(frames)).distances!.index).toBeLessThanOrEqual(rules.enterThreshold)
    expect(events(run(frames))).toEqual([])
    expect(events(run(frames, { maxTipRatio: Infinity }))).toEqual([{ type: 'touch', finger: 'index', step: 1 }])
  })

  it('does not count a contact that exists when tracking starts', () => {
    const results = run([...hold(touch('index'), 6), ...hold(away, 3), ...hold(touch('index'), 3)])

    expect(events(results)).toEqual([{ type: 'touch', finger: 'index', step: 1 }])
    expect(results.findIndex((r) => r.events.length > 0)).toBe(10)
  })

  it('does not count a slide from a contact that exists when tracking starts', () => {
    const between = towards('middle', 'index', 0.22)
    const results = run([...hold(touch('index', 0.05), 6), ...hold(between, 3), ...hold(away, 3), ...hold(touch('index'), 3)])

    expect(results[8]!.contact).toBe('middle')
    expect(events(results)).toEqual([{ type: 'touch', finger: 'index', step: 1 }])
  })

  it('works on a rotated hand', () => {
    const pose: HandPose = { rotate: [20, -30, 15] }
    const tilted = (f: Finger) => [...hold(touch(f, 0.1, pose), 3), ...hold(syntheticHand(pose), 3)]
    const results = run([...hold(syntheticHand(pose), 3), ...(['index', 'middle', 'ring', 'pinky'] as const).flatMap(tilted)])

    expect(last(results).repCount).toBe(1)
  })

  it('measures the same distance in a 16:9 frame', () => {
    const square = run(hold(touch('ring', 0.15), 3))
    const wide = run(hold(touch('ring', 0.15, { aspectRatio: 16 / 9 }), 3), { aspectRatio: 16 / 9 })

    expect(last(wide).distances!.ring).toBeCloseTo(last(square).distances!.ring, 6)
    expect(last(wide).distances!.ring).toBeCloseTo(0.15, 6)
  })

  it('applies depthWeight to the z axis', () => {
    const inFront = syntheticHand({ thumbTo: { finger: 'index', gap: 0.4, direction: [0, 0, -1] } })
    const frames = [...hold(away, 3), ...hold(inFront, 3)]

    expect(events(run(frames))).toEqual([])
    expect(events(run(frames, { depthWeight: 0.5 }))).toEqual([{ type: 'touch', finger: 'index', step: 1 }])
  })

  it('supports a custom sequence', () => {
    const order = ['pinky', 'ring', 'middle', 'index'] as const
    expect(last(run(sequence(...order), { sequence: order })).repCount).toBe(1)
  })

  it('rejects enterThreshold >= exitThreshold', () => {
    expect(() => new ThumbOppositionEvaluator({ ...rules, enterThreshold: 0.4, exitThreshold: 0.25 })).toThrow()
  })

  describe('tracking', () => {
    it('pauses on low score and ignores touches meanwhile', () => {
      const lowScore = hold({ landmarks: touch('middle'), score: 0.3 }, 3)
      const results = run([...sequence('index'), ...lowScore, ...hold(away, 3), ...hold(touch('middle'), 3)])

      expect(results[10]).toMatchObject({ trackingValid: false, pausedReason: 'low_score', distances: null })
      expect(events(results)).toEqual([
        { type: 'touch', finger: 'index', step: 1 },
        { type: 'tracking_lost', reason: 'low_score' },
        { type: 'tracking_resumed' },
        { type: 'touch', finger: 'middle', step: 2 },
      ])
    })

    it('resumes after 3 stable frames', () => {
      const results = run([...sequence('index'), null, ...hold(away, 3)])
      expect(results.slice(-3).map((r) => r.pausedReason)).toEqual(['warming_up', 'warming_up', null])
    })

    it('keeps progress after a 1 s loss and resets it after a 3 s loss', () => {
      const short = run([...sequence('index', 'middle'), ...hold(null, 15), ...hold(away, 3)])
      expect(last(short)).toMatchObject({ step: 2, nextFinger: 'ring' })

      const long = run([...sequence('index', 'middle'), ...hold(null, 45), ...hold(away, 3)])
      expect(events(long)).toContainEqual({ type: 'sequence_reset' })
      expect(last(long)).toMatchObject({ step: 0, nextFinger: 'index', repCount: 0 })
    })

    it('rejects a jump larger than maxJumpPalms, then follows the hand', () => {
      const moved = syntheticHand({ wrist: [0.1, 0.8] })
      const results = run([...hold(away, 3), ...hold(moved, 4)])

      expect(results[3]).toMatchObject({ trackingValid: false, pausedReason: 'jump' })
      expect(last(results).trackingValid).toBe(true)
    })

    it('rejects incomplete or non-finite landmarks', () => {
      const nan = away.map((p, i) => (i === 8 ? { ...p, x: Number.NaN } : p))
      expect(run([away.slice(0, 20), nan]).map((r) => r.pausedReason)).toEqual(['invalid_landmarks', 'invalid_landmarks'])
    })
  })
})
