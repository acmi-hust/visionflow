<script setup lang="ts">
import type { DisplayMode } from '../types'

const props = defineProps<{
  serverConsent: boolean
  displayMode: DisplayMode
  isUploading: boolean
  wsStatus: 'disconnected' | 'connecting' | 'connected' | 'error'
}>()

const emit = defineEmits<{
  (e: 'update:serverConsent', val: boolean): void
  (e: 'update:displayMode', val: DisplayMode): void
}>()

const modes: { id: DisplayMode; label: string; desc: string }[] = [
  { id: 'original', label: 'Original', desc: 'Raw local camera' },
  { id: 'processed', label: 'Processed', desc: 'With image filter' },
  { id: 'ai-overlay', label: 'AI Overlay', desc: 'Video + 21 landmarks' },
  { id: 'skeleton-only', label: 'Skeleton Only', desc: 'Privacy lock (0 upload)' },
]
</script>

<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Privacy &amp; Consent Controls (BRD §3.5 &amp; §4.2)
        </h2>
        <p class="text-xs text-slate-400">
          Frames are never sent without explicit consent and are hard-blocked in Skeleton Only mode.
        </p>
      </div>
      <span
        class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
        :class="
          isUploading
            ? 'bg-teal-500/15 text-teal-300 ring-1 ring-teal-500/40'
            : displayMode === 'skeleton-only'
              ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40'
              : 'bg-slate-800 text-slate-300 ring-1 ring-slate-700'
        "
      >
        <span
          class="h-2 w-2 rounded-full"
          :class="
            isUploading
              ? 'bg-teal-400 animate-pulse'
              : displayMode === 'skeleton-only'
                ? 'bg-amber-400'
                : 'bg-slate-500'
          "
        />
        {{
          displayMode === 'skeleton-only'
            ? 'Upload Blocked (Skeleton Only)'
            : isUploading
              ? 'Streaming Frames to Server'
              : wsStatus === 'connecting'
                ? 'Connecting WS...'
                : 'Local Only (0 KB/s Upload)'
        }}
      </span>
    </div>

    <!-- Explicit consent switch -->
    <label
      class="flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors"
      :class="
        serverConsent
          ? 'border-teal-500/40 bg-teal-500/5'
          : 'border-slate-700/80 bg-slate-950/60 hover:border-slate-600'
      "
    >
      <input
        type="checkbox"
        :checked="serverConsent"
        @change="emit('update:serverConsent', ($event.target as HTMLInputElement).checked)"
        class="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-800 text-teal-500 focus:ring-teal-500"
      />
      <div class="text-xs leading-relaxed">
        <span class="font-semibold text-slate-100">
          I consent to streaming compressed camera frames to the AI server
        </span>
        <span class="block text-slate-400 mt-0.5">
          Required by BRD §4.2 for Server-side Processing. Frames are processed in memory and never stored or logged. Uncheck at any time to immediately close the WebSocket.
        </span>
      </div>
    </label>

    <!-- 4 Display Modes (BRD §3.1) -->
    <div>
      <div class="mb-1.5 text-xs font-medium text-slate-400">Display Mode (BRD §3.1)</div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          v-for="m in modes"
          :key="m.id"
          type="button"
          @click="emit('update:displayMode', m.id)"
          class="rounded-lg border px-3 py-2 text-left transition-all"
          :class="
            props.displayMode === m.id
              ? m.id === 'skeleton-only'
                ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                : 'border-teal-400 bg-teal-500/15 text-teal-200'
              : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
          "
        >
          <div class="text-xs font-semibold">{{ m.label }}</div>
          <div class="text-[11px] opacity-75">{{ m.desc }}</div>
        </button>
      </div>
    </div>

    <div
      v-if="displayMode === 'skeleton-only'"
      class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
    >
      <strong>BRD §4.2 Privacy Constraint Verified:</strong> In <code>Skeleton Only</code> mode, the client refuses to send any image frames to the server (<code>0 KB/s</code> uplink). Server-side AI therefore cannot run in this mode — a key architectural limitation vs Client-side processing.
    </div>
  </section>
</template>
