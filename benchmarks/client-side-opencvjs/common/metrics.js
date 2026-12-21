// ============================================================================
// metrics.js — LÕI ĐO DÙNG CHUNG cho cả 3 phương án (client OpenCV.js,
// client Lightweight, server-side). Định nghĩa chỉ số: xem common/METRICS.md.
//
// Chạy được ở: main thread, Web Worker, và Node (chỉ phần hàm thuần như
// stats()/flattenResult() — report.mjs dùng lại).
//
// Quy ước quan trọng:
//  * Mọi mốc thời gian là "epoch ms" = performance.timeOrigin + performance.now()
//    -> main thread và Worker dùng CHUNG một đồng hồ (timeOrigin mỗi context khác
//    nhau nhưng epoch thì so được). Dùng now() / toEpoch() bên dưới.
//  * Tên công đoạn (stage) chuẩn: grab, pre, infer, net, post, transfer
//    + chỉ số tính sẵn: e2e, ai_age. Công đoạn con dùng dấu chấm: "pre.resize".
// ============================================================================

export const SCHEMA_VERSION = 1;

/** Epoch ms, độ phân giải sub-ms, so được giữa main thread và Worker. */
export const now = () => performance.timeOrigin + performance.now();
/** Đổi DOMHighResTimeStamp (của context hiện tại) sang epoch ms. */
export const toEpoch = (t) => performance.timeOrigin + t;

/** Công đoạn chuẩn — mỗi phương án đo những cái áp dụng được cho mình. */
export const STAGES = {
  grab: 'Lấy frame từ nguồn vào bộ nhớ xử lý (drawImage / getImageData / createImageBitmap)',
  pre: 'Tiền xử lý trước AI (OpenCV ops, resize...) — tổng các pre.*',
  infer: 'Thời gian chạy model (detectForVideo / server compute)',
  net: 'Server-side: thời gian mạng = round-trip trừ server compute',
  post: 'Hậu xử lý + vẽ overlay + đưa frame ra canvas',
  transfer: 'Chuyển dữ liệu giữa luồng (postMessage main <-> Worker)',
  e2e: 'Frame được chụp -> frame đó hiển thị xong (render end)',
  ai_age: 'Độ "cũ" của landmark đang hiển thị: render end - lúc chụp frame dùng để suy luận',
};

const STAT_EMPTY = { n: 0, mean: null, p50: null, p95: null, p99: null, max: null };
export const STAT_KEYS = ['n', 'mean', 'p50', 'p95', 'p99', 'max'];

/** Thống kê mô tả. Percentile kiểu nearest-rank. */
export function stats(values) {
  if (!values || !values.length) return { ...STAT_EMPTY };
  const s = Float64Array.from(values).sort();
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  let sum = 0;
  for (const v of s) sum += v;
  return { n: s.length, mean: sum / s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99),
    max: s[s.length - 1] };
}

const round = (v, d = 2) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

// ----------------------------------------------------------------------------
// Recorder: 1 instance / trang. Luôn chạy "cửa sổ live" (cập nhật mỗi giây cho
// bảng hiển thị); chỉ tích luỹ số liệu chính thức giữa startMeasure()/stopMeasure().
// ----------------------------------------------------------------------------
export class Recorder {
  constructor() {
    this.measuring = false;
    this._nextId = 1;
    this._probes = [];
    this._listeners = [];
    this._lastPresented = null;
    this._win = this._newWindow();
    this._resetMeasure();
    this._lt = null;
    this._timer = setInterval(() => this._tick(), 1000);
  }

  // ---- đăng ký ------------------------------------------------------------
  /** fn() -> {tên_gauge: số} ; gọi mỗi giây (vd RAM, WebRTC stats). Có thể async. */
  addProbe(fn) { this._probes.push(fn); return () => this._probes.splice(this._probes.indexOf(fn), 1); }
  /** cb(sample) mỗi giây — dùng cho bảng live. */
  onTick(cb) { this._listeners.push(cb); }

  // ---- vòng đời đo ---------------------------------------------------------
  startMeasure() {
    this._resetMeasure();
    this.measuring = true;
    this._startLongTasks();
  }

  stopMeasure() {
    this.measuring = false;
    this._stopLongTasks();
    return this.summary();
  }

  // ---- sự kiện theo frame --------------------------------------------------
  /**
   * Gọi mỗi khi nguồn (camera/video) có frame mới. presentedFrames lấy từ
   * metadata của requestVideoFrameCallback -> đếm đúng cả frame bị lỡ callback.
   */
  sourceFrame(presentedFrames) {
    let n = 1;
    if (presentedFrames != null) {
      n = this._lastPresented == null ? 1 : Math.max(0, presentedFrames - this._lastPresented);
      this._lastPresented = presentedFrames;
    }
    this._win.source += n;
    if (this.measuring) this.m.counts.source += n;
  }

  /** Bắt đầu xử lý 1 frame. capture = epoch ms lúc frame được chụp. */
  beginFrame(capture, clock = 'unknown') {
    return { id: this._nextId++, capture, clock, start: now(), d: {} };
  }

  /** Cộng dồn thời lượng (ms) công đoạn `name` cho frame. */
  span(frame, name, ms) { frame.d[name] = (frame.d[name] || 0) + ms; }

  /** Đo hàm đồng bộ fn() thành công đoạn `name`. */
  time(frame, name, fn) {
    const t = now();
    try { return fn(); } finally { this.span(frame, name, now() - t); }
  }

  /** Ghi nhận 1 lần suy luận AI hoàn tất. hands = số tay phát hiện được. */
  inference(hands = 0) {
    this._win.infer++;
    if (this.measuring) {
      this.m.counts.infer++;
      if (hands > 0) this.m.counts.inferWithHands++;
    }
  }

  /**
   * Kết thúc frame: frame đã HIỂN THỊ xong.
   * opts.renderEnd: epoch ms (mặc định now()) — Worker gửi về giá trị của nó.
   * opts.aiCapture: epoch lúc chụp của frame dùng để tính landmark đang vẽ.
   */
  endFrame(frame, { renderEnd = now(), aiCapture = null } = {}) {
    const e2e = renderEnd - frame.capture;
    this._win.video++;
    this._win.e2e.push(e2e);
    if (!this.measuring) return;
    const m = this.m;
    m.counts.video++;
    push(m.samples, 'e2e', e2e);
    if (aiCapture != null) push(m.samples, 'ai_age', renderEnd - aiCapture);
    // Công đoạn con "X.y" tự cộng vào công đoạn cha "X" (nếu cha không được ghi trực tiếp).
    const parents = {};
    for (const [k, v] of Object.entries(frame.d)) {
      push(m.samples, k, v);
      const dot = k.indexOf('.');
      if (dot > 0) { const p = k.slice(0, dot); parents[p] = (parents[p] || 0) + v; }
    }
    for (const [p, v] of Object.entries(parents)) if (frame.d[p] == null) push(m.samples, p, v);
    m.clocks[frame.clock] = (m.clocks[frame.clock] || 0) + 1;
  }

  /** Frame bị bỏ chủ động (vd Worker đang bận). */
  drop(n = 1) { this._win.dropped += n; if (this.measuring) this.m.counts.dropExplicit += n; }

  /** Thời gian CPU đồng bộ đã dùng trên 1 luồng ('main' | 'worker' | ...). */
  busy(thread, ms) {
    this._win.busy[thread] = (this._win.busy[thread] || 0) + ms;
    if (this.measuring) this.m.busy[thread] = (this.m.busy[thread] || 0) + ms;
  }

  /** Byte mạng theo kênh: 'ai' (upload frame lên server...), 'rtc' (cuộc gọi), 'load'. */
  bytes(channel, up = 0, down = 0) {
    if (!this.measuring) return;
    const b = (this.m.bytes[channel] ||= { up: 0, down: 0 });
    b.up += up; b.down += down;
  }

  /** Sự kiện rời rạc (lỗi, cảnh báo, thay đổi trạng thái). */
  event(type, detail = {}) {
    const e = { t: round(now() - (this.m?.t0 ?? now()), 0), type, ...detail };
    if (this.measuring && this.m.events.length < 500) this.m.events.push(e);
    return e;
  }

  // ---- nội bộ ---------------------------------------------------------------
  _newWindow() {
    return { t: now(), source: 0, video: 0, infer: 0, dropped: 0, e2e: [], busy: {} };
  }

  _resetMeasure() {
    this.m = {
      t0: now(), samples: {}, series: [], events: [], busy: {}, bytes: {}, clocks: {},
      counts: { source: 0, video: 0, infer: 0, inferWithHands: 0, dropExplicit: 0 },
      longTaskMs: 0, longTasks: 0, gauges: {},
    };
  }

  async _tick() {
    const w = this._win;
    this._win = this._newWindow();
    const dt = (now() - w.t) / 1000 || 1;
    const sample = {
      t: round((now() - this.m.t0) / 1000, 1),
      fps_source: round(w.source / dt, 1), fps_video: round(w.video / dt, 1),
      fps_infer: round(w.infer / dt, 1),
      // frame nguồn không được hiển thị (gồm cả bỏ chủ động lẫn bị lỡ do luồng bận)
      dropped: Math.max(0, w.source - w.video),
      e2e_p50: round(stats(w.e2e).p50, 1), e2e_p95: round(stats(w.e2e).p95, 1),
    };
    for (const [th, ms] of Object.entries(w.busy)) sample[`busy_${th}_pct`] = round((ms / (dt * 1000)) * 100, 1);
    for (const p of this._probes) {
      try {
        const g = await p();
        for (const [k, v] of Object.entries(g || {})) {
          if (typeof v === 'number' && Number.isFinite(v)) sample[k] = round(v, 2);
        }
      } catch {}
    }
    if (this.measuring) {
      this.m.series.push(sample);
      for (const [k, v] of Object.entries(sample)) {
        if (k === 't' || k.startsWith('fps_') || k.startsWith('e2e_') || k === 'dropped' || k.startsWith('busy_')) continue;
        push(this.m.gauges, k, v);
      }
    }
    for (const cb of this._listeners) { try { cb(sample, this.measuring); } catch {} }
  }

  _startLongTasks() {
    if (typeof PerformanceObserver === 'undefined' ||
        !PerformanceObserver.supportedEntryTypes?.includes('longtask')) return;
    this._lt = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { this.m.longTaskMs += e.duration; this.m.longTasks++; }
    });
    this._lt.observe({ type: 'longtask', buffered: false });
  }

  _stopLongTasks() { this._lt?.disconnect(); this._lt = null; }

  /** Tổng hợp số liệu đợt đo hiện tại. */
  summary() {
    const m = this.m;
    const dur = (now() - m.t0) / 1000;
    const rate = (n) => round(n / dur, 2);
    const stages = {};
    for (const [k, arr] of Object.entries(m.samples)) {
      const s = stats(arr);
      stages[k] = Object.fromEntries(Object.entries(s).map(([a, b]) => [a, a === 'n' ? b : round(b, 2)]));
    }
    const seriesStat = (key) => {
      const v = m.series.map((s) => s[key]).filter((x) => x != null);
      if (!v.length) return null;
      const s = stats(v);
      return { min: round(Math.min(...v), 1), p05: round(v.slice().sort((a, b) => a - b)[Math.floor(v.length * 0.05)], 1),
        mean: round(s.mean, 1), max: round(s.max, 1) };
    };
    const gauges = {};
    for (const [k, arr] of Object.entries(m.gauges)) {
      gauges[k] = { mean: round(arr.reduce((a, b) => a + b, 0) / arr.length, 2),
        max: round(Math.max(...arr), 2), last: round(arr[arr.length - 1], 2) };
    }
    const bw = {};
    for (const [ch, b] of Object.entries(m.bytes)) {
      bw[ch] = { up_KBps: round(b.up / 1024 / dur, 1), down_KBps: round(b.down / 1024 / dur, 1) };
    }
    const c = m.counts;
    return {
      durationSec: round(dur, 1),
      fps: { source: rate(c.source), video: rate(c.video), infer: rate(c.infer) },
      fpsSeries: { video: seriesStat('fps_video'), infer: seriesStat('fps_infer') },
      frames: { ...c, dropped: Math.max(0, c.source - c.video),
        droppedPct: c.source ? round((Math.max(0, c.source - c.video) / c.source) * 100, 1) : null },
      handRate: c.infer ? round(c.inferWithHands / c.infer, 3) : null,
      stages,
      busyPct: Object.fromEntries(Object.entries(m.busy).map(([k, v]) => [k, round((v / (dur * 1000)) * 100, 1)])),
      longTaskPct: this._ltSupported() ? round((m.longTaskMs / (dur * 1000)) * 100, 1) : null,
      longTasks: this._ltSupported() ? m.longTasks : null,
      bandwidth: bw,
      gauges,
      captureClock: m.clocks,
      series: m.series,
      events: m.events,
    };
  }

  _ltSupported() {
    return typeof PerformanceObserver !== 'undefined' &&
      !!PerformanceObserver.supportedEntryTypes?.includes('longtask');
  }
}

function push(obj, k, v) { (obj[k] ||= []).push(v); }

// ----------------------------------------------------------------------------
// Load timeline: thời gian tải ban đầu (ms tính từ lúc mở trang) + kích thước file
// ----------------------------------------------------------------------------
export class LoadTimeline {
  constructor() { this.marks = {}; this.values = {}; }
  /** Ghi mốc (epoch ms, mặc định now()). Worker gửi epoch về rồi gọi mark(name, epoch). */
  mark(name, epoch = now()) { this.marks[name] = round(epoch - performance.timeOrigin, 1); }
  set(name, value) { this.values[name] = typeof value === 'number' ? round(value, 1) : value; }
  toJSON() { return { sinceNavMs: this.marks, ...this.values }; }
}

/**
 * Kích thước & thời gian tải từ Resource Timing. Gọi ở main thread và (riêng)
 * trong Worker — Worker có performance timeline riêng.
 * cached = true khi lấy từ cache (transferSize 0 nhưng có body).
 * Lưu ý Safari có thể trả transferSize = 0 -> xem encoded/decoded.
 */
export function collectResources(filter = /\/vendor\//) {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) return [];
  return performance.getEntriesByType('resource')
    .filter((e) => filter.test(e.name))
    .map((e) => ({
      file: new URL(e.name).pathname,
      transferKB: round(e.transferSize / 1024, 1),
      encodedKB: round(e.encodedBodySize / 1024, 1),
      decodedKB: round(e.decodedBodySize / 1024, 1),
      durationMs: round(e.duration, 1),
      cached: e.transferSize === 0 && e.decodedBodySize > 0,
    }));
}

/** Tổng hợp bundle: tổng KB tải qua mạng / giải nén, có lấy từ cache không. */
export function summarizeResources(list) {
  const sum = (k) => round(list.reduce((a, r) => a + (r[k] || 0), 0), 1);
  return { files: list.length, transferKB: sum('transferKB'), decodedKB: sum('decodedKB'),
    allCached: list.length > 0 && list.every((r) => r.cached),
    anyCached: list.some((r) => r.cached) };
}

// ----------------------------------------------------------------------------
// Bộ nhớ
// ----------------------------------------------------------------------------
/** RAM JS heap (Chrome only). */
export function jsHeapMB() {
  const m = typeof performance !== 'undefined' && performance.memory;
  return m ? m.usedJSHeapSize / 1048576 : null;
}

/**
 * Tổng RAM của trang (JS + WASM + Worker + DOM) — Chrome, cần cross-origin
 * isolation (server đã bật COOP/COEP). Có thể mất vài giây (đợi GC) -> có timeout.
 */
export async function measureTotalMemoryMB(timeoutMs = 20000) {
  if (typeof performance === 'undefined' || !performance.measureUserAgentSpecificMemory ||
      !globalThis.crossOriginIsolated) return null;
  try {
    const r = await Promise.race([
      performance.measureUserAgentSpecificMemory(),
      new Promise((res) => setTimeout(() => res(null), timeoutMs)),
    ]);
    return r ? round(r.bytes / 1048576, 1) : null;
  } catch { return null; }
}

// ----------------------------------------------------------------------------
// Thông tin thiết bị — tự gắn vào mọi kết quả
// ----------------------------------------------------------------------------
export async function collectDeviceInfo() {
  const n = navigator;
  const info = {
    userAgent: n.userAgent,
    platform: n.platform,
    hardwareConcurrency: n.hardwareConcurrency ?? null,
    deviceMemoryGB: n.deviceMemory ?? null,
    screen: typeof screen !== 'undefined' ? `${screen.width}x${screen.height}@${devicePixelRatio}` : null,
    crossOriginIsolated: !!globalThis.crossOriginIsolated,
    secureContext: !!globalThis.isSecureContext,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    rvfc: typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
    webgl2: null, gpu: null,
  };
  try {
    const hi = await n.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion', 'fullVersionList']);
    if (hi) {
      info.model = hi.model || null;
      info.platformVersion = hi.platformVersion || null;
      info.browsers = (hi.fullVersionList || []).map((b) => `${b.brand} ${b.version}`).join(', ');
    }
  } catch {}
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    info.webgl2 = !!c.getContext && gl instanceof (globalThis.WebGL2RenderingContext || Object);
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    info.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) ?? null;
  } catch {}
  info.browser = guessBrowser(n.userAgent);
  return info;
}

function guessBrowser(ua) {
  const pick = (re, name) => { const m = re.exec(ua); return m ? `${name} ${m[1]}` : null; };
  return pick(/EdgA?\/([\d.]+)/, 'Edge') || pick(/SamsungBrowser\/([\d.]+)/, 'Samsung Internet') ||
    pick(/CriOS\/([\d.]+)/, 'Chrome iOS') || pick(/Chrome\/([\d.]+)/, 'Chrome') ||
    pick(/Firefox\/([\d.]+)/, 'Firefox') || pick(/Version\/([\d.]+).*Safari/, 'Safari') || 'unknown';
}

export async function batteryInfo() {
  try {
    const b = await navigator.getBattery?.();
    return b ? { level: round(b.level * 100, 0), charging: b.charging } : null;
  } catch { return null; }
}

// ----------------------------------------------------------------------------
// Xuất kết quả: CSV phẳng, cột cố định trước -> 3 phương án ghép được
// ----------------------------------------------------------------------------
const CORE_COLUMNS = [
  'session', 'option', 'device_label', 'device_model', 'browser', 'run_label', 'group',
  'source', 'res', 'proc_size', 'num_hands', 'delegate', 'webrtc', 'duration_s',
  'fps_source', 'fps_video', 'fps_infer', 'fps_video_min', 'fps_infer_min',
  'dropped_pct', 'hand_rate',
  'e2e_p50', 'e2e_p95', 'e2e_p99', 'ai_age_p50', 'ai_age_p95',
  'grab_p50', 'pre_p50', 'infer_p50', 'infer_p95', 'net_p50', 'post_p50', 'transfer_p50',
  'busy_main_pct', 'busy_worker_pct', 'longtask_pct',
  'mem_js_heap_mb_max', 'mem_total_mb', 'bw_ai_up_KBps', 'bw_ai_down_KBps',
  'bw_rtc_up_KBps', 'bw_rtc_down_KBps',
  'load_total_ms', 'load_transfer_KB', 'load_decoded_KB', 'load_cached',
  'battery_drop_pct', 'errors',
];

/** 1 kết quả -> 1 dòng CSV (object). Cột ngoài CORE thêm vào sau, theo tên. */
export function flattenResult(r) {
  const s = r.summary || {};
  const st = (k, q) => s.stages?.[k]?.[q] ?? null;
  const g = (k) => s.gauges?.[k]?.max ?? null;
  const row = {
    session: r.session, option: r.option, device_label: r.device?.label,
    device_model: r.device?.model || '', browser: r.device?.browser,
    run_label: r.config?.label, group: r.config?.group,
    source: r.config?.source, res: r.config?.res, proc_size: r.source?.procSize,
    num_hands: r.config?.numHands, delegate: r.config?.delegate, webrtc: r.config?.webrtc,
    duration_s: s.durationSec,
    fps_source: s.fps?.source, fps_video: s.fps?.video, fps_infer: s.fps?.infer,
    fps_video_min: s.fpsSeries?.video?.min, fps_infer_min: s.fpsSeries?.infer?.min,
    dropped_pct: s.frames?.droppedPct, hand_rate: s.handRate,
    e2e_p50: st('e2e', 'p50'), e2e_p95: st('e2e', 'p95'), e2e_p99: st('e2e', 'p99'),
    ai_age_p50: st('ai_age', 'p50'), ai_age_p95: st('ai_age', 'p95'),
    grab_p50: st('grab', 'p50'), pre_p50: st('pre', 'p50'), infer_p50: st('infer', 'p50'),
    infer_p95: st('infer', 'p95'), net_p50: st('net', 'p50'), post_p50: st('post', 'p50'),
    transfer_p50: st('transfer', 'p50'),
    busy_main_pct: s.busyPct?.main, busy_worker_pct: s.busyPct?.worker, longtask_pct: s.longTaskPct,
    mem_js_heap_mb_max: g('mem_js_heap_mb'), mem_total_mb: r.memoryTotalMB,
    bw_ai_up_KBps: s.bandwidth?.ai?.up_KBps, bw_ai_down_KBps: s.bandwidth?.ai?.down_KBps,
    bw_rtc_up_KBps: s.bandwidth?.rtc?.up_KBps, bw_rtc_down_KBps: s.bandwidth?.rtc?.down_KBps,
    load_total_ms: r.load?.ready_ms, load_transfer_KB: r.load?.bundle?.transferKB,
    load_decoded_KB: r.load?.bundle?.decodedKB, load_cached: r.load?.bundle?.allCached,
    battery_drop_pct: r.battery?.start && r.battery?.end
      ? r.battery.start.level - r.battery.end.level : null,
    errors: (s.events || []).filter((e) => e.type === 'error').length,
  };
  // tham số riêng của từng phương án
  for (const [k, v] of Object.entries(r.config || {})) {
    if (['label', 'group', 'source', 'res', 'numHands', 'delegate', 'webrtc', 'fps',
         'durationSec', 'warmupSec', 'cooldownSec', 'soakSec'].includes(k)) continue;
    row[`cfg_${k}`] = Array.isArray(v) ? v.join('+') || 'none' : v;
  }
  // mọi công đoạn con (pre.resize...) + gauge
  for (const [k, v] of Object.entries(s.stages || {})) {
    if (k.includes('.')) row[`${k.replace('.', '_')}_p50`] = v.p50;
  }
  for (const [k, v] of Object.entries(s.gauges || {})) {
    if (k === 'mem_js_heap_mb') continue;
    row[`${k}_mean`] = v.mean;
    row[`${k}_max`] = v.max;
  }
  return row;
}

export function toCSV(rows) {
  const cols = [...CORE_COLUMNS];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}
