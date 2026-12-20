<script setup lang="ts">
import type { StreamConfig } from '../types'

defineProps<{
  config: StreamConfig
  benchmarkLabel: string
  wsUrl: string
  cameraActive: boolean
  webpSupported: boolean
}>()

const emit = defineEmits<{
  (e: 'update:benchmarkLabel', val: string): void
  (e: 'update:wsUrl', val: string): void
  (e: 'reconnect'): void
}>()
</script>

<template>
  <div class="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-3.5">
    <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-300">
      Streaming &amp; AI Parameters
    </h2>

    <div class="grid grid-cols-2 gap-3 text-xs">
      <label class="space-y-1 col-span-2">
        <span class="text-slate-400">Transport Protocol (A/B Compare)</span>
        <select
          v-model="config.transport"
          class="w-full rounded-md border border-teal-500/50 bg-slate-950 px-2.5 py-1.5 font-medium text-teal-200"
        >
          <option value="webrtc">WebRTC (UDP/TURN H.264/VP8 + DataChannel, v6.4)</option>
          <option value="websocket">WebSocket (TLS TCP + Binary VFR2, fallback)</option>
        </select>
      </label>

      <label class="space-y-1">
        <span class="text-slate-400">Upload Resolution</span>
        <select
          v-model="config.resolution"
          class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
        >
          <option value="256x192">256 &times; 192 (MediaPipe Native)</option>
          <option value="320x240">320 &times; 240 (Balanced Low BW)</option>
          <option value="480x360">480 &times; 360 (Standard)</option>
          <option value="640x480">640 &times; 480 (VGA)</option>
          <option value="960x720">960 &times; 720 (HD)</option>
        </select>
      </label>

      <label class="space-y-1">
        <span class="text-slate-400">Encode Format</span>
        <select
          v-model="config.imageFormat"
          class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
        >
          <option value="webp" :disabled="!webpSupported">
            WebP {{ webpSupported ? '(~30% smaller)' : '(unsupported on iOS)' }}
          </option>
          <option value="jpeg">JPEG (universal)</option>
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

      <label class="space-y-1">
        <div class="flex justify-between">
          <span class="text-slate-400">Quality</span>
          <span class="font-mono text-slate-200">{{ Math.round(config.jpegQuality * 100) }}%</span>
        </div>
        <input
          v-model.number="config.jpegQuality"
          type="range"
          min="0.3"
          max="0.9"
          step="0.05"
          class="w-full accent-teal-500 mt-1.5"
        />
      </label>

      <label class="space-y-1">
        <span class="text-slate-400">Frame Pacing</span>
        <select
          v-model="config.pacingMode"
          class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
        >
          <option value="adaptive">ACK-Driven Adaptive (v1)</option>
          <option value="fixed">Fixed Interval (v0)</option>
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
          <option :value="3">3 (Moderate RTT WAN)</option>
          <option :value="4">4 (High RTT WAN)</option>
          <option :value="6">6 (Intercontinental Tunnel)</option>
        </select>
      </label>

      <label class="space-y-1">
        <span class="text-slate-400">Server OpenCV Filter</span>
        <select
          v-model.number="config.filterMode"
          class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
        >
          <option :value="0">None (Raw)</option>
          <option :value="1">Grayscale</option>
          <option :value="2">CLAHE Enhance</option>
          <option :value="3">Canny Edges</option>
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

      <label class="space-y-1 col-span-2">
        <span class="text-slate-400">Run Label (optional)</span>
        <input
          :value="benchmarkLabel"
          @input="emit('update:benchmarkLabel', ($event.target as HTMLInputElement).value)"
          type="text"
          placeholder="e.g. v1-desktop-modeA or v1-iphone-modeB"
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
          v-model="config.smoothing"
          type="checkbox"
          class="h-4 w-4 rounded border-slate-600 bg-slate-800 text-teal-500"
        />
        <span class="text-slate-300">
          One-Euro 60 FPS landmark smoothing <span class="text-slate-500">(BRD §3.4 anti-jitter)</span>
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
          :value="wsUrl"
          @input="emit('update:wsUrl', ($event.target as HTMLInputElement).value)"
          type="text"
          class="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
        />
        <button
          type="button"
          @click="emit('reconnect')"
          :disabled="!cameraActive"
          class="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
        >
          Reconnect
        </button>
      </div>
    </div>
  </div>
</template>
