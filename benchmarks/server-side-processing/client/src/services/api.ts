import type { BenchmarkSummary, RecordingInfo, ServerInfo } from '../types'

export async function fetchServerInfo(): Promise<ServerInfo | null> {
  try {
    const resp = await fetch('/api/info')
    if (!resp.ok) return null
    const data = await resp.json()
    return (data.server as ServerInfo) ?? null
  } catch {
    return null
  }
}

export async function persistBenchmarkRun(summary: BenchmarkSummary): Promise<boolean> {
  try {
    const resp = await fetch('/api/benchmark-runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(summary),
    })
    return resp.ok
  } catch {
    return false
  }
}

export async function fetchRecordings(): Promise<RecordingInfo[]> {
  try {
    const resp = await fetch('/api/recordings')
    if (!resp.ok) return []
    const data = await resp.json()
    return (data.recordings as RecordingInfo[]) ?? []
  } catch {
    return []
  }
}
