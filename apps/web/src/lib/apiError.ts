import { ORPCError } from '@orpc/client'

/** Error code of an API call, e.g. 'NOT_FOUND', or null for network and other errors. */
export function apiErrorCode(error: unknown): string | null {
  return error instanceof ORPCError ? error.code : null
}

export function duplicatePatientIds(error: unknown): string[] {
  if (!(error instanceof ORPCError)) return []
  const ids = (error.data as { duplicatePatientIds?: unknown } | undefined)?.duplicatePatientIds
  return Array.isArray(ids) ? ids.map(String) : []
}

export function assignErrorMessage(error: unknown): string {
  return apiErrorCode(error) === 'CONFLICT'
    ? 'Video hướng dẫn của bài tập chưa xử lý xong. Vui lòng thử lại sau.'
    : apiErrorMessage(error)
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
    case 'CONFLICT':
      return 'Dữ liệu vừa thay đổi. Vui lòng tải lại trang rồi thử lại.'
    case 'SERVICE_UNAVAILABLE':
      return 'Nơi lưu video chưa sẵn sàng. Bài tập vẫn được lưu, có thể thêm video sau.'
    case 'INTERNAL_SERVER_ERROR':
      return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.'
    default:
      return 'Không kết nối được máy chủ. Vui lòng thử lại.'
  }
}
