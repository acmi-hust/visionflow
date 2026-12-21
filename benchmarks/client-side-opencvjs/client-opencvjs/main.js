// ============================================================================
// Phương án: Client-side OpenCV.js + MediaPipe Hand Landmarker
// Pipeline cài theo interface của common/harness.js. Hai chế độ:
//   thread=main   : mọi thứ trên main thread
//   thread=worker : OpenCV + AI trong module Worker, vẽ qua OffscreenCanvas
// ============================================================================
import { createHarness } from '../common/harness.js';
import { now } from '../common/metrics.js';
import { createHandLandmarker } from '../common/mediapipe-hand.js';
import { loadOpenCV, cvHeapMB } from './cv-loader.js';
import { FrameProcessor } from './processor.js';

const CV_URL = '/vendor/opencv/opencv.js';
let manifest = {};
try { manifest = await (await fetch('/vendor/manifest.json')).json(); } catch {}

class OpencvPipeline {
  constructor({ rec, load, log, stage }) {
    Object.assign(this, { rec, load, log, stage });
    this.cv = null;
    this.lm = null; this.lmKey = ''; this.connections = null;
    this.worker = null; this.workerResources = [];
    this.running = false;
    this.workerCvHeapMB = null;
    rec.addProbe(() => (this.cfg?.thread === 'worker'
      // Chế độ Worker: heap OpenCV của Worker + heap OpenCV của main thread đang nằm
      // không (đã tải lúc mở trang, không giải phóng được) -> báo cáo trừ ra nếu cần.
      ? { mem_cv_heap_mb: this.workerCvHeapMB, mem_main_cv_idle_mb: cvHeapMB(this.cv) }
      : { mem_cv_heap_mb: cvHeapMB(this.cv) }));
  }

  // ---------- tải ban đầu (main thread) ----------
  async preload() {
    const L = this.load;
    L.mark('opencv_start');
    const [cvr] = await Promise.all([
      loadOpenCV(CV_URL).then((r) => { L.mark('opencv_ready'); return r; }),
      this.ensureLandmarker('GPU', 1).then((ms) => { L.mark('mediapipe_ready'); L.set('mediapipe_ms', ms); }),
    ]);
    this.cv = cvr.cv;
    L.set('opencv_ms', cvr.totalMs);
    L.set('opencv_script_ms', cvr.scriptMs);
    L.set('opencv_wasm_init_ms', cvr.initMs);
    // Lần suy luận đầu tiên (biên dịch shader GPU / khởi tạo graph) thường rất chậm -> đo riêng
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    c.getContext('2d').fillRect(0, 0, 256, 256);
    const t = now();
    this.lm.detectForVideo(c, Math.round(performance.now()));
    L.set('first_infer_ms', now() - t);
    L.mark('first_result');
  }

  async ensureLandmarker(delegate, numHands) {
    const key = `${delegate}|${numHands}`;
    if (this.lm && key === this.lmKey) return 0;
    if (this.lm && this.lmKey.split('|')[0] === delegate) {
      await this.lm.setOptions({ numHands });
      this.lmKey = key;
      return 0;
    }
    this.lm?.close();
    this.lm = null;
    try {
      const r = await createHandLandmarker({ delegate, numHands });
      this.lm = r.landmarker; this.connections = r.connections; this.lmKey = key;
      return r.ms;
    } catch (e) {
      throw new Error(`Không tạo được HandLandmarker delegate=${delegate}: ${e.message}`);
    }
  }

  // ---------- Worker ----------
  callWorker(msg, transfer = [], expect) {
    return new Promise((resolve, reject) => {
      const onMsg = (e) => {
        if (e.data.type === expect) { this.worker.removeEventListener('message', onMsg); resolve(e.data); }
        else if (e.data.type === 'error' && e.data.for === msg.type) {
          this.worker.removeEventListener('message', onMsg); reject(new Error(e.data.msg));
        }
      };
      this.worker.addEventListener('message', onMsg);
      this.worker.postMessage(msg, transfer);
    });
  }

  async ensureWorker(cfg) {
    if (this.worker) return;
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.addEventListener('message', (e) => this.onWorkerMessage(e.data));
    this.worker.addEventListener('error', (e) => this.log(`Worker lỗi: ${e.message}`, 'error'));
    const t = now();
    const r = await this.callWorker({ type: 'init', cvUrl: CV_URL, delegate: cfg.delegate,
      numHands: cfg.numHands }, [], 'init-done');
    // Chỉ ghi lần khởi tạo Worker ĐẦU TIÊN (các lần sau lấy asset từ cache)
    if (this.load.values.worker_ready_ms == null) {
      this.load.set('worker_ready_ms', now() - t);
      this.load.set('worker_opencv_ms', r.opencvMs);
      this.load.set('worker_mediapipe_ms', r.mediapipeMs);
      this.workerResources = r.resources.map((x) => ({ ...x, context: 'worker' }));
    }
    this.log(`Worker sẵn sàng sau ${Math.round(now() - t)} ms`);
  }

  // ---------- harness interface ----------
  async prepare(cfg, source) {
    this.cfg = cfg;
    this.source = source;
    this.inflight = false;
    this.pending = new Map();
    this.frameNo = 0;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'bench-display';
    this.canvas.width = source.width; this.canvas.height = source.height;
    this.stage.prepend(this.canvas);

    if (cfg.thread === 'worker') {
      if (typeof OffscreenCanvas === 'undefined' || !this.canvas.transferControlToOffscreen) {
        throw new Error('Trình duyệt không hỗ trợ OffscreenCanvas -> không chạy được chế độ Worker');
      }
      // Giải phóng landmarker main thread để RAM đo được phản ánh đúng kiến trúc Worker
      this.lm?.close(); this.lm = null; this.lmKey = '';
      await this.ensureWorker(cfg);
      const off = this.canvas.transferControlToOffscreen();
      const r = await this.callWorker({ type: 'configure', cfg, width: source.width,
        height: source.height, canvas: off }, [off], 'configured');
      if (r.recreateMs) this.log(`Worker tạo lại landmarker: ${Math.round(r.recreateMs)} ms`);
    } else {
      const ms = await this.ensureLandmarker(cfg.delegate, cfg.numHands);
      if (ms) this.log(`Tạo landmarker ${cfg.delegate}: ${Math.round(ms)} ms`);
      this.proc = new FrameProcessor({ cv: this.cv, landmarker: this.lm,
        connections: this.connections, display: this.canvas });
      this.proc.configure(cfg, source.width, source.height);
    }
  }

  start(source) {
    this.running = true;
    const rec = this.rec;
    const every = Math.max(1, Number(this.cfg.inferEvery) || 1);

    if (this.cfg.thread !== 'worker') {
      source.onFrame(({ capture, clock, presentedFrames }) => {
        rec.sourceFrame(presentedFrames);
        if (!this.running) return;
        const f = rec.beginFrame(capture, clock);
        let r;
        try {
          r = this.proc.process(source.video, capture, this.frameNo++ % every === 0);
        } catch (e) {
          rec.event('error', { msg: e.message });
          return;
        }
        for (const [k, v] of Object.entries(r.d)) rec.span(f, k, v);
        if (r.inferred) rec.inference(r.hands);
        rec.busy('main', r.total);
        rec.endFrame(f, { renderEnd: r.renderEnd, aiCapture: r.aiCapture });
      });
      return;
    }

    // Worker: tối đa 1 frame đang xử lý; frame đến khi Worker bận -> bỏ (đếm dropped)
    source.onFrame(async ({ capture, clock, presentedFrames }) => {
      rec.sourceFrame(presentedFrames);
      if (!this.running) return;
      if (this.inflight) { rec.drop(); return; }
      this.inflight = true;
      const f = rec.beginFrame(capture, clock);
      const t = now();
      let bmp;
      try {
        bmp = await createImageBitmap(source.video, { resizeWidth: source.width,
          resizeHeight: source.height, resizeQuality: 'low' });
      } catch (e) {
        this.inflight = false;
        rec.event('error', { msg: `createImageBitmap: ${e.message}` });
        return;
      }
      const tPost = now();
      rec.span(f, 'grab.bitmap', tPost - t);
      this.pending.set(f.id, { f, tPost });
      this.worker.postMessage({ type: 'frame', id: f.id, bitmap: bmp, capture,
        inferNow: this.frameNo++ % every === 0 }, [bmp]);
    });
  }

  onWorkerMessage(m) {
    if (m.type !== 'done' && !(m.type === 'error' && m.for === 'frame')) return;
    const p = this.pending.get(m.id);
    this.pending.delete(m.id);
    this.inflight = false;
    if (!p) return;
    if (m.type === 'error') { this.rec.event('error', { msg: `worker: ${m.msg}` }); return; }
    const { f, tPost } = p;
    for (const [k, v] of Object.entries(m.d)) this.rec.span(f, k, v);
    this.rec.span(f, 'transfer', (m.tStart - tPost) + (now() - m.tEnd));
    if (m.inferred) this.rec.inference(m.hands);
    this.rec.busy('worker', m.total);
    this.workerCvHeapMB = m.cvHeapMB;
    this.rec.endFrame(f, { renderEnd: m.renderEnd, aiCapture: m.aiCapture });
  }

  async stop() {
    this.running = false;
    const t = now();
    while (this.inflight && now() - t < 2000) await new Promise((r) => setTimeout(r, 20));
    if (this.cfg.thread === 'worker' && this.worker) {
      await this.callWorker({ type: 'stop' }, [], 'stopped');
      // Tắt hẳn Worker: nếu để sống, heap OpenCV + model của nó bị tính vào RAM
      // của các cấu hình chạy sau (đã gặp: +230 MB).
      this.worker.terminate();
      this.worker = null;
    } else {
      this.proc?.dispose();
      this.proc = null;
    }
    this.canvas?.remove();
  }

  info() {
    return {
      thread: this.cfg?.thread,
      opencv: manifest.opencv, mediapipe: manifest.mediapipeTasksVision,
      opencvBytes: manifest.files?.['opencv/opencv.js']?.bytes,
      wasmSimd: wasmSimdSupported(),
    };
  }

  resources() { return this.workerResources; }
}

function wasmSimdSupported() {
  try {
    // module nhỏ dùng lệnh SIMD v128 — trình duyệt có hỗ trợ SIMD không (bản OpenCV hiện tại KHÔNG dùng SIMD)
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3,
      2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch { return false; }
}

createHarness({
  option: 'client-opencvjs',
  title: 'Client-side OpenCV.js + MediaPipe Hand',
  optionFields: [
    { key: 'thread', label: 'Luồng xử lý', type: 'select', options: ['main', 'worker'] },
    { key: 'ops', label: 'Thao tác OpenCV', type: 'multi', options: ['resize', 'gray', 'clahe', 'blur', 'edge'] },
    { key: 'overlay', label: 'Vẽ overlay bằng', type: 'select', options: ['opencv', 'canvas2d'],
      help: 'canvas2d + không chọn thao tác nào = baseline không OpenCV' },
    { key: 'inferEvery', label: 'Chạy AI mỗi N frame', type: 'select', options: [1, 2, 3] },
  ],
  // Mặc định = tải nặng nhất (chặt nhất): CLAHE (filter nặng nhất của server-side) + blur + Canny
  optionBase: { thread: 'main', ops: ['resize', 'clahe', 'blur', 'edge'], overlay: 'opencv', inferEvery: 1,
    resizeScale: 0.5 },
  optionSweep: {
    thread: ['main', 'worker'],
    ops: [[], ['resize'], ['gray'], ['clahe'], ['blur'], ['edge']],
    overlay: ['opencv', 'canvas2d'],
    inferEvery: [1, 2, 3],
  },
  extraConfigs: [
    { label: 'baseline-khong-opencv', ops: [], overlay: 'canvas2d' },
    { label: 'baseline-khong-opencv-worker', ops: [], overlay: 'canvas2d', thread: 'worker' },
    { label: 'opencv-day-du-worker-ai-1/2', thread: 'worker', inferEvery: 2 },
  ],
  createPipeline: (ctx) => new OpencvPipeline(ctx),
});
