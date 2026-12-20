import type {
  ExerciseResult,
  FilterMode,
  HandExerciseState,
  HandResult,
  ServerFrameResponse,
} from '../types'

export const HEADER_SIZE = 24
export const FLAG_RETURN_PROCESSED = 1 << 3
export const FLAG_MAX_HANDS_2 = 1 << 4

const RESP_MAGIC_V1 = 0x31524656 // 'VFR1'
const RESP_MAGIC_V2 = 0x32524656 // 'VFR2'
const RESP_HEADER_SIZE_V1 = 68
const RESP_HEADER_SIZE_V2 = 84
const RESP_HAND_SIZE = 257

const CODE_TO_HAND_STATE: readonly ExerciseResult['hand_state'][] = [
  'NO_HAND',
  'OPEN',
  'CLOSED',
  'PARTIAL',
]
const CODE_TO_HANDEDNESS = ['Unknown', 'Left', 'Right'] as const
const CODE_TO_MIME = [null, 'image/jpeg', 'image/webp'] as const

export function unpackBinaryResult(buffer: ArrayBuffer): ServerFrameResponse | null {
  if (buffer.byteLength < RESP_HEADER_SIZE_V1) return null
  const view = new DataView(buffer)
  const magic = view.getUint32(0, true)
  const isV2 = magic === RESP_MAGIC_V2
  if (!isV2 && magic !== RESP_MAGIC_V1) return null

  const headerSize = isV2 ? RESP_HEADER_SIZE_V2 : RESP_HEADER_SIZE_V1
  if (buffer.byteLength < headerSize) return null

  const seq = view.getUint32(4, true)
  const client_send_ms = view.getFloat64(8, true)

  const decode = view.getFloat32(16, true)
  const preprocess = view.getFloat32(20, true)
  const inference = view.getFloat32(24, true)
  const encode = view.getFloat32(28, true)
  const total = view.getFloat32(32, true)

  const cpu_percent = view.getFloat32(36, true)
  const process_cpu_percent = view.getFloat32(40, true)
  const process_cpu_normalized_percent = view.getFloat32(44, true)
  const ram_mb = view.getFloat32(48, true)
  const active_clients = view.getUint16(52, true)

  const handStateCode = view.getUint8(54)
  const tracking_valid = view.getUint8(55) === 1
  const rep_count = view.getUint16(56, true)
  const openness = view.getFloat32(58, true)

  const numHands = view.getUint8(62)
  const frameMimeCode = view.getUint8(63)
  const frameByteLen = view.getUint32(64, true)

  const primaryState: HandExerciseState = {
    hand_state: CODE_TO_HAND_STATE[handStateCode] ?? 'NO_HAND',
    openness,
    rep_count,
    tracking_valid,
  }

  let left: HandExerciseState = primaryState
  let right: HandExerciseState = {
    hand_state: 'NO_HAND',
    openness: 0,
    rep_count: 0,
    tracking_valid: false,
  }

  if (isV2) {
    left = {
      hand_state: CODE_TO_HAND_STATE[view.getUint8(68)] ?? 'NO_HAND',
      tracking_valid: view.getUint8(69) === 1,
      rep_count: view.getUint16(70, true),
      openness: view.getFloat32(72, true),
    }
    right = {
      hand_state: CODE_TO_HAND_STATE[view.getUint8(76)] ?? 'NO_HAND',
      tracking_valid: view.getUint8(77) === 1,
      rep_count: view.getUint16(78, true),
      openness: view.getFloat32(80, true),
    }
  }

  let offset = headerSize
  const hands: HandResult[] = []
  for (let h = 0; h < numHands; h++) {
    if (offset + RESP_HAND_SIZE > buffer.byteLength) break
    const handedCode = view.getUint8(offset)
    const score = view.getFloat32(offset + 1, true)
    let lmOff = offset + 5
    const landmarks: [number, number, number][] = new Array(21)
    for (let i = 0; i < 21; i++) {
      landmarks[i] = [
        view.getFloat32(lmOff, true),
        view.getFloat32(lmOff + 4, true),
        view.getFloat32(lmOff + 8, true),
      ]
      lmOff += 12
    }
    hands.push({
      handedness: CODE_TO_HANDEDNESS[handedCode] ?? 'Unknown',
      score,
      landmarks,
    })
    offset += RESP_HAND_SIZE
  }

  let processed_frame_bytes: Uint8Array | null = null
  const processed_frame_mime = CODE_TO_MIME[frameMimeCode] ?? null
  if (frameByteLen > 0 && offset + frameByteLen <= buffer.byteLength) {
    processed_frame_bytes = new Uint8Array(buffer, offset, frameByteLen)
  }

  return {
    type: 'result',
    seq,
    client_send_ms,
    hands,
    exercise: {
      ...primaryState,
      left,
      right,
    },
    timings_ms: { decode, preprocess, inference, encode, total },
    server: {
      cpu_percent,
      process_cpu_percent,
      process_cpu_normalized_percent,
      ram_mb,
      system_ram_used_mb: 0,
      system_ram_total_mb: 0,
      system_ram_percent: 0,
      active_clients,
      total_frames: 0,
    },
    processed_frame_bytes,
    processed_frame_mime,
  }
}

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

/**
 * Default to WebRTC on direct/Tailscale/LAN origins where UDP ICE succeeds,
 * and default to WebSocket on public HTTP/TLS tunnel hosts (e.g. Cloudflare Tunnel)
 * that only proxy TCP HTTPS/WebSocket.
 */
export function defaultTransportMode(): 'webrtc' | 'websocket' {
  const host = window.location.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.ts.net') ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^100\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return 'webrtc'
  }
  return 'websocket'
}
