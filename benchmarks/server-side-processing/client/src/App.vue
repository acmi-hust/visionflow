<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import PrivacyControls from './components/PrivacyControls.vue'
import TelemetryHud from './components/TelemetryHud.vue'
import { MetricsTracker } from './lib/metrics'
import { defaultWsUrl, packFramePacket } from './lib/protocol'
import { renderFrameToCanvas } from './lib/renderer'
import type {
  BenchmarkSummary,
  DisplayMode,
  ExerciseResult,
  FilterMode,
  HandResult,
  LiveMetrics,
  ServerFrameResponse,
  ServerInfo,
  StreamConfig,
} from './types'

// --- Reactive UI state (never holds high-frequency frame buffers) ---
const videoRef = ref<HTMLVideoElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const cameraActive = ref(false)
const cameraError = ref<string | null>(null)
const serverConsent = ref(false) // BRD §4.2: OFF by default!
const displayMode = ref<DisplayMode>('ai-overlay')
const wsUrl = ref(defaultWsUrl())
const wsStatus = ref<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected')
const wsError = ref<string | null>(null)
const serverInfo = ref<ServerInfo | null>(null)
const detectedHandsCount = ref(0)
const repCount = ref(0)

const config = reactive<StreamConfig>({
  resolution: '480x360',
  jpegQuality: 0.65,
  targetFps: 15,
  maxInFlight: 1,
  filterMode: 0,
  returnProcessedFrame: false,
  maxHands: 1,
  facingMode: 'user',
  mirror: true,
})

const benchmarkDurationS = ref(20)
const benchmarkRunning = ref(false)
const benchmarkRemainingS = ref(0)
const benchmarkLabel = ref('')
const lastSummary = ref<BenchmarkSummary | null>(null)
const lastSaveStatus = ref<string | null>(null)

const metrics = ref<LiveMetrics>({
  videoFps: 0,
  aiFps: 0,
  e2eAvgMs: 0,
  e2eP50Ms: 0,
  e2eP95Ms: 0,
  networkRttAvgMs: 0,
  serverDecodeAvgMs: 0,
  serverPreprocessAvgMs: 0,
  serverInferenceAvgMs: 0,
  serverTotalAvgMs: 0,
  uplinkKbps: 0,
  downlinkKbps: 0,
  avgFrameKb: 0,
  clientHeapMb: null,
  inFlight: 0,
  droppedFrames: 0,
  sentFrames: 0,
  receivedFrames: 0,
  serverCpuPercent: 0,
  serverProcCpuPercent: 0,
  serverProcCpuNormalizedPercent: 0,
  serverRamMb: 0,
  serverActiveClients: 0,
})

// --- Non-reactive realtime runtime objects (ADR-001) ---
let mediaStream: MediaStream | null = null
let ws: WebSocket | null = null
let rafId: number | null = null
let sendTimerId: number | null = null
let hudTimerId: number | null = null
let benchIntervalId: number | null = null
let frameSeq = 0
let encodingFrame = false
let latestHands: HandResult[] = []
let latestExercise: ExerciseResult | null = null
let processedImg: HTMLImageElement | null = null
let captureCanvas: HTMLCanvasElement | null = null
let captureCtx: CanvasRenderingContext2D | null = null
const tracker = new MetricsTracker()

const canUploadFrames = computed(
  () =>
    cameraActive.value &&
    serverConsent.value &&
    displayMode.value !== 'skeleton-only' &&
    wsStatus.value === 'connected'
)

function parseRes(res: StreamConfig['resolution']): [number, number] {
  const [w, h] = res.split('x').map(Number)
  return [w, h]
}

async function fetchServerInfo(): Promise<void> {
  try {
    const resp = await fetch('/api/info')
    if (resp.ok) {
      const data = await resp.json()
      serverInfo.value = data.server
    }
  } catch {
    // Will also receive server_info on WS ready
  }
}

async function startCamera(): Promise<void> {
  cameraError.value = null
  stopCamera()

  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError.value =
      'getUserMedia() is unavailable. Ensure you are using HTTPS (Tailscale Serve/Caddy) or localhost.'
    return
  }

  const [w, h] = parseRes(config.resolution)
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: Math.max(w, 640) },
        height: { ideal: Math.max(h, 480) },
        facingMode: config.facingMode,
        frameRate: { ideal: 30 },
      },
      audio: false,
    })

    const video = videoRef.value
    if (!video) return
    video.srcObject = mediaStream
    await video.play()
    cameraActive.value = true
    syncCaptureCanvas()
    startRenderLoop()
    if (serverConsent.value && displayMode.value !== 'skeleton-only') {
      connectWs()
    }
  } catch (err) {
    cameraError.value =
      err instanceof Error ? err.message : 'Unable to access camera.'
  }
}

function stopCamera(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  stopSendLoop()
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop())
    mediaStream = null
  }
  if (videoRef.value) {
    videoRef.value.srcObject = null
  }
  cameraActive.value = false
  latestHands = []
  latestExercise = null
  detectedHandsCount.value = 0
}

function syncCaptureCanvas(): void {
  const [w, h] = parseRes(config.resolution)
  if (!captureCanvas) {
    captureCanvas = document.createElement('canvas')
    captureCtx = captureCanvas.getContext('2d', { willReadFrequently: false })
  }
  captureCanvas.width = w
  captureCanvas.height = h
}

function connectWs(): void {
  // BRD §4.2 enforcement: NEVER connect without consent or in Skeleton Only mode
  if (!serverConsent.value || displayMode.value === 'skeleton-only') {
    disconnectWs()
    return
  }
  disconnectWs()
  wsError.value = null
  wsStatus.value = 'connecting'

  const sep = wsUrl.value.includes('?') ? '&' : '?'
  const target = `${wsUrl.value}${sep}consent=1`

  try {
    ws = new WebSocket(target)
    ws.binaryType = 'arraybuffer'
  } catch (err) {
    wsStatus.value = 'error'
    wsError.value = err instanceof Error ? err.message : 'Invalid WebSocket URL'
    return
  }

  ws.onopen = () => {
    wsStatus.value = 'connected'
    tracker.clearInFlight()
    startSendLoop()
  }

  ws.onmessage = (event: MessageEvent) => {
    if (typeof event.data !== 'string') return
    const nowPerf = performance.now()
    const byteLen = new TextEncoder().encode(event.data).byteLength
    try {
      const msg = JSON.parse(event.data)
      if (msg.type === 'ready') {
        if (msg.server_info) serverInfo.value = msg.server_info
        return
      }
      if (msg.type === 'result') {
        const res = msg as ServerFrameResponse
        tracker.recordServerResponse(nowPerf, res, byteLen)
        latestHands = res.hands
        latestExercise = res.exercise
        detectedHandsCount.value = res.hands.length
        repCount.value = res.exercise.rep_count

        if (res.processed_jpeg_b64) {
          const img = new Image()
          img.src = `data:image/jpeg;base64,${res.processed_jpeg_b64}`
          processedImg = img
        } else {
          processedImg = null
        }
      } else if (msg.type === 'reps_reset') {
        repCount.value = 0
      } else if (msg.type === 'error') {
        wsError.value = msg.message
      }
    } catch {
      // Ignore malformed frame
    }
  }

  ws.onerror = () => {
    wsStatus.value = 'error'
    wsError.value = 'WebSocket error — check server & TLS certificate.'
  }

  ws.onclose = () => {
    stopSendLoop()
    tracker.clearInFlight()
    if (wsStatus.value !== 'error') {
      wsStatus.value = 'disconnected'
    }
    ws = null
  }
}

function disconnectWs(): void {
  stopSendLoop()
  if (ws) {
    try {
      ws.close(1000, 'Client disconnected or consent revoked')
    } catch {
      // ignore
    }
    ws = null
  }
  tracker.clearInFlight()
  latestHands = []
  processedImg = null
  detectedHandsCount.value = 0
  wsStatus.value = 'disconnected'
}

function startRenderLoop(): void {
  if (rafId !== null) cancelAnimationFrame(rafId)

  const tick = () => {
    const video = videoRef.value
    const canvas = canvasRef.value
    if (video && canvas && video.readyState >= 2) {
      const vw = video.videoWidth || 640
      const vh = video.videoHeight || 480
      if (canvas.width !== vw || canvas.height !== vh) {
        canvas.width = vw
        canvas.height = vh
      }
      const ctx = canvas.getContext('2d')
      if (ctx) {
        renderFrameToCanvas({
          ctx,
          width: canvas.width,
          height: canvas.height,
          video,
          processedImage: config.returnProcessedFrame ? processedImg : null,
          displayMode: displayMode.value,
          filterMode: config.filterMode,
          mirror: config.mirror,
          hands: latestHands,
          exercise: latestExercise,
          serverConsent: serverConsent.value,
        })
        tracker.recordVideoFrame(performance.now())
      }
    }
    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)
}

function startSendLoop(): void {
  stopSendLoop()
  const intervalMs = Math.max(16, Math.round(1000 / config.targetFps))
  sendTimerId = window.setInterval(() => {
    void captureAndSendFrame()
  }, intervalMs)
}

function stopSendLoop(): void {
  if (sendTimerId !== null) {
    clearInterval(sendTimerId)
    sendTimerId = null
  }
}

function isUploadBlocked(): boolean {
  return !serverConsent.value || displayMode.value === 'skeleton-only'
}

async function captureAndSendFrame(): Promise<void> {
  // Strict BRD §4.2 runtime guard
  if (isUploadBlocked()) return
  if (!cameraActive.value || !ws || ws.readyState !== WebSocket.OPEN) return

  const video = videoRef.value
  if (!video || video.readyState < 2) return

  // Backpressure: prevent WebSocket bufferbloat
  if (encodingFrame || tracker.inFlight >= config.maxInFlight) {
    tracker.recordDroppedFrame()
    return
  }

  if (!captureCanvas || !captureCtx) syncCaptureCanvas()
  if (!captureCanvas || !captureCtx) return

  encodingFrame = true
  try {
    const w = captureCanvas.width
    const h = captureCanvas.height
    captureCtx.drawImage(video, 0, 0, w, h)

    const blob = await new Promise<Blob | null>((resolve) =>
      captureCanvas!.toBlob(resolve, 'image/jpeg', config.jpegQuality)
    )
    if (!blob) return

    // Re-check privacy guard after async JPEG encode
    if (isUploadBlocked()) return
    if (!ws || ws.readyState !== WebSocket.OPEN) return

    const jpegBytes = new Uint8Array(await blob.arrayBuffer())
    const seq = ++frameSeq
    const sendTs = performance.now()
    const packet = packFramePacket({
      seq,
      clientSendMs: sendTs,
      filterMode: config.filterMode,
      returnProcessedFrame: config.returnProcessedFrame,
      maxHands: config.maxHands,
      width: w,
      height: h,
      jpegBytes,
    })

    ws.send(packet)
    tracker.recordSentFrame(sendTs, packet.byteLength)
  } finally {
    encodingFrame = false
  }
}

function resetReps(): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'reset_reps' }))
  }
  repCount.value = 0
}

function toggleFacingMode(): void {
  config.facingMode = config.facingMode === 'user' ? 'environment' : 'user'
  config.mirror = config.facingMode === 'user'
  if (cameraActive.value) {
    void startCamera()
  }
}

function startBenchmarkRun(): void {
  if (benchmarkRunning.value || !canUploadFrames.value) return
  lastSummary.value = null
  lastSaveStatus.value = null
  benchmarkRunning.value = true
  benchmarkRemainingS.value = benchmarkDurationS.value
  const startPerf = performance.now()
  tracker.startBenchmarkRecord(startPerf)

  benchIntervalId = window.setInterval(() => {
    benchmarkRemainingS.value = Math.max(0, benchmarkRemainingS.value - 1)
    if (benchmarkRemainingS.value <= 0) {
      finishBenchmarkRun()
    }
  }, 1000)
}

function finishBenchmarkRun(): void {
  if (benchIntervalId !== null) {
    clearInterval(benchIntervalId)
    benchIntervalId = null
  }
  benchmarkRunning.value = false
  const host = serverInfo.value?.hostname || window.location.host
  const label =
    benchmarkLabel.value.trim() ||
    `${config.resolution}@${config.targetFps}fps-q${Math.round(config.jpegQuality * 100)}`
  const summary = tracker.finishBenchmarkRecord(
    performance.now(),
    label,
    host,
    config
  )
  lastSummary.value = summary
  if (summary) {
    void uploadBenchmarkSummary(summary)
  }
}

async function uploadBenchmarkSummary(summary: BenchmarkSummary): Promise<void> {
  try {
    const resp = await fetch('/api/benchmark-runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(summary),
    })
    lastSaveStatus.value = resp.ok ? '(Saved to server)' : '(Local only)'
  } catch {
    lastSaveStatus.value = '(Local only)'
  }
}

// --- Watchers for consent, privacy mode, and stream settings ---
watch([serverConsent, displayMode], ([consent, mode]) => {
  if (!consent || mode === 'skeleton-only') {
    disconnectWs()
  } else if (cameraActive.value && wsStatus.value !== 'connected') {
    connectWs()
  }
})

watch(
  () => config.resolution,
  () => {
    syncCaptureCanvas()
  }
)

watch(
  () => config.targetFps,
  () => {
    if (wsStatus.value === 'connected') {
      startSendLoop()
    }
  }
)

onMounted(() => {
  void fetchServerInfo()
  hudTimerId = window.setInterval(() => {
    metrics.value = tracker.snapshot(performance.now())
  }, 250)
})

onBeforeUnmount(() => {
  if (hudTimerId !== null) clearInterval(hudTimerId)
  if (benchIntervalId !== null) clearInterval(benchIntervalId)
  disconnectWs()
  stopCamera()
})

const filterOptions: { value: FilterMode; label: string }[] = [
  { value: 0, label: 'None (Raw)' },
  { value: 1, label: 'Grayscale' },
  { value: 2, label: 'CLAHE Enhance' },
  { value: 3, label: 'Canny Edges' },
]
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <!-- Top Header -->
    <header class="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur">
      <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="rounded bg-teal-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-300">
              ISSUE #4 &bull; W1 BENCHMARK
            </span>
            <h1 class="text-base font-bold tracking-tight text-white">
              VisionFlow — Server-side AI Processing
            </h1>
          </div>
          <p class="text-xs text-slate-400">
            Browser camera &rarr; Compressed JPEG over Binary WebSocket &rarr; Centralized OpenCV + MediaPipe Hand Landmarker
          </p>
        </div>

        <div class="flex items-center gap-2">
          <button
            v-if="!cameraActive"
            type="button"
            @click="startCamera"
            class="rounded-lg bg-teal-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 transition-colors"
          >
            Start Camera
          </button>
          <button
            v-else
            type="button"
            @click="stopCamera"
            class="rounded-lg bg-rose-500/90 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors"
          >
            Stop Camera
          </button>
          <button
            type="button"
            @click="toggleFacingMode"
            class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            title="Switch Front / Back Camera (Mobile)"
          >
            Flip Cam ({{ config.facingMode === 'user' ? 'Front' : 'Back' }})
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-6xl px-4 py-4 space-y-4">
      <!-- Error Alerts -->
      <div
        v-if="cameraError"
        class="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
      >
        <strong>Camera Error:</strong> {{ cameraError }}
      </div>
      <div
        v-if="wsError"
        class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
      >
        <strong>WebSocket:</strong> {{ wsError }}
      </div>

      <!-- Privacy & Consent Gate -->
      <PrivacyControls
        v-model:server-consent="serverConsent"
        v-model:display-mode="displayMode"
        :is-uploading="canUploadFrames"
        :ws-status="wsStatus"
      />

      <!-- Main Stage + Settings Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <!-- Video / Canvas Stage -->
        <div class="lg:col-span-7 space-y-3">
          <div class="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900 aspect-[4/3]">
            <!-- Hidden source video element (playsinline required for iOS Safari) -->
            <video
              ref="videoRef"
              playsinline
              muted
              autoplay
              class="hidden"
            />
            <canvas
              ref="canvasRef"
              class="h-full w-full object-contain bg-slate-950"
            />

            <!-- Idle placeholder -->
            <div
              v-if="!cameraActive"
              class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 p-6 text-center"
            >
              <div class="text-sm font-semibold text-slate-200">Camera Inactive</div>
              <p class="max-w-xs text-xs text-slate-400">
                1. Click <strong>Start Camera</strong> to preview locally.<br />
                2. Enable the <strong>Consent</strong> checkbox to stream frames to the server for MediaPipe 21-landmark inference.
              </p>
              <button
                type="button"
                @click="startCamera"
                class="rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400"
              >
                Start Camera
              </button>
            </div>

            <!-- Top-left live status pill -->
            <div
              v-if="cameraActive"
              class="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-1.5"
            >
              <span class="rounded-md bg-slate-950/80 px-2 py-1 font-mono text-[11px] text-slate-200 ring-1 ring-slate-700/80">
                {{ config.resolution }} &bull; Q{{ Math.round(config.jpegQuality * 100) }} &bull; {{ config.targetFps }}fps
              </span>
              <span
                v-if="canUploadFrames"
                class="rounded-md bg-teal-950/85 px-2 py-1 font-mono text-[11px] text-teal-300 ring-1 ring-teal-500/40"
              >
                Hands: {{ detectedHandsCount }} &bull; {{ metrics.e2eAvgMs.toFixed(0) }}ms
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div>
              Hand Open–Close Reps: <strong class="font-mono text-slate-100">{{ repCount }}</strong>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                @click="resetReps"
                class="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                Reset Reps
              </button>
              <button
                type="button"
                @click="tracker.reset()"
                class="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                Reset Counters
              </button>
            </div>
          </div>
        </div>

        <!-- Stream & Server Processing Settings -->
        <div class="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3.5">
          <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Streaming &amp; AI Parameters
          </h2>

          <div class="grid grid-cols-2 gap-3 text-xs">
            <label class="space-y-1">
              <span class="text-slate-400">Upload Resolution</span>
              <select
                v-model="config.resolution"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option value="320x240">320 &times; 240 (Low BW)</option>
                <option value="480x360">480 &times; 360 (Balanced)</option>
                <option value="640x480">640 &times; 480 (VGA)</option>
                <option value="960x720">960 &times; 720 (HD)</option>
              </select>
            </label>

            <label class="space-y-1">
              <span class="text-slate-400">Target AI FPS</span>
              <select
                v-model.number="config.targetFps"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option :value="10">10 FPS</option>
                <option :value="15">15 FPS</option>
                <option :value="20">20 FPS</option>
                <option :value="30">30 FPS</option>
              </select>
            </label>

            <label class="space-y-1 col-span-2">
              <div class="flex justify-between">
                <span class="text-slate-400">JPEG Quality</span>
                <span class="font-mono text-slate-200">{{ Math.round(config.jpegQuality * 100) }}%</span>
              </div>
              <input
                v-model.number="config.jpegQuality"
                type="range"
                min="0.3"
                max="0.9"
                step="0.05"
                class="w-full accent-teal-500"
              />
            </label>

            <label class="space-y-1">
              <span class="text-slate-400">Server OpenCV Filter</span>
              <select
                v-model.number="config.filterMode"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option v-for="f in filterOptions" :key="f.value" :value="f.value">
                  {{ f.label }}
                </option>
              </select>
            </label>

            <label class="space-y-1">
              <span class="text-slate-400">Max In-Flight</span>
              <select
                v-model.number="config.maxInFlight"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option :value="1">1 (Lowest latency)</option>
                <option :value="2">2 (Pipelined)</option>
                <option :value="3">3 (High RTT WAN)</option>
              </select>
            </label>

            <label class="space-y-1">
              <span class="text-slate-400">Max Hands</span>
              <select
                v-model.number="config.maxHands"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                <option :value="1">1 Hand</option>
                <option :value="2">2 Hands</option>
              </select>
            </label>

            <label class="space-y-1">
              <span class="text-slate-400">Run Label (optional)</span>
              <input
                v-model="benchmarkLabel"
                type="text"
                placeholder="e.g. iPhone15-Tailscale"
                class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 placeholder:text-slate-600"
              />
            </label>
          </div>

          <div class="space-y-2 pt-1 text-xs">
            <label class="flex items-center gap-2 cursor-pointer">
              <input
                v-model="config.returnProcessedFrame"
                type="checkbox"
                class="h-4 w-4 rounded border-slate-600 bg-slate-800 text-teal-500"
              />
              <span class="text-slate-300">
                Return server-filtered JPEG frame <span class="text-slate-500">(tests downlink overhead)</span>
              </span>
            </label>

            <label class="flex items-center gap-2 cursor-pointer">
              <input
                v-model="config.mirror"
                type="checkbox"
                class="h-4 w-4 rounded border-slate-600 bg-slate-800 text-teal-500"
              />
              <span class="text-slate-300">Mirror local preview</span>
            </label>
          </div>

          <div class="pt-1 border-t border-slate-800 space-y-1 text-xs">
            <span class="text-slate-400">WebSocket Endpoint</span>
            <div class="flex gap-2">
              <input
                v-model="wsUrl"
                type="text"
                class="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
              />
              <button
                type="button"
                @click="connectWs"
                :disabled="!serverConsent || displayMode === 'skeleton-only'"
                class="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                Reconnect
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Telemetry HUD & Benchmark Runner -->
      <TelemetryHud
        :metrics="metrics"
        :server-info="serverInfo"
        :benchmark-running="benchmarkRunning"
        :benchmark-remaining-s="benchmarkRemainingS"
        v-model:benchmark-duration-s="benchmarkDurationS"
        :last-summary="lastSummary"
        :last-save-status="lastSaveStatus"
        :can-run-benchmark="canUploadFrames"
        @start-benchmark="startBenchmarkRun"
      />
    </main>
  </div>
</template>
