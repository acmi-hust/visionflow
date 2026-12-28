import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES } from './evaluators'
import { FrameProcessor } from './frameProcessor'
import type { DetectedHand } from './handSelection'
import { syntheticHand } from './testing/syntheticHand'

const open = (label: string, x: number): DetectedHand => ({ label, score: 0.95, landmarks: syntheticHand({ wrist: [x, 0.8] }) })
const fist = (label: string, x: number): DetectedHand => ({ label, score: 0.95, landmarks: syntheticHand({ wrist: [x, 0.8], curl: 80 }) })

/** Feed frames at 15 FPS and return the last result. */
function run(processor: FrameProcessor, frames: DetectedHand[][]) {
  return frames.map((hands, i) => processor.process(hands, (i * 1000) / 15)).at(-1)!
}

const repeat = <T>(item: T, count: number): T[] => Array(count).fill(item)

describe('FrameProcessor', () => {
  it('reports detected hands without an exercise', () => {
    const processor = new FrameProcessor()
    processor.configure(null, 16 / 9)
    const { hands, evaluation } = processor.process([open('Left', 0.7), open('Right', 0.3)], 0)
    expect(evaluation).toBeNull()
    expect(hands.map((h) => [h.hand, h.trackingValid, h.repCount])).toEqual([
      ['left', true, 0],
      ['right', true, 0],
    ])
  })

  it('counts each hand separately and evaluates the target hand', () => {
    const processor = new FrameProcessor()
    processor.configure({ exerciseType: 'hand_open_close', rules: DEFAULT_RULES.hand_open_close, targetHand: 'left' }, 1)
    const rightOpen = open('Right', 0.3)
    const last = run(processor, [
      ...repeat([open('Left', 0.7), rightOpen], 6),
      ...repeat([fist('Left', 0.7), rightOpen], 6),
      ...repeat([open('Left', 0.7), rightOpen], 6),
    ])
    expect(last.hands.map((h) => [h.hand, h.repCount])).toEqual([
      ['left', 1],
      ['right', 0],
    ])
    expect(last.evaluation).toMatchObject({ exerciseType: 'hand_open_close', repCount: 1, state: 'open' })
  })

  it('pauses the target hand when it leaves the frame', () => {
    const processor = new FrameProcessor()
    processor.configure({ exerciseType: 'thumb_opposition', rules: DEFAULT_RULES.thumb_opposition, targetHand: 'right' }, 1)
    run(processor, repeat([open('Right', 0.3)], 5))
    const { hands, evaluation } = processor.process([open('Left', 0.7)], 400)
    expect(hands.map((h) => h.hand)).toEqual(['left'])
    expect(evaluation).toMatchObject({ trackingValid: false, pausedReason: 'no_hand' })
    expect(evaluation?.events).toContainEqual({ type: 'tracking_lost', reason: 'no_hand' })
  })

  it('outputs valid HandFrames: x, y, z only and score within 0 to 1', () => {
    const processor = new FrameProcessor()
    processor.configure(null, 1)
    const withVisibility = { label: 'Right', score: 1.2, landmarks: syntheticHand().map((p) => ({ ...p, visibility: 0 })) }
    const [frame] = processor.process([withVisibility], 0).hands
    expect(frame!.score).toBe(1)
    expect(Object.keys(frame!.landmarks[0]!)).toEqual(['x', 'y', 'z'])
  })
})
