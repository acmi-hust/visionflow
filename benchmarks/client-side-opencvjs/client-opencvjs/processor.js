// ============================================================================
// processor.js — xử lý 1 frame: OpenCV.js + MediaPipe Hand. Dùng CHUNG cho main
// thread và Worker (cùng code -> so sánh main vs Worker công bằng).
//
// Luồng xử lý (khi dùng OpenCV). Bộ lọc, edge, overlay và hiển thị chạy ở ĐỘ PHÂN GIẢI
// ĐẦY ĐỦ W×H; chỉ ảnh đưa vào AI mới thu nhỏ (cách chặt hơn: hiển thị không bị thu nhỏ).
//   grab.draw   drawImage(nguồn -> canvas W×H) + getImageData -> cv.Mat RGBA
//   pre.gray    (ops 'gray')   chuyển xám (W×H) — như filter Gray của server-side
//   pre.clahe   (ops 'clahe')  CLAHE trên kênh L của Lab, clip 2.5, lưới 8×8 (W×H) — như server-side
//   pre.resize  (ops 'resize') bản thu nhỏ resizeScale (mặc định 0.5) — ảnh đưa vào AI
//   pre.blur    (ops 'blur')   GaussianBlur 5×5 trên ảnh đưa vào AI (không làm mờ ảnh hiển thị)
//   infer       detectForVideo(ảnh đưa vào AI)   [mỗi inferEvery frame]
//   pre.edge    (ops 'edge')   Canny chồng lên ảnh hiển thị (W×H)
//   post.overlay vẽ 21 landmark + khung xương (cv.line/cv.circle hoặc Canvas 2D)
//   post.show   putImageData ra canvas hiển thị (W×H)
// Khi KHÔNG dùng OpenCV (ops rỗng + overlay canvas2d) = baseline (≈ Lightweight):
//   grab.draw = drawImage thẳng lên canvas hiển thị, infer trên canvas đó, vẽ Canvas 2D.
// ============================================================================
import { now } from '../common/metrics.js';
import { monotonicTs } from '../common/mediapipe-hand.js';

const even = (v) => Math.max(2, Math.round(v / 2) * 2);

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export class FrameProcessor {
  constructor({ cv, landmarker, connections, display }) {
    this.cv = cv;
    this.lm = landmarker;
    this.connections = connections;
    this.display = display;
    this.dctx = display.getContext('2d', { alpha: false });
    this.mats = [];
    this.ts = monotonicTs();
  }

  configure(cfg, width, height) {
    this.dispose();
    this.cfg = cfg;
    this.W = width; this.H = height;
    this.ops = new Set(cfg.ops || []);
    this.useCv = this.ops.size > 0 || cfg.overlay === 'opencv';
    this.last = null;          // landmark gần nhất
    this.lastCapture = null;   // lúc chụp của frame đã cho ra landmark đó
    if (this.useCv) {
      const cv = this.cv;
      if (!cv) throw new Error('OpenCV.js chưa được tải');
      this.grab = makeCanvas(width, height);
      this.gctx = this.grab.getContext('2d', { willReadFrequently: true });
      const M = (...a) => { const m = new cv.Mat(...a); this.mats.push(m); return m; };
      this.src = M(height, width, cv.CV_8UC4);
      const s = cfg.resizeScale || 0.5;
      this.smallSize = new cv.Size(even(width * s), even(height * s));
      this.small = M(this.smallSize.height, this.smallSize.width, cv.CV_8UC4);
      this.gray = M(); this.edges = M(); this.edgesRGBA = M(); this.disp = M();
      this.fgray = M(); this.aiBuf = M(); this.rgb = M(); this.lab = M(); this.lEq = M();
      this.planes = new cv.MatVector(); this.mats.push(this.planes);
      this.clahe = new cv.CLAHE(2.5, new cv.Size(8, 8)); this.mats.push(this.clahe);
      this.ksize = new cv.Size(5, 5);
      this.cPoint = new cv.Scalar(255, 70, 70, 255);
      this.cLine = new cv.Scalar(60, 230, 90, 255);
    }
    this.setDisplaySize(width, height);
  }

  setDisplaySize(w, h) {
    if (this.display.width !== w || this.display.height !== h) {
      this.display.width = w; this.display.height = h;
    }
  }

  dispose() {
    for (const m of this.mats) { try { m.delete(); } catch {} }
    this.mats = [];
  }

  /** Trả về { d: {công đoạn: ms}, inferred, hands, aiCapture, total, renderEnd } */
  process(source, capture, inferNow) {
    const d = {};
    const t0 = now();
    let t = t0;
    const lap = (name) => { const n = now(); d[name] = (d[name] || 0) + (n - t); t = n; };
    let inferred = false, hands = 0;
    const W = this.W, H = this.H;

    if (!this.useCv) {
      // -------- baseline: không OpenCV --------
      this.dctx.drawImage(source, 0, 0, W, H);
      lap('grab.draw');
      if (inferNow) {
        const r = this.lm.detectForVideo(this.display, this.ts());
        this.last = r.landmarks; this.lastCapture = capture;
        inferred = true; hands = r.landmarks.length;
        lap('infer');
      }
      this.draw2d(this.dctx, W, H);
      lap('post.overlay');
    } else {
      // -------- OpenCV.js --------
      const cv = this.cv;
      this.gctx.drawImage(source, 0, 0, W, H);
      const img = this.gctx.getImageData(0, 0, W, H);
      this.src.data.set(img.data);
      lap('grab.draw');

      // Bộ lọc trên ảnh đầy đủ: cả ảnh hiển thị lẫn ảnh đưa vào AI đều thấy bộ lọc
      if (this.ops.has('gray')) {
        cv.cvtColor(this.src, this.fgray, cv.COLOR_RGBA2GRAY);
        cv.cvtColor(this.fgray, this.src, cv.COLOR_GRAY2RGBA);
        lap('pre.gray');
      }
      if (this.ops.has('clahe')) {
        cv.cvtColor(this.src, this.rgb, cv.COLOR_RGBA2RGB);
        cv.cvtColor(this.rgb, this.lab, cv.COLOR_RGB2Lab);
        cv.split(this.lab, this.planes);
        const L = this.planes.get(0);          // header chia sẻ dữ liệu với planes[0]
        this.clahe.apply(L, this.lEq);
        this.lEq.copyTo(L);
        L.delete();
        cv.merge(this.planes, this.lab);
        cv.cvtColor(this.lab, this.rgb, cv.COLOR_Lab2RGB);
        cv.cvtColor(this.rgb, this.src, cv.COLOR_RGB2RGBA);
        lap('pre.clahe');
      }

      // Ảnh đưa vào AI: bản thu nhỏ (nếu 'resize'), khử nhiễu riêng (không ảnh hưởng hiển thị)
      let ai = this.src;
      if (this.ops.has('resize')) {
        cv.resize(this.src, this.small, this.smallSize, 0, 0, cv.INTER_AREA);
        ai = this.small;
        lap('pre.resize');
      }
      if (this.ops.has('blur')) {
        if (ai === this.src) { cv.GaussianBlur(this.src, this.aiBuf, this.ksize, 0, 0, cv.BORDER_DEFAULT); ai = this.aiBuf; }
        else cv.GaussianBlur(ai, ai, this.ksize, 0, 0, cv.BORDER_DEFAULT);
        lap('pre.blur');
      }
      if (inferNow) {
        const r = this.lm.detectForVideo(matToImageData(ai), this.ts());
        this.last = r.landmarks; this.lastCapture = capture;
        inferred = true; hands = r.landmarks.length;
        lap('infer');
      }

      // Ảnh hiển thị: luôn ở độ phân giải đầy đủ
      let disp = this.src;
      if (this.ops.has('edge')) {
        cv.cvtColor(this.src, this.gray, cv.COLOR_RGBA2GRAY);
        cv.Canny(this.gray, this.edges, 60, 140);
        cv.cvtColor(this.edges, this.edgesRGBA, cv.COLOR_GRAY2RGBA);
        cv.add(this.src, this.edgesRGBA, this.disp);
        disp = this.disp;
        lap('pre.edge');
      }
      if (this.cfg.overlay === 'opencv') {
        this.drawCv(disp);
        lap('post.overlay');
      }
      this.setDisplaySize(disp.cols, disp.rows);
      this.dctx.putImageData(matToImageData(disp), 0, 0);
      lap('post.show');
      if (this.cfg.overlay !== 'opencv') {
        this.draw2d(this.dctx, disp.cols, disp.rows);
        lap('post.overlay');
      }
    }
    const renderEnd = now();
    return { d, inferred, hands, aiCapture: this.lastCapture, total: renderEnd - t0, renderEnd };
  }

  drawCv(mat) {
    if (!this.last?.length) return;
    const cv = this.cv, w = mat.cols, h = mat.rows;
    for (const lms of this.last) {
      for (const { start, end } of this.connections) {
        const a = lms[start], b = lms[end];
        cv.line(mat, new cv.Point(a.x * w, a.y * h), new cv.Point(b.x * w, b.y * h), this.cLine, 2);
      }
      for (const p of lms) cv.circle(mat, new cv.Point(p.x * w, p.y * h), 3, this.cPoint, -1);
    }
  }

  draw2d(ctx, w, h) {
    if (!this.last?.length) return;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgb(60,230,90)';
    ctx.fillStyle = 'rgb(255,70,70)';
    for (const lms of this.last) {
      ctx.beginPath();
      for (const { start, end } of this.connections) {
        ctx.moveTo(lms[start].x * w, lms[start].y * h);
        ctx.lineTo(lms[end].x * w, lms[end].y * h);
      }
      ctx.stroke();
      ctx.beginPath();
      for (const p of lms) { ctx.moveTo(p.x * w + 3, p.y * h); ctx.arc(p.x * w, p.y * h, 3, 0, Math.PI * 2); }
      ctx.fill();
    }
  }
}

/** Mat RGBA liên tục -> ImageData KHÔNG copy (view vào heap WASM, dùng ngay). */
function matToImageData(mat) {
  const data = mat.data;
  return new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, mat.cols * mat.rows * 4),
    mat.cols, mat.rows);
}
