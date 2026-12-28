// Copies the MediaPipe WASM files from node_modules and downloads the hand model into
// public/mediapipe/, which is not committed (~22 MB). Runs before `dev` and `build`.
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { MEDIAPIPE_FILES, MEDIAPIPE_VERSION, MODEL_URL } from '../src/engine/ai/assets.ts'

const webDir = path.resolve(import.meta.dirname, '..')
const outDir = path.join(webDir, 'public', 'mediapipe')
const packageDir = path.dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'))

const { version } = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8')) as { version: string }
if (version !== MEDIAPIPE_VERSION) {
  throw new Error(`@mediapipe/tasks-vision is ${version}; set MEDIAPIPE_VERSION in src/engine/ai/assets.ts to match`)
}

await mkdir(path.join(outDir, 'wasm'), { recursive: true })
for (const file of [MEDIAPIPE_FILES.wasmLoader, MEDIAPIPE_FILES.wasmBinary]) {
  await copyFile(path.join(packageDir, file), path.join(outDir, file))
}

const modelPath = path.join(outDir, MEDIAPIPE_FILES.model)
const hasModel = await stat(modelPath).then((s) => s.size > 0, () => false)
if (!hasModel) {
  const response = await fetch(MODEL_URL)
  if (!response.ok) throw new Error(`Could not download ${MODEL_URL}: HTTP ${response.status}`)
  await writeFile(modelPath, new Uint8Array(await response.arrayBuffer()))
}
