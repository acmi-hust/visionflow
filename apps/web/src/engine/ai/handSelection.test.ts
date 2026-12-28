import { describe, expect, it } from 'vitest'
import { HandAssigner, type DetectedHand } from './handSelection'
import { syntheticHand } from './testing/syntheticHand'

const hand = (label: string, wristX: number, score = 0.95): DetectedHand => ({
  label,
  score,
  landmarks: syntheticHand({ wrist: [wristX, 0.8] }),
})

describe('HandAssigner', () => {
  it('uses the MediaPipe label as the side', () => {
    const left = hand('Left', 0.7)
    const right = hand('Right', 0.3)
    expect(new HandAssigner().assign([left, right])).toEqual({ left, right })
  })

  it('ignores hands without a Left/Right label', () => {
    expect(new HandAssigner().assign([hand('Unknown', 0.5)])).toEqual({})
  })

  it('splits two hands with the same label by score when there is no history', () => {
    const strong = hand('Left', 0.3, 0.9)
    const weak = hand('Left', 0.7, 0.6)
    expect(new HandAssigner().assign([weak, strong])).toEqual({ left: strong, right: weak })
  })

  it('splits two hands with the same label by where each side was last seen', () => {
    const assigner = new HandAssigner()
    assigner.assign([hand('Left', 0.7), hand('Right', 0.3)])

    const nearLeft = hand('Right', 0.68, 0.6)
    const nearRight = hand('Right', 0.32, 0.9)
    expect(assigner.assign([nearRight, nearLeft])).toEqual({ right: nearRight, left: nearLeft })

    const movedLeft = hand('Left', 0.66, 0.6)
    const mislabelled = hand('Left', 0.34, 0.9)
    expect(assigner.assign([mislabelled, movedLeft])).toEqual({ left: movedLeft, right: mislabelled })
  })

  it('forgets positions on reset', () => {
    const assigner = new HandAssigner()
    assigner.assign([hand('Left', 0.7)])
    assigner.reset()
    const strong = hand('Left', 0.3, 0.9)
    const weak = hand('Left', 0.7, 0.6)
    expect(assigner.assign([weak, strong])).toEqual({ left: strong, right: weak })
  })
})
