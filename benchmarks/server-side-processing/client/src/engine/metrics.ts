import {
  BENCHMARK_ITERATION,
  type BenchmarkSummary,
  type LiveMetrics,
  type ServerFrameResponse,
  type StreamConfig,
} from '../types'

interface TimedSample {
  t: number
  value: number
}

interface BenchmarkRecord {
  startedAt: number
  videoFrames: number
  sentFramesStart: number
  receivedFramesStart: number
  droppedFramesStart: number
  uplinkBytes: number
  downlinkBytes: number
  frameSizes: number[]
  encodeMs: number[]
  e2eMs: number[]
  netRttMs: number[]
  serverInferMs: number[]
  serverTotalMs: number[]
  serverCpu: number[]
  serverProcCpu: number[]
  serverRam: number[]
  serverClients: number
}

function avg(arr: number[]): number {
  if (!arr.length) return 0
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

function percentile(arr: number[], p: number): number {
  if (!arr.length) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export class MetricsTracker {
  private readonly windowMs = 2000

  private videoTs: number[] = []
  private aiTs: number[] = []
  private uplinkBytes: TimedSample[] = []
  private downlinkBytes: TimedSample[] = []
  private frameSizeBytes: number[] = []
  private encodeSamples: number[] = []

  private e2eSamples: number[] = []
  private netRttSamples: number[] = []
  private decodeSamples: number[] = []
  private preprocessSamples: number[] = []
  private inferSamples: number[] = []
  private serverTotalSamples: number[] = []

  public inFlight = 0
  public droppedFrames = 0
  public sentFrames = 0
  public receivedFrames = 0
  private lastSentSeq = 0

  private lastServerCpu = 0
  private lastServerProcCpu = 0
  private lastServerProcCpuNorm = 0
  private lastServerRam = 0
  private lastServerClients = 0

  private activeRecord: BenchmarkRecord | null = null

  reset(): void {
    this.videoTs = []
    this.aiTs = []
    this.uplinkBytes = []
    this.downlinkBytes = []
    this.frameSizeBytes = []
    this.encodeSamples = []
    this.e2eSamples = []
    this.netRttSamples = []
    this.decodeSamples = []
    this.preprocessSamples = []
    this.inferSamples = []
    this.serverTotalSamples = []
    this.inFlight = 0
    this.droppedFrames = 0
    this.sentFrames = 0
    this.receivedFrames = 0
  }

  recordVideoFrame(now: number): void {
    this.videoTs.push(now)
    this.pruneTs(this.videoTs, now)
    if (this.activeRecord) {
      this.activeRecord.videoFrames += 1
    }
  }

  recordSentFrame(now: number, byteLength: number, encodeMs = 0, seq = 0): void {
    this.sentFrames += 1
    this.inFlight += 1
    if (seq > 0) this.lastSentSeq = seq
    this.uplinkBytes.push({ t: now, value: byteLength })
    this.pruneSamples(this.uplinkBytes, now)
    this.frameSizeBytes.push(byteLength)
    if (this.frameSizeBytes.length > 60) this.frameSizeBytes.shift()
    this.pushRing(this.encodeSamples, encodeMs, 90)

    if (this.activeRecord) {
      this.activeRecord.uplinkBytes += byteLength
      this.activeRecord.frameSizes.push(byteLength)
      this.activeRecord.encodeMs.push(encodeMs)
    }
  }

  recordDroppedFrame(): void {
    this.droppedFrames += 1
  }

  recordWebRtcUplinkBytes(now: number, deltaBytes: number): void {
    if (deltaBytes <= 0) return
    this.uplinkBytes.push({ t: now, value: deltaBytes })
    this.pruneSamples(this.uplinkBytes, now)
    if (this.activeRecord) {
      this.activeRecord.uplinkBytes += deltaBytes
    }
  }

  recordServerResponse(
    nowPerfMs: number,
    resp: ServerFrameResponse,
    responseByteLength: number,
    overrideNetRttMs?: number
  ): void {
    this.receivedFrames += 1
    // When server drops stale frames in latest-frame-wins mode, resync inFlight by seq delta
    if (overrideNetRttMs !== undefined) {
      this.inFlight = 0
    } else if (this.lastSentSeq > 0 && resp.seq > 0) {
      this.inFlight = Math.max(0, this.lastSentSeq - resp.seq)
    } else {
      this.inFlight = Math.max(0, this.inFlight - 1)
    }
    this.aiTs.push(nowPerfMs)
    this.pruneTs(this.aiTs, nowPerfMs)

    this.downlinkBytes.push({ t: nowPerfMs, value: responseByteLength })
    this.pruneSamples(this.downlinkBytes, nowPerfMs)

    const serverTotal = resp.timings_ms.total
    const netRtt =
      overrideNetRttMs !== undefined
        ? Math.max(0, overrideNetRttMs)
        : Math.max(0, Math.max(0, nowPerfMs - resp.client_send_ms) - serverTotal)
    const e2e =
      overrideNetRttMs !== undefined
        ? netRtt + serverTotal
        : Math.max(0, nowPerfMs - resp.client_send_ms)

    this.pushRing(this.e2eSamples, e2e, 90)
    this.pushRing(this.netRttSamples, netRtt, 90)
    this.pushRing(this.decodeSamples, resp.timings_ms.decode, 90)
    this.pushRing(this.preprocessSamples, resp.timings_ms.preprocess, 90)
    this.pushRing(this.inferSamples, resp.timings_ms.inference, 90)
    this.pushRing(this.serverTotalSamples, serverTotal, 90)

    this.lastServerCpu = resp.server.cpu_percent
    this.lastServerProcCpu = resp.server.process_cpu_percent
    this.lastServerProcCpuNorm = resp.server.process_cpu_normalized_percent
    this.lastServerRam = resp.server.ram_mb
    this.lastServerClients = resp.server.active_clients

    if (this.activeRecord) {
      this.activeRecord.downlinkBytes += responseByteLength
      this.activeRecord.e2eMs.push(e2e)
      this.activeRecord.netRttMs.push(netRtt)
      this.activeRecord.serverInferMs.push(resp.timings_ms.inference)
      this.activeRecord.serverTotalMs.push(serverTotal)
      this.activeRecord.serverCpu.push(resp.server.cpu_percent)
      this.activeRecord.serverProcCpu.push(resp.server.process_cpu_percent)
      this.activeRecord.serverRam.push(resp.server.ram_mb)
      this.activeRecord.serverClients = resp.server.active_clients
    }
  }

  clearInFlight(): void {
    this.inFlight = 0
  }

  startBenchmarkRecord(now: number): void {
    this.activeRecord = {
      startedAt: now,
      videoFrames: 0,
      sentFramesStart: this.sentFrames,
      receivedFramesStart: this.receivedFrames,
      droppedFramesStart: this.droppedFrames,
      uplinkBytes: 0,
      downlinkBytes: 0,
      frameSizes: [],
      encodeMs: [],
      e2eMs: [],
      netRttMs: [],
      serverInferMs: [],
      serverTotalMs: [],
      serverCpu: [],
      serverProcCpu: [],
      serverRam: [],
      serverClients: this.lastServerClients,
    }
  }

  finishBenchmarkRecord(
    now: number,
    label: string,
    serverHost: string,
    config: StreamConfig
  ): BenchmarkSummary | null {
    const rec = this.activeRecord
    this.activeRecord = null
    if (!rec) return null

    const elapsedS = Math.max(0.5, (now - rec.startedAt) / 1000)
    const sent = this.sentFrames - rec.sentFramesStart
    const recv = this.receivedFrames - rec.receivedFramesStart
    const dropped = this.droppedFrames - rec.droppedFramesStart
    const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent)

    return {
      iteration: BENCHMARK_ITERATION,
      label,
      device_type: isMobile ? 'mobile' : 'desktop',
      user_agent: navigator.userAgent,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      duration_s: round1(elapsedS),
      server_host: serverHost,
      config: { ...config },
      metrics: {
        video_fps_avg: round1(rec.videoFrames / elapsedS),
        ai_fps_avg: round1(recv / elapsedS),
        client_encode_avg_ms: round1(avg(rec.encodeMs)),
        e2e_avg_ms: round1(avg(rec.e2eMs)),
        e2e_p50_ms: round1(percentile(rec.e2eMs, 50)),
        e2e_p95_ms: round1(percentile(rec.e2eMs, 95)),
        network_rtt_avg_ms: round1(avg(rec.netRttMs)),
        server_inference_avg_ms: round1(avg(rec.serverInferMs)),
        server_total_avg_ms: round1(avg(rec.serverTotalMs)),
        uplink_kbps: round1(rec.uplinkBytes / 1024 / elapsedS),
        downlink_kbps: round1(rec.downlinkBytes / 1024 / elapsedS),
        avg_frame_kb: round1(avg(rec.frameSizes) / 1024),
        client_heap_mb: this.readClientHeapMb(),
        server_cpu_avg_percent: round1(avg(rec.serverCpu)),
        server_proc_cpu_avg_percent: round1(avg(rec.serverProcCpu)),
        server_ram_avg_mb: round1(avg(rec.serverRam)),
        server_active_clients: rec.serverClients,
        sent_frames: sent,
        received_frames: recv,
        dropped_frames: dropped,
      },
    }
  }

  snapshot(now: number): LiveMetrics {
    this.pruneTs(this.videoTs, now)
    this.pruneTs(this.aiTs, now)
    this.pruneSamples(this.uplinkBytes, now)
    this.pruneSamples(this.downlinkBytes, now)

    const winS = this.windowMs / 1000
    const upSum = this.uplinkBytes.reduce((acc, s) => acc + s.value, 0)
    const downSum = this.downlinkBytes.reduce((acc, s) => acc + s.value, 0)

    return {
      videoFps: round1(this.videoTs.length / winS),
      aiFps: round1(this.aiTs.length / winS),
      clientEncodeAvgMs: round1(avg(this.encodeSamples)),
      e2eAvgMs: round1(avg(this.e2eSamples)),
      e2eP50Ms: round1(percentile(this.e2eSamples, 50)),
      e2eP95Ms: round1(percentile(this.e2eSamples, 95)),
      networkRttAvgMs: round1(avg(this.netRttSamples)),
      serverDecodeAvgMs: round1(avg(this.decodeSamples)),
      serverPreprocessAvgMs: round1(avg(this.preprocessSamples)),
      serverInferenceAvgMs: round1(avg(this.inferSamples)),
      serverTotalAvgMs: round1(avg(this.serverTotalSamples)),
      uplinkKbps: round1(upSum / 1024 / winS),
      downlinkKbps: round1(downSum / 1024 / winS),
      avgFrameKb: round1(avg(this.frameSizeBytes) / 1024),
      clientHeapMb: this.readClientHeapMb(),
      inFlight: this.inFlight,
      droppedFrames: this.droppedFrames,
      sentFrames: this.sentFrames,
      receivedFrames: this.receivedFrames,
      serverCpuPercent: this.lastServerCpu,
      serverProcCpuPercent: this.lastServerProcCpu,
      serverProcCpuNormalizedPercent: this.lastServerProcCpuNorm,
      serverRamMb: this.lastServerRam,
      serverActiveClients: this.lastServerClients,
    }
  }

  private readClientHeapMb(): number | null {
    const perf = performance as Performance & {
      memory?: { usedJSHeapSize: number }
    }
    if (perf.memory && typeof perf.memory.usedJSHeapSize === 'number') {
      return round1(perf.memory.usedJSHeapSize / (1024 * 1024))
    }
    return null
  }

  private pruneTs(arr: number[], now: number): void {
    const cutoff = now - this.windowMs
    while (arr.length > 0 && arr[0] < cutoff) arr.shift()
  }

  private pruneSamples(arr: TimedSample[], now: number): void {
    const cutoff = now - this.windowMs
    while (arr.length > 0 && arr[0].t < cutoff) arr.shift()
  }

  private pushRing(arr: number[], val: number, maxLen: number): void {
    arr.push(val)
    if (arr.length > maxLen) arr.shift()
  }
}

export function formatSummaryMarkdown(s: BenchmarkSummary): string {
  const m = s.metrics
  return [
    `### Benchmark Run: ${s.label} [${s.iteration}] (${s.device_type.toUpperCase()})`,
    `- **Target Server:** \`${s.server_host}\` | **Transport:** \`${s.config.transport.toUpperCase()}\` | **Config:** \`${s.config.resolution}\`, \`${s.config.imageFormat.toUpperCase()} Q${Math.round(s.config.jpegQuality * 100)}\`, Target \`${s.config.targetFps} FPS\` (\`${s.config.pacingMode}\`), Filter \`${s.config.filterMode}\`, ReturnFrame \`${s.config.returnProcessedFrame}\`, Duration \`${s.duration_s}s\``,
    `- **Video FPS:** ${m.video_fps_avg} FPS`,
    `- **AI Inference FPS:** ${m.ai_fps_avg} FPS`,
    `- **E2E Latency (RTT + inference):** avg ${m.e2e_avg_ms} ms (p50: ${m.e2e_p50_ms} ms, p95: ${m.e2e_p95_ms} ms) — Client Encode: ${m.client_encode_avg_ms} ms | Network RTT: ${m.network_rtt_avg_ms} ms | Server total: ${m.server_total_avg_ms} ms (MediaPipe: ${m.server_inference_avg_ms} ms)`,
    `- **Server CPU / RAM:** System ${m.server_cpu_avg_percent}% (Proc ${m.server_proc_cpu_avg_percent}%), RAM ${m.server_ram_avg_mb} MB (Active clients: ${m.server_active_clients})`,
    `- **Client JS Heap:** ${m.client_heap_mb !== null ? `${m.client_heap_mb} MB` : 'N/A (Safari)'}`,
    `- **Network Bandwidth:** Uplink ${m.uplink_kbps} KB/s (avg ${m.avg_frame_kb} KB/frame) | Downlink ${m.downlink_kbps} KB/s`,
    `- **Frames:** sent ${m.sent_frames}, received ${m.received_frames}, skipped/dropped ${m.dropped_frames}`,
  ].join('\n')
}
