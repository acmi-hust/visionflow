// Module Worker: OpenCV.js + MediaPipe Hand chạy ngoài main thread.
// Nhận ImageBitmap từ main, vẽ thẳng ra OffscreenCanvas (transferControlToOffscreen)
// -> main thread chỉ còn việc lấy frame + nhận số liệu.
import { now, collectResources } from '../common/metrics.js';
import { createHandLandmarker } from '../common/mediapipe-hand.js';
import { loadOpenCV, cvHeapMB } from './cv-loader.js';
import { FrameProcessor } from './processor.js';

let cv = null, lm = null, lmKey = '', connections = null, proc = null;

async function ensureLandmarker(delegate, numHands) {
  const key = `${delegate}|${numHands}`;
  if (lm && key === lmKey) return null;
  if (lm && lmKey.split('|')[0] === delegate) {
    await lm.setOptions({ numHands });
    lmKey = key;
    return null;
  }
  lm?.close();
  const r = await createHandLandmarker({ delegate, numHands });
  lm = r.landmarker; connections = r.connections; lmKey = key;
  return r.ms;
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t0 = now();
      const [c, mpMs] = await Promise.all([
        loadOpenCV(m.cvUrl),
        ensureLandmarker(m.delegate, m.numHands),
      ]);
      cv = c.cv;
      self.postMessage({ type: 'init-done', opencvMs: c.totalMs, opencvInitMs: c.initMs,
        mediapipeMs: mpMs, totalMs: now() - t0, resources: collectResources() });
    } else if (m.type === 'configure') {
      const recreateMs = await ensureLandmarker(m.cfg.delegate, m.cfg.numHands);
      proc?.dispose();
      proc = new FrameProcessor({ cv, landmarker: lm, connections, display: m.canvas });
      proc.configure(m.cfg, m.width, m.height);
      self.postMessage({ type: 'configured', recreateMs });
    } else if (m.type === 'frame') {
      const tStart = now();
      const r = proc.process(m.bitmap, m.capture, m.inferNow);
      m.bitmap.close();
      self.postMessage({ type: 'done', id: m.id, ...r, tStart, tEnd: now(), cvHeapMB: cvHeapMB(cv) });
    } else if (m.type === 'stop') {
      proc?.dispose();
      proc = null;
      self.postMessage({ type: 'stopped' });
    }
  } catch (err) {
    m.bitmap?.close?.();
    self.postMessage({ type: 'error', id: m.id, for: m.type, msg: err?.message || String(err) });
  }
};
