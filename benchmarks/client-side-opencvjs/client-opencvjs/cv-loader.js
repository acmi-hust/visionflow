// Tải OpenCV.js ở main thread (thẻ <script>) hoặc module Worker (fetch + eval,
// vì module Worker không có importScripts). Đo: thời gian tải script và thời gian
// khởi tạo runtime WASM tách riêng.
import { now } from '../common/metrics.js';

export async function loadOpenCV(url) {
  const t0 = now();
  if (typeof document !== 'undefined') {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Không tải được ${url}`));
      document.head.append(s);
    });
  } else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Không tải được ${url}: HTTP ${res.status}`);
    const code = await res.text();
    (0, eval)(code); // eval gián tiếp = chạy ở global scope -> tạo self.cv
  }
  const tScript = now();
  const cv = await waitReady(globalThis.cv);
  globalThis.cv = cv;
  return { cv, scriptMs: tScript - t0, initMs: now() - tScript, totalMs: now() - t0 };
}

async function waitReady(cv) {
  if (!cv) throw new Error('opencv.js không tạo biến cv');
  if (cv.Mat) return cv;
  if (typeof cv.then === 'function') {
    // Bản MODULARIZE trả Promise. Xoá .then của Module (emscripten cũ) để tránh await lặp vô hạn.
    return new Promise((resolve) => cv.then((m) => {
      if (m && typeof m.then === 'function') delete m.then;
      resolve(m);
    }));
  }
  await new Promise((resolve) => { cv.onRuntimeInitialized = resolve; });
  return cv;
}

/** Dung lượng heap WASM của OpenCV (MB). */
export function cvHeapMB(cv) {
  const b = cv?.HEAPU8?.buffer?.byteLength ?? cv?.HEAP8?.buffer?.byteLength;
  return b ? b / 1048576 : null;
}
