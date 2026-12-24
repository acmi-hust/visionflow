import { MAX_VIDEO_BYTES, VIDEO_CONTENT_TYPE, type ExerciseItem } from '@visionflow/shared'
import { orpc } from '../../lib/orpc'

export function videoFileProblem(file: File): string | null {
  if (file.type !== VIDEO_CONTENT_TYPE) return 'Chỉ nhận video định dạng MP4.'
  if (file.size > MAX_VIDEO_BYTES) return 'Video tối đa 50 MB.'
  return null
}

export class VideoUploadError extends Error {}
export class VideoUploadCancelled extends Error {}

// XHR because fetch cannot report upload progress
function putFile(url: string, headers: Record<string, string>, file: File, onProgress: (ratio: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', url)
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new VideoUploadError(`Upload failed with status ${request.status}`))
    request.onerror = () => reject(new VideoUploadError('Upload failed'))
    request.onabort = () => reject(new VideoUploadCancelled('Upload cancelled'))
    signal?.addEventListener('abort', () => request.abort())
    request.send(file)
  })
}

export async function uploadExerciseVideo(
  exerciseId: string,
  file: File,
  onProgress: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<ExerciseItem> {
  const upload = await orpc.exercises.requestVideoUpload({ id: exerciseId, contentType: VIDEO_CONTENT_TYPE, sizeBytes: file.size })
  if (signal?.aborted) throw new VideoUploadCancelled('Upload cancelled')
  await putFile(upload.uploadUrl, upload.headers, file, onProgress, signal)
  return orpc.exercises.confirmVideoUpload({ id: exerciseId, objectKey: upload.objectKey })
}
