#!/usr/bin/env node
// Tải / copy toàn bộ asset vào benchmark/vendor/ để mọi phương án dùng CHUNG một bản,
// phục vụ cục bộ (không phụ thuộc CDN -> số đo thời gian load so sánh được).
//
//   node common/setup-assets.mjs            # tải những gì còn thiếu
//   node common/setup-assets.mjs --force    # tải lại tất cả
import { mkdir, copyFile, writeFile, stat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(ROOT, 'vendor');
const FORCE = process.argv.includes('--force');

// Phiên bản được ghim -> ghi vào vendor/manifest.json, mọi kết quả đo tự mang theo.
// OpenCV.js: mặc định lấy từ npm @techstark/opencv-js (bản build chính thức, chỉ vá 1 dòng
// `var Module`), vì docs.opencv.org chặn tải tự động (HTTP 403).
// Muốn thử bản tự build (vd SIMD): OPENCV_JS_FILE=/duong/dan/opencv.js node common/setup-assets.mjs
const OPENCV_JS_FILE = process.env.OPENCV_JS_FILE ||
  path.join(ROOT, 'node_modules/@techstark/opencv-js/dist/opencv.js');
const DOWNLOADS = [
  {
    name: 'hand_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    dest: 'models/hand_landmarker.task',
  },
];

async function exists(p) {
  try { await stat(p); return true; } catch { return false; }
}

async function sha256(p) {
  return createHash('sha256').update(await readFile(p)).digest('hex').slice(0, 16);
}

async function main() {
  const manifest = { generatedAt: new Date().toISOString(), files: {} };

  // 1) MediaPipe tasks-vision: bundle + wasm từ node_modules
  const mpPkg = path.join(ROOT, 'node_modules/@mediapipe/tasks-vision');
  if (!(await exists(mpPkg))) {
    throw new Error('Chưa có node_modules/@mediapipe/tasks-vision — chạy `npm install` trước.');
  }
  const mpVersion = JSON.parse(await readFile(path.join(mpPkg, 'package.json'), 'utf8')).version;
  const mpOut = path.join(VENDOR, 'mediapipe');
  await mkdir(path.join(mpOut, 'wasm'), { recursive: true });
  await copyFile(path.join(mpPkg, 'vision_bundle.mjs'), path.join(mpOut, 'vision_bundle.mjs'));
  for (const f of await readdir(path.join(mpPkg, 'wasm'))) {
    await copyFile(path.join(mpPkg, 'wasm', f), path.join(mpOut, 'wasm', f));
  }
  manifest.mediapipeTasksVision = mpVersion;
  console.log(`✓ @mediapipe/tasks-vision ${mpVersion} -> vendor/mediapipe`);

  // 2) Model + OpenCV.js
  for (const d of DOWNLOADS) {
    const out = path.join(VENDOR, d.dest);
    await mkdir(path.dirname(out), { recursive: true });
    if (!FORCE && (await exists(out))) {
      console.log(`• ${d.name} đã có, bỏ qua (dùng --force để tải lại)`);
    } else {
      process.stdout.write(`↓ ${d.name} ... `);
      const res = await fetch(d.url);
      if (!res.ok) throw new Error(`Tải thất bại ${d.url}: HTTP ${res.status}`);
      await writeFile(out, Buffer.from(await res.arrayBuffer()));
      console.log('xong');
    }
    const s = await stat(out);
    manifest.files[d.dest] = { url: d.url, bytes: s.size, sha256_16: await sha256(out) };
  }
  // 3) OpenCV.js
  if (!(await exists(OPENCV_JS_FILE))) {
    throw new Error(`Không thấy ${OPENCV_JS_FILE} — chạy \`npm install\` trước.`);
  }
  await mkdir(path.join(VENDOR, 'opencv'), { recursive: true });
  await copyFile(OPENCV_JS_FILE, path.join(VENDOR, 'opencv/opencv.js'));
  let cvPkg = 'custom';
  try {
    cvPkg = JSON.parse(await readFile(path.join(ROOT,
      'node_modules/@techstark/opencv-js/package.json'), 'utf8')).version;
  } catch {}
  manifest.opencv = process.env.OPENCV_JS_FILE ? `custom:${OPENCV_JS_FILE}` : `@techstark/opencv-js ${cvPkg}`;
  manifest.files['opencv/opencv.js'] = {
    bytes: (await stat(path.join(VENDOR, 'opencv/opencv.js'))).size,
    sha256_16: await sha256(path.join(VENDOR, 'opencv/opencv.js')),
  };
  console.log(`✓ OpenCV.js (${manifest.opencv}) -> vendor/opencv`);

  for (const f of ['mediapipe/vision_bundle.mjs', 'mediapipe/wasm/vision_wasm_internal.wasm',
                   'mediapipe/wasm/vision_wasm_module_internal.wasm']) {
    const s = await stat(path.join(VENDOR, f));
    manifest.files[f] = { bytes: s.size };
  }
  await writeFile(path.join(VENDOR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('✓ vendor/manifest.json');
  for (const [f, v] of Object.entries(manifest.files)) {
    console.log(`  ${(v.bytes / 1e6).toFixed(2).padStart(7)} MB  ${f}`);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
