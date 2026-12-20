<script setup lang="ts">
import DisplayModeBar from './components/DisplayModeBar.vue'
import StreamSettings from './components/StreamSettings.vue'
import TelemetryHud from './components/TelemetryHud.vue'
import VideoStage from './components/VideoStage.vue'
import { useBenchmarkSession } from './composables/useBenchmarkSession'
import { BENCHMARK_ITERATION } from './types'

const {
  cameraActive,
  cameraError,
  displayMode,
  wsUrl,
  wsStatus,
  wsError,
  serverInfo,
  webpSupported,
  detectedHandsCount,
  leftRepCount,
  rightRepCount,
  repCount,
  config,
  isStreaming,
  benchmarkDurationS,
  benchmarkRunning,
  benchmarkRemainingS,
  benchmarkLabel,
  lastSummary,
  lastSaveStatus,
  tracker,
  bindMediaElements,
  startCamera,
  stopCamera,
  reconnectWs,
  toggleFacingMode,
  resetReps,
  resetCounters,
  startBenchmarkRun,
} = useBenchmarkSession()
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header class="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur">
      <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <div class="flex items-center gap-2">
            <span class="rounded bg-teal-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-300">
              ISSUE #4 &bull; {{ BENCHMARK_ITERATION }}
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

      <DisplayModeBar
        v-model:display-mode="displayMode"
        :is-streaming="isStreaming"
        :ws-status="wsStatus"
      />

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <VideoStage
          :camera-active="cameraActive"
          :is-streaming="isStreaming"
          :config="config"
          :detected-hands-count="detectedHandsCount"
          :left-rep-count="leftRepCount"
          :right-rep-count="rightRepCount"
          :rep-count="repCount"
          @mount-elements="bindMediaElements"
          @start-camera="startCamera"
          @reset-reps="resetReps"
          @reset-counters="resetCounters"
        />

        <StreamSettings
          :config="config"
          v-model:benchmark-label="benchmarkLabel"
          v-model:ws-url="wsUrl"
          :camera-active="cameraActive"
          :webp-supported="webpSupported"
          @reconnect="reconnectWs"
        />
      </div>

      <TelemetryHud
        :tracker="tracker"
        :server-info="serverInfo"
        :benchmark-running="benchmarkRunning"
        :benchmark-remaining-s="benchmarkRemainingS"
        v-model:benchmark-duration-s="benchmarkDurationS"
        :last-summary="lastSummary"
        :last-save-status="lastSaveStatus"
        :can-run-benchmark="isStreaming"
        @start-benchmark="startBenchmarkRun"
      />
    </main>
  </div>
</template>
