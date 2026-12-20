import type { FilterMode } from '../types'

export const HEADER_SIZE = 24
export const FLAG_RETURN_PROCESSED = 1 << 3
export const FLAG_MAX_HANDS_2 = 1 << 4

export function packFramePacket(params: {
  seq: number
  clientSendMs: number
  filterMode: FilterMode
  returnProcessedFrame: boolean
  maxHands: 1 | 2
  width: number
  height: number
  jpegBytes: Uint8Array
}): ArrayBuffer {
  const {
    seq,
    clientSendMs,
    filterMode,
    returnProcessedFrame,
    maxHands,
    width,
    height,
    jpegBytes,
  } = params

  let flags = filterMode & 0x07
  if (returnProcessedFrame) flags |= FLAG_RETURN_PROCESSED
  if (maxHands === 2) flags |= FLAG_MAX_HANDS_2

  const totalLen = HEADER_SIZE + jpegBytes.byteLength
  const buffer = new ArrayBuffer(totalLen)
  const view = new DataView(buffer)

  // Match Python struct "<IdIHHI"
  view.setUint32(0, seq >>> 0, true)
  view.setFloat64(4, clientSendMs, true)
  view.setUint32(12, flags >>> 0, true)
  view.setUint16(16, width & 0xffff, true)
  view.setUint16(18, height & 0xffff, true)
  view.setUint32(20, 0, true)

  new Uint8Array(buffer, HEADER_SIZE).set(jpegBytes)
  return buffer
}

export function defaultWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws`
}
