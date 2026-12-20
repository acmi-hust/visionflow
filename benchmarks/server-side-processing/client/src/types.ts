export type DisplayMode = 'original' | 'processed' | 'ai-overlay' | 'skeleton-only'
export type FilterMode = 0 | 1 | 2 | 3
export type PacingMode = 'adaptive' | 'fixed'
export type ImageFormat = 'jpeg' | 'webp'
export type TransportMode = 'webrtc' | 'websocket'

export const BENCHMARK_ITERATION = 'v6.3-dual-hand-counter'

export interface HandResult {
  handedness: string
  score: number
  landmarks: [number, number, number][]
}

export interface HandExerciseState {
  hand_state: 'OPEN' | 'CLOSED' | 'PARTIAL' | 'NO_HAND'
  openness: number
  rep_count: number
  tracking_valid: boolean
}

export interface ExerciseResult extends HandExerciseState {
  left: HandExerciseState
  right: HandExerciseState
}

export interface ServerTimingsMs {
  decode: number
  preprocess: number
  inference: number
  encode: number
  total: number
}

export interface ServerTelemetrySnapshot {
  cpu_percent: number
  process_cpu_percent: number
  process_cpu_normalized_percent: number
  ram_mb: number
  system_ram_used_mb: number
  system_ram_total_mb: number
  system_ram_percent: number
  active_clients: number
  total_frames: number
}

export interface ServerInfo {
  hostname: string
  os: string
  cpu_model: string
  cpu_cores_physical: number
  cpu_cores_logical: number
  total_ram_gb: number
  python_version: string
  mediapipe_version: string
  inference_backend: string
}

export interface ServerFrameResponse {
  type: 'result'
  seq: number
  client_send_ms: number
  hands: HandResult[]
  exercise: ExerciseResult
  timings_ms: ServerTimingsMs
  server: ServerTelemetrySnapshot
  processed_frame_bytes: Uint8Array | null
  processed_frame_mime: string | null
}

export interface StreamConfig {
  transport: TransportMode
  resolution: '256x192' | '320x240' | '480x360' | '640x480' | '960x720'
  imageFormat: ImageFormat
  jpegQuality: number
  targetFps: number
  pacingMode: PacingMode
  maxInFlight: number
  filterMode: FilterMode
  returnProcessedFrame: boolean
  smoothing: boolean
  maxHands: 1 | 2
  facingMode: 'user' | 'environment'
  mirror: boolean
}

export interface LiveMetrics {
  videoFps: number
  aiFps: number
  clientEncodeAvgMs: number
  e2eAvgMs: number
  e2eP50Ms: number
  e2eP95Ms: number
  networkRttAvgMs: number
  serverDecodeAvgMs: number
  serverPreprocessAvgMs: number
  serverInferenceAvgMs: number
  serverTotalAvgMs: number
  uplinkKbps: number
  downlinkKbps: number
  avgFrameKb: number
  clientHeapMb: number | null
  inFlight: number
  droppedFrames: number
  sentFrames: number
  receivedFrames: number
  serverCpuPercent: number
  serverProcCpuPercent: number
  serverProcCpuNormalizedPercent: number
  serverRamMb: number
  serverActiveClients: number
}

export interface RecordingInfo {
  filename: string
  url: string
  frames?: number
  dropped?: number
  size_kb: number
  modified_at?: string
}

export interface BenchmarkSummary {
  iteration: string
  label: string
  device_type: 'desktop' | 'mobile'
  user_agent: string
  viewport: string
  duration_s: number
  server_host: string
  config: StreamConfig
  recording?: RecordingInfo | null
  metrics: {
    video_fps_avg: number
    ai_fps_avg: number
    client_encode_avg_ms: number
    e2e_avg_ms: number
    e2e_p50_ms: number
    e2e_p95_ms: number
    network_rtt_avg_ms: number
    server_inference_avg_ms: number
    server_total_avg_ms: number
    uplink_kbps: number
    downlink_kbps: number
    avg_frame_kb: number
    client_heap_mb: number | null
    server_cpu_avg_percent: number
    server_proc_cpu_avg_percent: number
    server_ram_avg_mb: number
    server_active_clients: number
    sent_frames: number
    received_frames: number
    dropped_frames: number
  }
}
