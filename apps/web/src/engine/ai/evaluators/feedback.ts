import type { Finger } from '../landmarks'
import type { EvaluationResult } from './index'
import type { PauseReason } from './types'

export type FeedbackTone = 'info' | 'success' | 'warning'

export interface Feedback {
  tone: FeedbackTone
  text: string
  /** True when the message comes from an event of this frame; the UI should keep it visible briefly. */
  fromEvent: boolean
}

export const FINGER_NAMES: Record<Finger, string> = {
  index: 'ngón trỏ',
  middle: 'ngón giữa',
  ring: 'ngón áp út',
  pinky: 'ngón út',
}

const PAUSE_TEXT: Record<PauseReason, string> = {
  no_hand: 'Đưa bàn tay vào khung hình',
  low_score: 'Chưa nhận rõ bàn tay, giữ tay ở nơi đủ sáng',
  invalid_landmarks: 'Chưa nhận rõ bàn tay, giữ tay ở nơi đủ sáng',
  jump: 'Giữ bàn tay ổn định',
  warming_up: 'Đang nhận diện bàn tay…',
}

/** Patient-facing message for one evaluation result. */
export function feedbackFor(result: EvaluationResult): Feedback {
  const event = (tone: FeedbackTone, text: string): Feedback => ({ tone, text, fromEvent: true })
  const steady = (tone: FeedbackTone, text: string): Feedback => ({ tone, text, fromEvent: false })

  for (const e of result.events) if (e.type === 'rep') return event('success', `Hoàn thành lần ${e.repCount}`)

  if (result.exerciseType === 'thumb_opposition') {
    for (const e of result.events) {
      if (e.type === 'wrong_finger') return event('warning', `Chưa đúng: hãy chạm ${FINGER_NAMES[e.expected]}`)
      if (e.type === 'sequence_reset') return event('warning', `Mất dấu tay quá lâu, bắt đầu lại từ ${FINGER_NAMES[result.nextFinger]}`)
      if (e.type === 'touch') return event('success', `Đúng ${FINGER_NAMES[e.finger]}`)
    }
  }

  if (result.pausedReason) return steady('warning', PAUSE_TEXT[result.pausedReason])

  if (result.exerciseType === 'thumb_opposition') return steady('info', `Chạm đầu ngón cái vào ${FINGER_NAMES[result.nextFinger]}`)
  if (result.state === 'open') return steady('info', 'Nắm bàn tay lại')
  if (result.state === 'closed') return steady('info', 'Xoè bàn tay ra')
  return steady('info', 'Mở hết hoặc nắm hết bàn tay')
}
