<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import type { StreamConfig } from '../types'

defineProps<{
  cameraActive: boolean
  isStreaming: boolean
  config: StreamConfig
  detectedHandsCount: number
  repCount: number
}>()

const emit = defineEmits<{
  (e: 'mount-elements', video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null): void
  (e: 'start-camera'): void
  (e: 'reset-reps'): void
  (e: 'reset-counters'): void
}>()

const videoRef = ref<HTMLVideoElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

onMounted(() => {
  emit('mount-elements', videoRef.value, canvasRef.value)
})

onBeforeUnmount(() => {
  emit('mount-elements', null, null)
})
</script>

<template>
  <div class="lg:col-span-7 space-y-3">
    <div class="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900 aspect-[4/3]">
      <!-- Hidden source video element (playsinline required for iOS Safari) -->
      <video ref="videoRef" playsinline muted autoplay class="hidden" />
      <canvas ref="canvasRef" class="h-full w-full object-contain bg-slate-950" />

      <!-- Idle placeholder -->
      <div
        v-if="!cameraActive"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 p-6 text-center"
      >
        <div class="text-sm font-semibold text-slate-200">Camera Inactive</div>
        <p class="max-w-xs text-xs text-slate-400">
          Click <strong>Start Camera</strong> to immediately stream frames to the AI server and benchmark latency, FPS, and bandwidth.
        </p>
        <button
          type="button"
          @click="emit('start-camera')"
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
          v-if="isStreaming"
          class="rounded-md bg-teal-950/85 px-2 py-1 font-mono text-[11px] text-teal-300 ring-1 ring-teal-500/40"
        >
          Hands: {{ detectedHandsCount }}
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
          @click="emit('reset-reps')"
          class="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
        >
          Reset Reps
        </button>
        <button
          type="button"
          @click="emit('reset-counters')"
          class="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
        >
          Reset Counters
        </button>
      </div>
    </div>
  </div>
</template>
