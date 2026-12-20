<script setup lang="ts">
import type { DisplayMode } from '../types'

defineProps<{
  displayMode: DisplayMode
  isStreaming: boolean
  wsStatus: 'disconnected' | 'connecting' | 'connected' | 'error'
}>()

const emit = defineEmits<{
  (e: 'update:displayMode', val: DisplayMode): void
}>()

const modes: { id: DisplayMode; label: string; desc: string }[] = [
  { id: 'original', label: 'Original', desc: 'Raw camera feed' },
  { id: 'processed', label: 'Processed', desc: 'Image filter view' },
  { id: 'ai-overlay', label: 'AI Overlay', desc: 'Video + 21 landmarks' },
  { id: 'skeleton-only', label: 'Skeleton Only', desc: 'Grid + 21 landmarks' },
]
</script>

<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-xs font-semibold uppercase tracking-wider text-slate-300">
        Display Mode
      </h2>
      <span
        class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium"
        :class="
          isStreaming
            ? 'bg-teal-500/15 text-teal-300 ring-1 ring-teal-500/40'
            : wsStatus === 'error'
              ? 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40'
              : 'bg-slate-800 text-slate-300 ring-1 ring-slate-700'
        "
      >
        <span
          class="h-2 w-2 rounded-full"
          :class="
            isStreaming
              ? 'bg-teal-400 animate-pulse'
              : wsStatus === 'error'
                ? 'bg-rose-400'
                : 'bg-slate-500'
          "
        />
        {{
          isStreaming
            ? 'Streaming to AI Server'
            : wsStatus === 'connecting'
              ? 'Connecting WS...'
              : wsStatus === 'error'
                ? 'WS Error'
                : 'Idle'
        }}
      </span>
    </div>

    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <button
        v-for="m in modes"
        :key="m.id"
        type="button"
        @click="emit('update:displayMode', m.id)"
        class="rounded-lg border px-3 py-2 text-left transition-all"
        :class="
          displayMode === m.id
            ? 'border-teal-400 bg-teal-500/15 text-teal-200'
            : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
        "
      >
        <div class="text-xs font-semibold">{{ m.label }}</div>
        <div class="text-[11px] opacity-75">{{ m.desc }}</div>
      </button>
    </div>
  </section>
</template>
