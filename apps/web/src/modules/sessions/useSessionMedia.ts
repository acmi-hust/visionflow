import type { Hand } from '@visionflow/shared'
import { onUnmounted, ref, type Ref } from 'vue'
import { AiEngine } from '../../engine/ai/AiEngine'
import { drawFrame, type DisplayMode } from '../../engine/live/displayModes'
import { cameraErrorKind, MicLevel, openCamera, stopStream, type CameraErrorKind } from '../../engine/live/media'

export type CameraState = 'off' | 'opening' | 'on' | CameraErrorKind
export type DeviceCheck = 'idle' | 'running' | 'ok' | 'slow' | 'failed'

/** Length of the tracking-only run that measures the device before the session. */
const CHECK_MS = 3000
/** Below this many AI results per second (target 15), feedback visibly lags. */
export const SMOOTH_AI_FPS = 10
const MIC_UPDATE_MS = 100

/**
 * Camera, microphone, AI engine and the drawing loop of one session page. They are created in
 * Pre-session and kept for Live Studio, so MediaPipe is not loaded twice. The engine stays a plain
 * object (engine/README.md); only small values for the template are refs.
 */
export function useSessionMedia(mode: Ref<DisplayMode>, targetHand: () => Hand) {
  const video = ref<HTMLVideoElement | null>(null)
  const canvas = ref<HTMLCanvasElement | null>(null)
  const camera = ref<CameraState>('off')
  const hasMicrophone = ref(false)
  const micLevel = ref(0)
  const deviceCheck = ref<DeviceCheck>('idle')

  const engine = new AiEngine()
  let stream: MediaStream | null = null
  let mic: MicLevel | null = null
  let context: CanvasRenderingContext2D | null = null
  let frameRequest: number | null = null
  let micUpdatedAt = 0
  let stopped = false

  /** Call from a click: the microphone meter needs a user gesture to start. */
  async function open(): Promise<void> {
    const audio = new AudioContext()
    void audio.resume()
    camera.value = 'opening'
    stopped = false
    try {
      const opened = await openCamera()
      stream = opened.stream
      if (stopped || !video.value) {
        void audio.close()
        return close()
      }
      hasMicrophone.value = opened.hasMicrophone
      mic = opened.hasMicrophone ? new MicLevel(audio, stream) : null
      video.value.srcObject = stream
      await video.value.play()
      camera.value = 'on'
    } catch (error) {
      if (!mic) void audio.close()
      close()
      camera.value = cameraErrorKind(error)
      return
    }
    if (!mic) void audio.close()
    frameRequest = requestAnimationFrame(draw)
    await checkDevice()
  }

  async function checkDevice(): Promise<void> {
    if (!video.value) return
    deviceCheck.value = 'running'
    try {
      engine.configure(null)
      await engine.start(video.value)
      await new Promise((resolve) => setTimeout(resolve, CHECK_MS))
      if (stopped) return
      deviceCheck.value = engine.stats().aiFps >= SMOOTH_AI_FPS ? 'ok' : 'slow'
    } catch {
      if (!stopped) deviceCheck.value = 'failed'
    }
  }

  function draw(): void {
    frameRequest = requestAnimationFrame(draw)
    const source = video.value
    const target = canvas.value
    if (!source || !target || source.videoWidth === 0) return
    if (target.width !== source.videoWidth || target.height !== source.videoHeight) {
      target.width = source.videoWidth
      target.height = source.videoHeight
    }
    if (context?.canvas !== target) context = target.getContext('2d')
    if (!context) return
    drawFrame(mode.value, context, source, engine.sampleForRender(), { targetHand: targetHand(), mirrored: true })

    const now = performance.now()
    if (mic && now - micUpdatedAt >= MIC_UPDATE_MS) {
      micLevel.value = mic.level()
      micUpdatedAt = now
    }
  }

  /** Stops the engine, the drawing and the camera; the page can call open() again. */
  function close(): void {
    stopped = true
    if (frameRequest !== null) cancelAnimationFrame(frameRequest)
    frameRequest = null
    engine.stop()
    mic?.close()
    mic = null
    stopStream(stream)
    stream = null
    if (video.value) video.value.srcObject = null
    camera.value = 'off'
    micLevel.value = 0
  }

  onUnmounted(close)

  return { video, canvas, camera, hasMicrophone, micLevel, deviceCheck, engine, open, checkDevice, close }
}
