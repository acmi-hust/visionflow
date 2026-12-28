// No imports: scripts/mediapipe-assets.ts reads this file with plain Node.

/** Must match the installed @mediapipe/tasks-vision; scripts/mediapipe-assets.ts checks it. */
export const MEDIAPIPE_VERSION = '1.5.0'

export const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

/** Paths under the asset base. The `module` WASM loader is the one that works in a module worker. */
export const MEDIAPIPE_FILES = {
  wasmLoader: 'wasm/vision_wasm_module_internal.js',
  wasmBinary: 'wasm/vision_wasm_module_internal.wasm',
  model: 'hand_landmarker.task',
} as const

const CACHE_PREFIX = 'mediapipe-'
const CACHE_NAME = `${CACHE_PREFIX}${MEDIAPIPE_VERSION}`

/** MediaPipe files are served by this app, from public/mediapipe/. */
export function mediapipeBase(): string {
  return `${import.meta.env.BASE_URL}mediapipe/`
}

/**
 * One asset, from Cache Storage when it was loaded before. Without Cache Storage (an insecure
 * origin), a plain download.
 */
export async function loadAsset(url: string): Promise<Blob> {
  if (typeof caches === 'undefined') return (await download(url)).blob()
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(url)
  if (cached) return cached.blob()
  const response = await download(url)
  await cache.put(url, response.clone())
  return response.blob()
}

/**
 * Downloads the MediaPipe files (about 22 MB) into Cache Storage, e.g. on the pre-session
 * screen, so the session starts without waiting. Removes files of older MediaPipe versions.
 */
export async function preloadAssets(base: string = mediapipeBase()): Promise<void> {
  await Promise.all(Object.values(MEDIAPIPE_FILES).map((file) => loadAsset(base + file)))
  if (typeof caches === 'undefined') return
  const old = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
  await Promise.all(old.map((name) => caches.delete(name)))
}

async function download(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url}: HTTP ${response.status}`)
  return response
}
