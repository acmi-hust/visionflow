import { describe, expect, it } from 'vitest'
import { createEvaluator } from '../evaluators/index'
import type { Finger } from '../landmarks'
import { hold, type TestFrame } from '../testing/feed'
import { syntheticHand } from '../testing/syntheticHand'
import { SessionScorer, type ScorerOptions, type SessionScore } from './sessionScorer'

const FPS = 15
const ORDER: Finger[] = ['index', 'middle', 'ring', 'pinky']
const away = syntheticHand()
const touch = (finger: Finger) => syntheticHand({ thumbTo: { finger, gap: 0.08 } })
const opened = (finger: Finger, gap: number) => syntheticHand({ thumbTo: { finger, gap, direction: [-1, 0.3, 0] } })

function score(type: 'thumb_opposition' | 'hand_open_close', frames: TestFrame[], options: ScorerOptions = {}): SessionScore {
  const evaluator = createEvaluator(type)
  const scorer = new SessionScorer(type, options)
  frames.forEach((frame, i) => {
    const { landmarks, score: s } = frame === null || Array.isArray(frame) ? { landmarks: frame, score: 0.95 } : frame
    const t = (i * 1000) / FPS
    scorer.push(evaluator.update({ landmarks, score: s, timestampMs: t }), t)
  })
  return scorer.summary()
}

/** Thumb Opposition: `touches` fingers in order; after each touch the thumb opens to `gaps[i]` palm sizes. */
function thumbSession(touches: Finger[], gaps: (i: number) => number = () => 1.3, pauses: (i: number) => number = () => 4): TestFrame[] {
  const frames: TestFrame[] = hold(away, 3)
  touches.forEach((finger, i) => frames.push(...hold(touch(finger), 3), ...hold(opened(finger, gaps(i)), pauses(i))))
  return frames
}

const reps = (n: number) => Array.from({ length: n }, () => ORDER).flat()
const component = (s: SessionScore, key: string) => s.components.find((c) => c.key === key)

describe('SessionScorer: Thumb Opposition', () => {
  it('gives a high score to complete, accurate, wide and regular reps', () => {
    const s = score('thumb_opposition', thumbSession(reps(3)), { targetReps: 3 })

    expect(s.reps).toHaveLength(3)
    expect(component(s, 'completion')!.score).toBe(100)
    expect(component(s, 'accuracy')!.score).toBe(100)
    expect(component(s, 'amplitude')!.score).toBe(100)
    expect(component(s, 'rhythm')!.score).toBe(100)
    expect(component(s, 'sustain')!.score).toBe(100)
    expect(s.score).toBe(100)
  })

  it('scores completion against the target', () => {
    const s = score('thumb_opposition', thumbSession(reps(2)), { targetReps: 4 })
    expect(component(s, 'completion')).toMatchObject({ value: 0.5, score: 50 })
  })

  it('lowers accuracy for touches out of order', () => {
    const touches: Finger[] = ['index', 'ring', 'middle', 'ring', 'pinky', 'index', 'middle', 'pinky', 'ring', 'pinky']
    const s = score('thumb_opposition', thumbSession(touches))

    expect(component(s, 'accuracy')!.value).toBeCloseTo(8 / 10)
    expect(s.reps[0]!.wrongTouches).toBe(1)
  })

  it('lowers amplitude when the thumb barely opens between touches', () => {
    const wide = score('thumb_opposition', thumbSession(reps(2)))
    const small = score('thumb_opposition', thumbSession(reps(2), () => 0.6))

    expect(component(small, 'amplitude')!.value).toBeCloseTo(0.6, 1)
    expect(component(small, 'amplitude')!.score).toBeLessThan(25)
    expect(small.score!).toBeLessThan(wide.score!)
  })

  it('lowers rhythm for irregular pauses', () => {
    const s = score('thumb_opposition', thumbSession(reps(2), undefined, (i) => [2, 9, 3, 12][i % 4]!))
    expect(component(s, 'rhythm')!.value).toBeGreaterThan(0.4)
    expect(component(s, 'rhythm')!.score).toBeLessThan(50)
  })

  it('lowers sustain when the opening shrinks over the session', () => {
    const s = score('thumb_opposition', thumbSession(reps(3), (i) => 1.3 - i * 0.06))
    expect(component(s, 'sustain')!.value).toBeCloseTo(0.64, 1)
    expect(component(s, 'sustain')!.score).toBeLessThan(40)
  })

  it('gives no score when tracking is mostly lost', () => {
    const frames = [...thumbSession(reps(1)), ...hold(null, 60)]
    const s = score('thumb_opposition', frames)

    expect(s.validTrackingRatio).toBeLessThan(0.5)
    expect(s.score).toBeNull()
  })

  it('leaves out rhythm and sustain with fewer than 6 movements', () => {
    const s = score('thumb_opposition', thumbSession(['index', 'middle', 'ring']))
    expect(s.components.map((c) => c.key)).toEqual(['accuracy', 'amplitude'])
  })
})

describe('SessionScorer: Hand Open–Close', () => {
  const cycle = (curl: number) => [...hold(syntheticHand({ curl: 0 }), 5), ...hold(syntheticHand({ curl }), 5)]
  const session = (curls: number[]) => [...curls.flatMap(cycle), ...hold(syntheticHand({ curl: 0 }), 5)]

  it('scores a full fist higher than a partial one', () => {
    const full = score('hand_open_close', session(Array(6).fill(85)), { targetReps: 6 })
    const partial = score('hand_open_close', session(Array(6).fill(68)), { targetReps: 6 })

    expect(full.reps).toHaveLength(6)
    expect(partial.reps).toHaveLength(6)
    expect(component(full, 'amplitude')!.value).toBeGreaterThan(component(partial, 'amplitude')!.value)
    expect(full.score!).toBeGreaterThan(partial.score!)
  })

  it('has no accuracy component', () => {
    expect(score('hand_open_close', session([85, 85])).components.map((c) => c.key)).not.toContain('accuracy')
  })
})
