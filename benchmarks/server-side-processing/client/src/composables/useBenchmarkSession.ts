import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { CameraPipeline, detectWebpEncodeSupport } from '../engine/cameraPipeline'
import { MetricsTracker } from '../engine/metrics'
import { fetchServerInfo, persistBenchmarkRun } from '../services/api'
import { defaultWsUrl } from '../services/protocol'
import { WebRtcClient } from '../services/webrtcClient'
import { WsClient, type WsStatus } from '../services/wsClient'
import type {
  BenchmarkSummary,
  DisplayMode,
  ServerInfo,
  StreamConfig,
} from '../types'

/**
 * Coordinates the imperative CameraPipeline, WsClient, and MetricsTracker
 * while exposing a minimal reactive surface to Vue components.
 */
export function useBenchmarkSession() {
  const cameraActive = ref(false)
  const cameraError = ref<string | null>(null)
  const displayMode = ref<DisplayMode>('ai-overlay')
  const wsUrl = ref(defaultWsUrl())
  const wsStatus = ref<WsStatus>('disconnected')
  const wsError = ref<string | null>(null)
  const serverInfo = ref<ServerInfo | null>(null)
  const webpSupported = ref(false)
  const detectedHandsCount = ref(0)
  const repCount = ref(0)

  const benchmarkDurationS = ref(20)
  const benchmarkRunning = ref(false)
  const benchmarkRemainingS = ref(0)
  const benchmarkLabel = ref('')
  const lastSummary = ref<BenchmarkSummary | null>(null)
  const lastSaveStatus = ref<string | null>(null)

  const config = reactive<StreamConfig>({
    transport: 'webrtc',
    resolution: '320x240',
    imageFormat: 'jpeg',
    jpegQuality: 0.55,
    targetFps: 15,
    pacingMode: 'adaptive',
    maxInFlight: 2,
    filterMode: 0,
    returnProcessedFrame: false,
    smoothing: true,
    maxHands: 1,
    facingMode: 'user',
    mirror: true,
  })

  // Plain non-reactive engine instances (zero Vue proxy overhead)
  const tracker = new MetricsTracker()
  let benchTimerId: number | null = null

  const wsClient = new WsClient({
    onStatus(status, error) {
      if (config.transport !== 'websocket') return
      wsStatus.value = status
      wsError.value = error
      if (status === 'connected') {
        tracker.clearInFlight()
        pipeline.notifyReadyToSend()
      } else if (status === 'disconnected') {
        tracker.clearInFlight()
        pipeline.clearAiOverlay()
        detectedHandsCount.value = 0
      }
    },
    onReady(info) {
      serverInfo.value = info
    },
    onResult(res, byteLength, recvPerfMs) {
      tracker.recordServerResponse(recvPerfMs, res, byteLength)
      pipeline.updateAiResult(
        res.hands,
        res.exercise,
        res.processed_frame_bytes,
        res.processed_frame_mime
      )
      detectedHandsCount.value = res.hands.length
      repCount.value = res.exercise.rep_count
      // ACK-driven pacing: immediately wake pipeline for the next frame
      pipeline.notifyReadyToSend()
    },
    onRepsReset() {
      repCount.value = 0
    },
    onServerError(message) {
      wsError.value = message
    },
  })

  const webrtcClient = new WebRtcClient({
    onStatus(status, error) {
      if (config.transport !== 'webrtc') return
      wsStatus.value = status
      wsError.value = error
      if (status === 'disconnected') {
        pipeline.clearAiOverlay()
        detectedHandsCount.value = 0
      }
    },
    onReady(info) {
      serverInfo.value = info
    },
    onResult(res, byteLength, recvPerfMs, measuredRttMs) {
      tracker.recordServerResponse(recvPerfMs, res, byteLength, measuredRttMs)
      pipeline.updateAiResult(
        res.hands,
        res.exercise,
        res.processed_frame_bytes,
        res.processed_frame_mime
      )
      detectedHandsCount.value = res.hands.length
      repCount.value = res.exercise.rep_count
    },
    onUplinkBytes(nowPerfMs, deltaBytes) {
      tracker.recordWebRtcUplinkBytes(nowPerfMs, deltaBytes)
    },
    onRepsReset() {
      repCount.value = 0
    },
  })

  const pipeline = new CameraPipeline({
    getConfig: () => config,
    getDisplayMode: () => displayMode.value,
    canSendFrame: () => {
      if (!wsClient.isOpen) return false
      if (tracker.inFlight >= config.maxInFlight) {
        if (config.pacingMode === 'fixed') {
          tracker.recordDroppedFrame()
        }
        return false
      }
      return true
    },
    onSendPacket(packet, sendPerfMs, encodeMs, seq) {
      if (wsClient.sendBinary(packet)) {
        tracker.recordSentFrame(sendPerfMs, packet.byteLength, encodeMs, seq)
      }
    },
    onFrameDropped() {
      tracker.recordDroppedFrame()
    },
    onVideoFrameRendered(nowPerfMs) {
      tracker.recordVideoFrame(nowPerfMs)
    },
  })

  const isStreaming = computed(
    () => cameraActive.value && wsStatus.value === 'connected'
  )

  function bindMediaElements(
    video: HTMLVideoElement | null,
    canvas: HTMLCanvasElement | null
  ): void {
    pipeline.attachElements(video, canvas)
  }

  function connectActiveTransport(): void {
    wsClient.disconnect()
    webrtcClient.disconnect()
    pipeline.restartSendLoop()
    if (config.transport === 'webrtc') {
      const stream = pipeline.getMediaStream()
      if (stream) {
        void webrtcClient.connect(stream, config)
      }
    } else {
      wsClient.connect(wsUrl.value)
    }
  }

  async function startCamera(): Promise<void> {
    cameraError.value = null
    try {
      await pipeline.start()
      cameraActive.value = true
      connectActiveTransport()
    } catch (err) {
      cameraActive.value = false
      cameraError.value =
        err instanceof Error ? err.message : 'Unable to access camera.'
    }
  }

  function stopCamera(): void {
    stopBenchmarkTimer()
    wsClient.disconnect()
    webrtcClient.disconnect()
    pipeline.stop()
    cameraActive.value = false
    detectedHandsCount.value = 0
  }

  function reconnectWs(): void {
    if (!cameraActive.value) return
    connectActiveTransport()
  }

  function toggleFacingMode(): void {
    config.facingMode = config.facingMode === 'user' ? 'environment' : 'user'
    config.mirror = config.facingMode === 'user'
    if (cameraActive.value) {
      void startCamera()
    }
  }

  function resetReps(): void {
    if (config.transport === 'webrtc') {
      webrtcClient.sendJson({ type: 'reset_reps' })
    } else {
      wsClient.sendJson({ type: 'reset_reps' })
    }
    repCount.value = 0
  }

  function resetCounters(): void {
    tracker.reset()
  }

  function startBenchmarkRun(): void {
    if (benchmarkRunning.value || !isStreaming.value) return
    lastSummary.value = null
    lastSaveStatus.value = null
    benchmarkRunning.value = true
    benchmarkRemainingS.value = benchmarkDurationS.value
    tracker.startBenchmarkRecord(performance.now())

    benchTimerId = window.setInterval(() => {
      benchmarkRemainingS.value = Math.max(0, benchmarkRemainingS.value - 1)
      if (benchmarkRemainingS.value <= 0) {
        finishBenchmarkRun()
      }
    }, 1000)
  }

  function stopBenchmarkTimer(): void {
    if (benchTimerId !== null) {
      clearInterval(benchTimerId)
      benchTimerId = null
    }
    benchmarkRunning.value = false
  }

  function finishBenchmarkRun(): void {
    stopBenchmarkTimer()
    const host = serverInfo.value?.hostname || window.location.host
    const label =
      benchmarkLabel.value.trim() ||
      `${config.transport}-${config.resolution}@${config.targetFps}fps-${config.imageFormat}-q${Math.round(config.jpegQuality * 100)}`
    const summary = tracker.finishBenchmarkRecord(
      performance.now(),
      label,
      host,
      config
    )
    lastSummary.value = summary
    if (summary) {
      void persistBenchmarkRun(summary).then((saved) => {
        lastSaveStatus.value = saved ? '(Saved to server disk)' : '(Local only)'
      })
    }
  }

  watch(
    () => config.resolution,
    () => pipeline.syncCaptureResolution()
  )

  watch(
    () => config.transport,
    () => {
      tracker.reset()
      if (cameraActive.value) {
        connectActiveTransport()
      }
    }
  )

  watch(
    () => [config.filterMode, config.maxHands, config.targetFps, config.returnProcessedFrame],
    () => {
      if (config.transport === 'webrtc') {
        webrtcClient.sendConfig(config)
      }
    }
  )

  watch(
    () => [config.targetFps, config.pacingMode],
    () => pipeline.restartSendLoop()
  )

  onMounted(() => {
    void fetchServerInfo().then((info) => {
      if (info) serverInfo.value = info
    })
    void detectWebpEncodeSupport().then((supported) => {
      webpSupported.value = supported
      if (supported) {
        config.imageFormat = 'webp'
      }
    })
  })

  onBeforeUnmount(() => {
    stopCamera()
  })

  return {
    // State
    cameraActive,
    cameraError,
    displayMode,
    wsUrl,
    wsStatus,
    wsError,
    serverInfo,
    webpSupported,
    detectedHandsCount,
    repCount,
    config,
    isStreaming,
    benchmarkDurationS,
    benchmarkRunning,
    benchmarkRemainingS,
    benchmarkLabel,
    lastSummary,
    lastSaveStatus,
    // Non-reactive telemetry tracker (polled inside TelemetryHud only)
    tracker,
    // Actions
    bindMediaElements,
    startCamera,
    stopCamera,
    reconnectWs,
    toggleFacingMode,
    resetReps,
    resetCounters,
    startBenchmarkRun,
  }
}
