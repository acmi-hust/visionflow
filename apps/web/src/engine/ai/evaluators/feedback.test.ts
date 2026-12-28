import { describe, expect, it } from 'vitest'
import { feed, hold } from '../testing/feed'
import { syntheticHand } from '../testing/syntheticHand'
import { feedbackFor } from './feedback'
import { createEvaluator } from './index'

const away = syntheticHand()
const touch = (finger: 'index' | 'middle' | 'ring' | 'pinky') => syntheticHand({ thumbTo: { finger, gap: 0.1 } })
const texts = (frames: Parameters<typeof feed>[1], type: 'thumb_opposition' | 'hand_open_close' = 'thumb_opposition') =>
  feed(createEvaluator(type), frames).map((r) => feedbackFor(r))

describe('feedbackFor', () => {
  it('guides the thumb to the next finger and confirms each touch', () => {
    const results = texts([...hold(away, 3), ...hold(touch('index'), 3)])

    expect(results[2]).toEqual({ tone: 'info', text: 'Chạm đầu ngón cái vào ngón trỏ', fromEvent: false })
    expect(results.find((f) => f.fromEvent)).toEqual({ tone: 'success', text: 'Đúng ngón trỏ', fromEvent: true })
    expect(results.at(-1)!.text).toBe('Chạm đầu ngón cái vào ngón giữa')
  })

  it('names the expected finger after a wrong touch', () => {
    const results = texts([...hold(away, 3), ...hold(touch('ring'), 3)])
    expect(results.find((f) => f.fromEvent)).toEqual({ tone: 'warning', text: 'Chưa đúng: hãy chạm ngón trỏ', fromEvent: true })
  })

  it('reports a completed rep', () => {
    const fingers = ['index', 'middle', 'ring', 'pinky'] as const
    const results = texts([...hold(away, 3), ...fingers.flatMap((f) => [...hold(touch(f), 3), ...hold(away, 3)])])
    expect(results.filter((f) => f.tone === 'success').map((f) => f.text).at(-1)).toBe('Hoàn thành lần 1')
  })

  it('warns while tracking is paused', () => {
    expect(texts([null]).at(-1)).toEqual({ tone: 'warning', text: 'Đưa bàn tay vào khung hình', fromEvent: false })
    expect(texts([away]).at(-1)!.text).toBe('Đang nhận diện bàn tay…')
    expect(texts([{ landmarks: away, score: 0.2 }]).at(-1)!.text).toBe('Chưa nhận rõ bàn tay, giữ tay ở nơi đủ sáng')
  })

  it('tells Hand Open–Close users what to do next', () => {
    const open = syntheticHand({ curl: 0 })
    const fist = syntheticHand({ curl: 80 })
    const results = texts([...hold(open, 4), ...hold(fist, 4), ...hold(open, 4)], 'hand_open_close')

    expect(results[3]!.text).toBe('Nắm bàn tay lại')
    expect(results[7]!.text).toBe('Xoè bàn tay ra')
    expect(results.find((f) => f.fromEvent)!.text).toBe('Hoàn thành lần 1')
  })
})
