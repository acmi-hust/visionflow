import type { DisplayMode } from '../../engine/live/displayModes'
import type { CameraErrorKind } from '../../engine/live/media'
import type { DeviceCheck } from './useSessionMedia'

export const DISPLAY_MODE_TEXT: Record<DisplayMode, { label: string; hint: string }> = {
  original: { label: 'Hình gốc', hint: 'Hình camera như bình thường' },
  processed: { label: 'Đen trắng', hint: 'Hình camera chuyển sang đen trắng' },
  ai_overlay: { label: 'Hình và khung tay', hint: 'Hiện khung bàn tay trên hình camera' },
  skeleton_only: { label: 'Chỉ khung tay', hint: 'Ẩn hình camera, chỉ hiện khung bàn tay' },
}

export const CAMERA_ERROR_TEXT: Record<CameraErrorKind, string> = {
  denied: 'Bạn chưa cho phép dùng camera. Hãy bật quyền camera cho trang này trong cài đặt trình duyệt rồi thử lại.',
  not_found: 'Không tìm thấy camera trên thiết bị này.',
  unavailable: 'Không mở được camera. Hãy đóng ứng dụng khác đang dùng camera rồi thử lại.',
}

export const DEVICE_CHECK_TEXT: Record<Exclude<DeviceCheck, 'idle'>, string> = {
  running: 'Đang kiểm tra thiết bị…',
  ok: 'Thiết bị sẵn sàng',
  slow: 'Thiết bị hơi chậm, phản hồi có thể trễ. Hãy đóng bớt ứng dụng khác nếu được.',
  failed: 'Không bật được phần theo dõi chuyển động. Hãy tải lại trang hoặc dùng trình duyệt khác.',
}

/** 75 → "1 phút 15 giây". */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return minutes === 0 ? `${rest} giây` : `${minutes} phút ${rest} giây`
}
