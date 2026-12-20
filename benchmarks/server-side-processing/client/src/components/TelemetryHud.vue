<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatSummaryMarkdown, type MetricsTracker } from '../engine/metrics'
import { fetchRecordings } from '../services/api'
import type { BenchmarkSummary, LiveMetrics, RecordingInfo, ServerInfo } from '../types'

const props = defineProps<{
  tracker: MetricsTracker
  serverInfo: ServerInfo | null
  benchmarkRunning: boolean
  benchmarkRemainingS: number
  benchmarkDurationS: number
  lastSummary: BenchmarkSummary | null
  lastSaveStatus: string | null
  canRunBenchmark: boolean
}>()

const emit = defineEmits<{
  (e: 'start-benchmark'): void
  (e: 'update:benchmarkDurationS', val: number): void
}>()

// Isolated 250ms polling lives strictly inside TelemetryHud — parent components never re-render
const metrics = ref<LiveMetrics>(props.tracker.snapshot(performance.now()))
let pollTimerId: number | null = null

onMounted(() => {
  pollTimerId = window.setInterval(() => {
    metrics.value = props.tracker.snapshot(performance.now())
  }, 250)
})

onBeforeUnmount(() => {
  if (pollTimerId !== null) clearInterval(pollTimerId)
})

const copied = ref(false)
const showRecordings = ref(false)
const recordings = ref<RecordingInfo[]>([])
const selectedRecording = ref<RecordingInfo | null>(null)

async function toggleRecordings(): Promise<void> {
  showRecordings.value = !showRecordings.value
  if (showRecordings.value) {
    recordings.value = await fetchRecordings()
  }
}

const latencyBreakdown = computed(() => {
  const m = metrics.value
  const total = Math.max(1, m.clientEncodeAvgMs + m.e2eAvgMs)
  const encPct = Math.min(100, (m.clientEncodeAvgMs / total) * 100)
  const netPct = Math.min(100 - encPct, (m.networkRttAvgMs / total) * 100)
  const decPct = Math.min(100 - encPct - netPct, (m.serverDecodeAvgMs / total) * 100)
  const prePct = Math.min(100 - encPct - netPct - decPct, (m.serverPreprocessAvgMs / total) * 100)
  const infPct = Math.max(0, 100 - encPct - netPct - decPct - prePct)
  return { encPct, netPct, decPct, prePct, infPct }
})

async function copyMarkdown(): Promise<void> {
  if (!props.lastSummary) return
  try {
    await navigator.clipboard.writeText(formatSummaryMarkdown(props.lastSummary))
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    // Clipboard unavailable
  }
}
</script>

<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-300">
        Live Telemetry HUD
      </h2>
      <div class="flex items-center gap-2">
        <select
          :value="benchmarkDurationS"
          @change="emit('update:benchmarkDurationS', Number(($event.target as HTMLSelectElement).value))"
          :disabled="benchmarkRunning"
          class="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
        >
          <option :value="15">15s run</option>
          <option :value="20">20s run</option>
          <option :value="30">30s run</option>
        </select>
        <button
          type="button"
          @click="toggleRecordings"
          class="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          {{ showRecordings ? 'Hide Videos' : 'Saved Videos' }}
        </button>
        <button
          type="button"
          :disabled="!canRunBenchmark || benchmarkRunning"
          @click="emit('start-benchmark')"
          class="rounded-md px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40"
          :class="
            benchmarkRunning
              ? 'bg-amber-500 text-slate-950 animate-pulse'
              : 'bg-teal-500 text-slate-950 hover:bg-teal-400'
          "
        >
          {{
            benchmarkRunning
              ? `Recording... ${benchmarkRemainingS}s`
              : `Run ${benchmarkDurationS}s Benchmark`
          }}
        </button>
      </div>
    </div>

    <!-- Primary KPI Grid -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div class="text-[11px] uppercase text-slate-400">Video FPS</div>
        <div class="mt-1 font-mono text-2xl font-bold text-slate-100">
          {{ metrics.videoFps.toFixed(1) }}
        </div>
        <div class="text-[11px] text-slate-500">Target: 15–30 FPS</div>
      </div>

      <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div class="text-[11px] uppercase text-slate-400">AI Inference FPS</div>
        <div
          class="mt-1 font-mono text-2xl font-bold"
          :class="
            metrics.aiFps >= 10
              ? 'text-teal-400'
              : metrics.aiFps > 0
                ? 'text-amber-400'
                : 'text-slate-500'
          "
        >
          {{ metrics.aiFps.toFixed(1) }}
        </div>
        <div class="text-[11px] text-slate-500">Target: &ge; 10 FPS</div>
      </div>

      <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div class="text-[11px] uppercase text-slate-400">E2E Latency</div>
        <div class="mt-1 font-mono text-2xl font-bold text-sky-400">
          {{ metrics.e2eAvgMs.toFixed(0) }}<span class="text-sm font-normal text-slate-400"> ms</span>
        </div>
        <div class="text-[11px] font-mono text-slate-400">
          p50 {{ metrics.e2eP50Ms.toFixed(0) }} / p95 {{ metrics.e2eP95Ms.toFixed(0) }}
        </div>
      </div>

      <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div class="text-[11px] uppercase text-slate-400">Bandwidth (Up / Down)</div>
        <div class="mt-1 font-mono text-lg font-bold text-amber-300">
          {{ metrics.uplinkKbps.toFixed(0) }}
          <span class="text-slate-500">/</span>
          {{ metrics.downlinkKbps.toFixed(1) }}
          <span class="text-xs font-normal text-slate-400">KB/s</span>
        </div>
        <div class="text-[11px] font-mono text-slate-400">
          ~{{ metrics.avgFrameKb.toFixed(1) }} KB/frame
        </div>
      </div>
    </div>

    <!-- Latency Breakdown Bar -->
    <div class="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2">
      <div class="flex flex-wrap justify-between text-xs">
        <span class="text-slate-300 font-medium">5-Stage Latency Breakdown</span>
        <span class="font-mono text-slate-400">
          Encode {{ metrics.clientEncodeAvgMs.toFixed(1) }}ms &bull;
          Net RTT {{ metrics.networkRttAvgMs.toFixed(1) }}ms &bull;
          Decode {{ metrics.serverDecodeAvgMs.toFixed(1) }}ms &bull;
          Filter {{ metrics.serverPreprocessAvgMs.toFixed(1) }}ms &bull;
          MediaPipe {{ metrics.serverInferenceAvgMs.toFixed(1) }}ms
        </span>
      </div>
      <div class="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div class="bg-fuchsia-400 transition-all duration-200" :style="{ width: `${latencyBreakdown.encPct}%` }" title="Client Capture + Encode" />
        <div class="bg-sky-500 transition-all duration-200" :style="{ width: `${latencyBreakdown.netPct}%` }" title="Network RTT" />
        <div class="bg-indigo-400 transition-all duration-200" :style="{ width: `${latencyBreakdown.decPct}%` }" title="Server Decode" />
        <div class="bg-amber-400 transition-all duration-200" :style="{ width: `${latencyBreakdown.prePct}%` }" title="OpenCV Filter" />
        <div class="bg-teal-400 transition-all duration-200" :style="{ width: `${latencyBreakdown.infPct}%` }" title="MediaPipe Inference" />
      </div>
    </div>

    <!-- Server & Client Resource Telemetry -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
      <div class="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
        <div class="text-slate-400">Server CPU</div>
        <div class="mt-0.5 font-mono text-sm font-semibold text-slate-100">
          Sys {{ metrics.serverCpuPercent.toFixed(1) }}%
        </div>
        <div class="font-mono text-[11px] text-slate-400">
          Proc {{ metrics.serverProcCpuPercent.toFixed(0) }}% ({{ metrics.serverProcCpuNormalizedPercent.toFixed(1) }}% norm)
        </div>
      </div>

      <div class="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
        <div class="text-slate-400">Server RAM</div>
        <div class="mt-0.5 font-mono text-sm font-semibold text-slate-100">
          {{ metrics.serverRamMb.toFixed(1) }} MB
        </div>
        <div class="font-mono text-[11px] text-slate-400">
          Active clients: {{ metrics.serverActiveClients }}
        </div>
      </div>

      <div class="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
        <div class="text-slate-400">Client JS Heap</div>
        <div class="mt-0.5 font-mono text-sm font-semibold text-slate-100">
          {{ metrics.clientHeapMb !== null ? `${metrics.clientHeapMb.toFixed(1)} MB` : 'N/A (Safari/FF)' }}
        </div>
        <div class="font-mono text-[11px] text-slate-400">
          In-flight: {{ metrics.inFlight }}
        </div>
      </div>

      <div class="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
        <div class="text-slate-400">Frames (Rx / Skip)</div>
        <div class="mt-0.5 font-mono text-sm font-semibold text-slate-100">
          {{ metrics.receivedFrames }} / {{ metrics.droppedFrames }}
        </div>
        <div class="font-mono text-[11px] text-slate-400">
          Sent: {{ metrics.sentFrames }}
        </div>
      </div>
    </div>

    <!-- Server Hardware Banner -->
    <div
      v-if="serverInfo"
      class="rounded-lg border border-slate-800/80 bg-slate-950/40 px-3 py-2 text-[11px] font-mono text-slate-400 flex flex-wrap gap-x-4 gap-y-1"
    >
      <span><strong class="text-slate-300">Server:</strong> {{ serverInfo.hostname }}</span>
      <span><strong class="text-slate-300">CPU:</strong> {{ serverInfo.cpu_model }} ({{ serverInfo.cpu_cores_logical }}T)</span>
      <span><strong class="text-slate-300">RAM:</strong> {{ serverInfo.total_ram_gb }} GB</span>
      <span><strong class="text-slate-300">MediaPipe:</strong> v{{ serverInfo.mediapipe_version }} (Py {{ serverInfo.python_version }})</span>
    </div>

    <!-- Benchmark Summary Card -->
    <div
      v-if="lastSummary"
      class="rounded-lg border border-teal-500/40 bg-teal-500/5 p-3 space-y-2"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs font-semibold text-teal-300">
          Benchmark Captured ({{ lastSummary.device_type.toUpperCase() }} &bull; {{ lastSummary.duration_s }}s)
          <span v-if="lastSaveStatus" class="ml-2 font-normal text-slate-400">{{ lastSaveStatus }}</span>
        </div>
        <button
          type="button"
          @click="copyMarkdown"
          class="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          {{ copied ? 'Copied Markdown!' : 'Copy Issue #4 Markdown' }}
        </button>
      </div>
      <pre class="overflow-x-auto rounded bg-slate-950/90 p-2.5 text-[11px] font-mono text-slate-300 whitespace-pre-wrap">{{ formatSummaryMarkdown(lastSummary) }}</pre>

      <div
        v-if="lastSummary.recording"
        class="pt-2 border-t border-teal-500/25 space-y-2"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="text-slate-300">
            Server Analysis Video: <code class="text-teal-300">{{ lastSummary.recording.filename }}</code>
            ({{ lastSummary.recording.frames }} frames, {{ lastSummary.recording.size_kb }} KB)
          </span>
          <a
            :href="lastSummary.recording.url"
            :download="lastSummary.recording.filename"
            class="rounded bg-teal-500/20 px-2.5 py-1 text-xs font-medium text-teal-200 hover:bg-teal-500/30"
          >
            Download MP4
          </a>
        </div>
        <video
          :src="lastSummary.recording.url"
          controls
          playsinline
          class="w-full max-w-md rounded-lg border border-slate-800 bg-black"
        />
      </div>
    </div>

    <!-- Saved Server Recordings Browser -->
    <div
      v-if="showRecordings"
      class="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2.5"
    >
      <div class="flex items-center justify-between">
        <div class="text-xs font-semibold text-slate-200">
          Saved Server Benchmark Videos ({{ recordings.length }})
        </div>
        <button
          type="button"
          @click="fetchRecordings().then((r) => (recordings = r))"
          class="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700"
        >
          Refresh
        </button>
      </div>
      <div v-if="recordings.length === 0" class="text-xs text-slate-500">
        No recordings yet — run a timed benchmark to automatically capture an annotated MP4.
      </div>
      <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="max-h-48 overflow-y-auto space-y-1">
          <div
            v-for="rec in recordings"
            :key="rec.filename"
            class="flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[11px]"
            :class="
              selectedRecording?.filename === rec.filename
                ? 'border-teal-500/60 bg-teal-500/10 text-teal-200'
                : 'border-slate-800 bg-slate-900/60 text-slate-300'
            "
          >
            <button
              type="button"
              @click="selectedRecording = rec"
              class="truncate text-left font-mono hover:underline"
            >
              {{ rec.filename }}
            </button>
            <div class="flex shrink-0 items-center gap-2 text-slate-400">
              <span>{{ rec.size_kb }} KB</span>
              <a :href="rec.url" :download="rec.filename" class="text-teal-300 hover:underline">DL</a>
            </div>
          </div>
        </div>
        <div v-if="selectedRecording" class="space-y-1">
          <video
            :key="selectedRecording.url"
            :src="selectedRecording.url"
            controls
            playsinline
            class="w-full rounded-lg border border-slate-800 bg-black"
          />
        </div>
      </div>
    </div>
  </section>
</template>
