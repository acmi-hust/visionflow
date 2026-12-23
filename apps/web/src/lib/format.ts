import type { Assignment, ExerciseType, Hand } from '@visionflow/shared'

const dateFormat = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDate(date: Date): string {
  return dateFormat.format(date)
}

export function formatDateTime(date: Date): string {
  return dateTimeFormat.format(date)
}

/** 0.756 → "76%"; null (nothing done yet) → "—". */
export function formatPercent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`
}

export const EXERCISE_TYPE_LABEL: Record<ExerciseType, string> = {
  hand_open_close: 'Mở – nắm bàn tay',
  thumb_opposition: 'Chạm ngón cái',
}

export const HAND_LABEL: Record<Hand, string> = {
  left: 'Tay trái',
  right: 'Tay phải',
}

export const ASSIGNMENT_STATUS_LABEL: Record<Assignment['status'], string> = {
  active: 'Đang tập',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
}
