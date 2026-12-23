import { ORPCError } from '@orpc/client'

/** Error code of an API call, e.g. 'NOT_FOUND', or null for network and other errors. */
export function apiErrorCode(error: unknown): string | null {
  return error instanceof ORPCError ? error.code : null
}

/**
 * A short Vietnamese message for the user. Never shows the raw server message: it is in
 * English and can contain internal details.
 */
export function apiErrorMessage(error: unknown): string {
  if (!navigator.onLine) return 'Mất kết nối mạng. Vui lòng thử lại khi có mạng.'
  switch (apiErrorCode(error)) {
    case 'UNAUTHORIZED':
      return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    case 'FORBIDDEN':
      return 'Bạn không có quyền xem nội dung này.'
    case 'NOT_FOUND':
      return 'Không tìm thấy dữ liệu, có thể đã bị xóa hoặc bạn không có quyền xem.'
    case 'BAD_REQUEST':
      return 'Dữ liệu gửi lên không hợp lệ.'
    default:
      return 'Không kết nối được máy chủ. Vui lòng thử lại.'
  }
}
