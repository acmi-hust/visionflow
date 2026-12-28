import { describe, expect, it } from 'vitest'
import { feed } from '../testing/feed'
import { realAspectRatio, realHands } from '../testing/realHands'
import { HandOpenCloseEvaluator } from './handOpenClose'
import { DEFAULT_RULES } from './index'
import { ThumbOppositionEvaluator, type ThumbOppositionOptions } from './thumbOpposition'

const events = (results: { events: unknown[] }[]) => results.flatMap((r) => r.events)

describe('real MediaPipe landmarks', () => {
  describe('ThumbOppositionEvaluator', () => {
    const thumb = (options: ThumbOppositionOptions = {}) =>
      new ThumbOppositionEvaluator(DEFAULT_RULES.thumb_opposition, { aspectRatio: realAspectRatio('tappingIndex'), ...options })

    it('counts each of three thumb-to-index taps once', () => {
      const results = feed(thumb({ sequence: ['index', 'index', 'index'] }), realHands('tappingIndex'))

      expect(events(results)).toEqual([
        { type: 'touch', finger: 'index', step: 1 },
        { type: 'touch', finger: 'index', step: 2 },
        { type: 'touch', finger: 'index', step: 3 },
        { type: 'rep', repCount: 1 },
      ])
    })

    it('reports repeated index taps as wrong finger in the default sequence', () => {
      expect(events(feed(thumb(), realHands('tappingIndex')))).toEqual([
        { type: 'touch', finger: 'index', step: 1 },
        { type: 'wrong_finger', finger: 'index', expected: 'middle' },
        { type: 'wrong_finger', finger: 'index', expected: 'middle' },
      ])
    })

    it('ignores the thumb passing the index tip for one frame while the hand closes', () => {
      const open = (options: ThumbOppositionOptions) =>
        feed(
          new ThumbOppositionEvaluator(DEFAULT_RULES.thumb_opposition, { aspectRatio: realAspectRatio('openCloseFull'), ...options }),
          realHands('openCloseFull'),
        )
      const results = open({})

      expect(Math.min(...results.map((r) => r.distances?.index ?? Infinity))).toBeLessThan(DEFAULT_RULES.thumb_opposition.enterThreshold)
      expect(events(results)).toEqual([])
      expect(events(open({ minHoldMs: 0 }))).toContainEqual({ type: 'touch', finger: 'index', step: 1 })
    })
  })

  describe('HandOpenCloseEvaluator', () => {
    const run = () =>
      feed(new HandOpenCloseEvaluator(DEFAULT_RULES.hand_open_close, { aspectRatio: realAspectRatio('openCloseFull') }), realHands('openCloseFull'))

    it('reads real open hands as open and real fists as closed', () => {
      const states = new Set(run().map((r) => r.state))

      expect(states).toContain('open')
      expect(states).toContain('closed')
    })

    it('counts five reps for six full openings', () => {
      expect(events(run())).toEqual([1, 2, 3, 4, 5].map((repCount) => ({ type: 'rep', repCount })))
    })
  })
})
