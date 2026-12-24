import type { Assignment, Exercise, ExerciseType, Hand } from '@visionflow/shared'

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

export const EXERCISE_TYPE_HINT: Record<ExerciseType, string> = {
  hand_open_close: 'Nắm và mở bàn tay theo chu kỳ. AI đánh giá độ mở của các ngón tay.',
  thumb_opposition: 'Chạm đầu ngón cái lần lượt vào đầu ngón trỏ, giữa, áp út, út. AI kiểm tra khoảng cách và thứ tự ngón.',
}

type VideoStatus = NonNullable<Exercise['referenceVideo']>['status']

export const VIDEO_STATUS_LABEL: Record<VideoStatus, string> = {
  processing: 'Đang xử lý video',
  ready: 'Video sẵn sàng',
  failed: 'Xử lý video lỗi',
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`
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
