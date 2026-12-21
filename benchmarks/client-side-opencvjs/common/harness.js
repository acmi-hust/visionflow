// ============================================================================
// harness.js — KHUNG CHẠY BENCHMARK DÙNG CHUNG (UI + runner).
//
// Mỗi phương án chỉ cần viết 1 "pipeline" theo interface:
//
//   createPipeline(ctx) -> pipeline           ctx = { rec, load, log, stage }
//     pipeline.preload()          tải asset lúc mở trang (đo thời gian load ban đầu)
//     pipeline.prepare(cfg, src)  chuẩn bị cho 1 cấu hình (src = openSource(...))
//     pipeline.start(src)         bắt đầu xử lý: src.onFrame(...) -> rec.beginFrame/endFrame
//     pipeline.stop()             dừng, dọn dẹp
//     pipeline.info?()            {phiên bản, backend...} ghi vào kết quả
//     pipeline.resources?()       resource timing riêng (vd của Worker)
//
// Ghi số liệu bằng ctx.rec (Recorder trong metrics.js) theo đúng tên công đoạn chuẩn.
// URL params: ?device=Pixel6&suite=presets&source=clip.mp4&durationSec=20&autorun=1&upload=1
//             + mọi tham số cấu hình (vd thread=worker&ops=resize,blur)
// ============================================================================
import {
  Recorder, LoadTimeline, SCHEMA_VERSION, now, collectDeviceInfo, collectResources,
  summarizeResources, jsHeapMB, measureTotalMemoryMB, batteryInfo, flattenResult, toCSV,
} from './metrics.js';
import { COMMON_DEFAULTS, buildSuite, estimateSuiteSec, STANDARD_PRESETS } from './presets.js';
import { openSource, listVideos } from './source.js';
import { startLoopback } from './webrtc-loopback.js';

const $ = (sel, el = document) => el.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};
const sleep = (ms, signal) => new Promise((res) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
});
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const COMMON_FIELDS = [
  { key: 'source', label: 'Nguồn', type: 'select', options: ['camera'] },
  { key: 'res', label: 'Độ phân giải (cạnh ngắn)', type: 'select', options: [240, 480, 720] },
  { key: 'numHands', label: 'Số tay', type: 'select', options: [1, 2] },
  { key: 'delegate', label: 'MediaPipe delegate', type: 'select', options: ['GPU', 'CPU'] },
  { key: 'webrtc', label: 'Kèm cuộc gọi WebRTC (loopback)', type: 'bool' },
  { key: 'warmupSec', label: 'Khởi động (s)', type: 'number' },
  { key: 'durationSec', label: 'Đo (s)', type: 'number' },
  { key: 'cooldownSec', label: 'Nghỉ giữa cấu hình (s)', type: 'number' },
];

export async function createHarness(spec) {
  const load = new LoadTimeline();
  load.mark('harness_start');
  const rec = new Recorder();
  const params = new URLSearchParams(location.search);
  const session = `${stamp()}_${spec.option}`;
  const results = [];
  const state = { running: false, abort: null, lastSample: null, ready: false };
  // Cho test tự động đọc trạng thái
  window.__bench = { results, state, session, load, done: false, error: null };

  // ---------------- layout ----------------
  const fields = [...COMMON_FIELDS, ...(spec.optionFields || [])];
  const base = { ...COMMON_DEFAULTS, ...(spec.optionBase || {}) };
  applyParams(base, params, fields);

  const deviceInput = h('input', { id: 'device', placeholder: 'vd: Desktop-i5-UHD620, Redmi-Note-9, iPhone-11',
    value: params.get('device') || localStorage.getItem('bench.device') || '' });
  deviceInput.addEventListener('change', () => localStorage.setItem('bench.device', deviceInput.value.trim()));

  const stage = h('div', { class: 'stage' });
  const statusEl = h('div', { class: 'status' }, 'Đang tải...');
  const liveEl = h('table', { class: 'live' });
  const logEl = h('pre', { class: 'log' });
  const loadEl = h('div', { class: 'load' });
  const resultsEl = h('table', { class: 'results' });
  const form = h('form', { class: 'cfg', onsubmit: (e) => e.preventDefault() });
  const suiteSel = h('select', { id: 'suite' },
    ['single', 'presets', 'sweep', 'full', 'soak'].map((m) => h('option', { value: m }, {
      single: '1 cấu hình (theo form)', presets: '4 mẫu chuẩn (nhẹ/chuẩn/chuẩn 2 tay/nặng)',
      sweep: 'Quét từng yếu tố', full: '3 mẫu + quét', soak: 'Soak 15 phút (nhiệt/RAM)' }[m])));
  suiteSel.value = params.get('suite') || 'presets';
  const estEl = h('span', { class: 'est' });
  const uploadChk = h('input', { type: 'checkbox', id: 'upload' });
  uploadChk.checked = params.get('upload') !== '0';
  const runBtn = h('button', { type: 'button', class: 'primary', disabled: true }, 'Chạy');
  const stopBtn = h('button', { type: 'button', disabled: true }, 'Dừng');
  const dlJson = h('button', { type: 'button', disabled: true }, 'Tải JSONL');
  const dlCsv = h('button', { type: 'button', disabled: true }, 'Tải CSV');

  document.title = `Bench · ${spec.title}`;
  document.body.append(
    h('header', {}, h('h1', {}, spec.title), h('div', { class: 'sub' }, `phiên ${session}`)),
    h('main', {},
      h('section', { class: 'left' }, stage, statusEl, liveEl),
      h('section', { class: 'right' },
        h('label', { class: 'device' }, 'Tên thiết bị (bắt buộc) ', deviceInput),
        form,
        h('div', { class: 'suite' }, h('label', {}, 'Bộ chạy ', suiteSel), estEl),
        h('div', { class: 'btns' }, runBtn, stopBtn,
          h('label', {}, uploadChk, ' gửi kết quả về server')),
        h('div', { class: 'btns' }, dlJson, dlCsv),
        h('h3', {}, 'Thời gian tải ban đầu'), loadEl,
        h('h3', {}, 'Kết quả'), resultsEl,
        h('h3', {}, 'Log'), logEl)),
  );

  const log = (msg, level = 'info') => {
    const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logEl.textContent = `${line}\n${logEl.textContent}`.slice(0, 20000);
    (level === 'error' ? console.error : console.log)(`[bench] ${msg}`);
  };
  const setStatus = (msg) => { statusEl.textContent = msg; };

  // form
  const videos = await listVideos();
  fields[0].options = ['camera', ...videos];
  if (base.source !== 'camera' && !videos.includes(base.source)) {
    log(`Video "${base.source}" không có trong common/videos/ -> dùng camera`, 'error');
    base.source = 'camera';
  }
  for (const f of fields) form.append(fieldEl(f, base[f.key]));
  const readForm = () => {
    const cfg = { ...base };
    for (const f of fields) cfg[f.key] = readField(form, f);
    return cfg;
  };
  const suiteFor = () => buildSuite({ mode: suiteSel.value, base: readForm(),
    optionSweep: spec.optionSweep, extra: spec.extraConfigs });
  const updateEst = () => {
    const s = suiteFor();
    estEl.textContent = ` ${s.length} cấu hình ≈ ${Math.ceil(estimateSuiteSec(s) / 60)} phút`;
  };
  form.addEventListener('change', updateEst);
  suiteSel.addEventListener('change', updateEst);
  updateEst();

  // live panel
  const LIVE = [
    ['fps_source', 'FPS nguồn'], ['fps_video', 'FPS video (hiển thị)'], ['fps_infer', 'FPS AI'],
    ['e2e_p50', 'E2E p50 (ms)'], ['e2e_p95', 'E2E p95 (ms)'], ['dropped', 'Frame bỏ/s'],
    ['busy_main_pct', 'Main bận %'], ['busy_worker_pct', 'Worker bận %'],
    ['mem_js_heap_mb', 'JS heap (MB)'], ['mem_cv_heap_mb', 'OpenCV heap (MB)'],
    ['rtc_send_fps', 'WebRTC gửi fps'], ['rtc_limit_cpu', 'WebRTC bị giới hạn CPU'],
  ];
  rec.onTick((s, measuring) => {
    state.lastSample = s;
    liveEl.replaceChildren(...LIVE.filter(([k]) => s[k] != null).map(([k, label]) =>
      h('tr', {}, h('td', {}, label), h('td', {}, String(s[k])))),
    h('tr', { class: 'muted' }, h('td', {}, 'Trạng thái'), h('td', {}, measuring ? 'ĐANG ĐO' : 'live')));
  });
  rec.addProbe(() => ({ mem_js_heap_mb: jsHeapMB() }));
  // Probe từ bên ngoài trang (tools/run-bench.mjs gắn qua puppeteer exposeFunction):
  // %CPU thật của các tiến trình trình duyệt + % GPU — thứ trang web không tự đo được.
  if (typeof window.__benchHostProbe === 'function') {
    rec.addProbe(async () => { try { return await window.__benchHostProbe(); } catch { return {}; } });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && rec.measuring) {
      rec.event('error', { msg: 'Tab bị ẩn khi đang đo — kết quả cấu hình này không hợp lệ' });
      log('CẢNH BÁO: tab bị ẩn khi đang đo', 'error');
    }
  });

  // ---------------- pipeline + tải ban đầu ----------------
  const device = await collectDeviceInfo();
  let pipeline;
  try {
    pipeline = await spec.createPipeline({ rec, load, log, stage });
    setStatus('Đang tải asset (OpenCV.js / MediaPipe / model)...');
    load.mark('preload_start');
    await pipeline.preload();
    load.mark('ready');
    load.set('ready_ms', load.marks.ready);
  } catch (e) {
    log(`Lỗi tải: ${e.message}`, 'error');
    setStatus(`Lỗi tải: ${e.message}`);
    window.__bench.error = e.message;
    return;
  }
  // Chụp resource NGAY LÚC SẴN SÀNG = bundle tải ban đầu. File tải về sau (vd tạo lại
  // landmarker khi đổi delegate) không được tính vào bundle.
  const initialResources = collectResources();
  const initialBundle = summarizeResources(initialResources);
  const loadSummary = () => ({ ...load.toJSON(), bundle: initialBundle, resources: initialResources,
    workerResources: pipeline.resources?.() || [] });
  renderLoad();
  state.ready = true;
  runBtn.disabled = false;
  setStatus('Sẵn sàng. Nhập tên thiết bị rồi bấm Chạy.');
  log(`Sẵn sàng sau ${load.marks.ready} ms kể từ lúc mở trang`);

  function renderLoad() {
    const L = loadSummary();
    const rows = [['Sẵn sàng (ms từ lúc mở trang)', L.ready_ms]];
    for (const [k, v] of Object.entries(L)) {
      if (k.endsWith('_ms') && k !== 'ready_ms') rows.push([k, v]);
    }
    rows.push(['Tổng tải qua mạng (KB)', L.bundle.transferKB], ['Tổng giải nén (KB)', L.bundle.decodedKB],
      ['Lấy từ cache', L.bundle.allCached ? 'có (lần tải ấm)' : L.bundle.anyCached ? 'một phần' : 'không (lần tải nguội)']);
    loadEl.replaceChildren(h('table', {}, rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, String(b ?? '-'))))));
  }

  // ---------------- chạy ----------------
  async function runSuite() {
    const label = deviceInput.value.trim();
    if (!label) { setStatus('Nhập tên thiết bị trước (vd Redmi-Note-9).'); deviceInput.focus(); return; }
    localStorage.setItem('bench.device', label);
    const configs = suiteFor();
    state.running = true;
    state.abort = new AbortController();
    runBtn.disabled = true; stopBtn.disabled = false;
    let wake = null;
    try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    log(`Bắt đầu bộ "${suiteSel.value}": ${configs.length} cấu hình`);
    // Trong lúc chạy, form hiển thị đúng cấu hình đang đo (để ảnh chụp màn hình khớp số liệu),
    // khoá lại để không sửa nhầm; chạy xong trả lại giá trị người dùng đã chọn.
    const userCfg = readForm();
    const showCfg = (c) => { for (const f of fields) writeField(form, f, c[f.key]); };
    form.inert = true; form.classList.add('running');
    for (let i = 0; i < configs.length && !state.abort.signal.aborted; i++) {
      const cfg = configs[i];
      showCfg(cfg);
      setStatus(`[${i + 1}/${configs.length}] ${cfg.label}`);
      const r = await runOne(cfg, label, state.abort.signal, (msg) => setStatus(`[${i + 1}/${configs.length}] ${cfg.label} — ${msg}`));
      if (!r) continue;
      results.push(r);
      renderResult(r);
      if (uploadChk.checked) await upload(label, [r]);
      dlJson.disabled = dlCsv.disabled = false;
      if (i < configs.length - 1) await sleep((cfg.cooldownSec ?? 3) * 1000, state.abort.signal);
    }
    try { await wake?.release(); } catch {}
    showCfg(userCfg); form.inert = false; form.classList.remove('running');
    state.running = false;
    runBtn.disabled = false; stopBtn.disabled = true;
    setStatus(state.abort.signal.aborted ? 'Đã dừng.' : `Xong ${results.length} kết quả.`);
    window.__bench.done = true;
  }

  async function runOne(cfg, label, signal, status) {
    let source = null, rtc = null, started = false;
    const startedAt = new Date().toISOString();
    try {
      status('mở nguồn');
      source = await openSource(cfg, stage);
      status('chuẩn bị pipeline');
      await pipeline.prepare(cfg, source);
      if (cfg.webrtc) {
        const s = source.captureStream();
        if (s) rtc = await startLoopback({ stream: s, container: stage, rec });
        else rec.event('error', { msg: 'Trình duyệt không hỗ trợ captureStream cho video file -> bỏ WebRTC' });
      }
      pipeline.start(source);
      started = true;
      status(`khởi động ${cfg.warmupSec}s`);
      await sleep(cfg.warmupSec * 1000, signal);
      if (signal.aborted) return null;
      const batStart = await batteryInfo();
      rec.startMeasure();
      const t0 = now();
      // Tổng RAM tab: API chờ tới lần GC kế tiếp (Chrome ép GC sau tối đa ~20 s)
      // -> gọi ngay đầu đợt đo để kết quả về trong lúc đang đo, không kéo dài thời gian chạy.
      const memP = measureTotalMemoryMB(Math.max(20000, cfg.durationSec * 1000 + 5000));
      while (now() - t0 < cfg.durationSec * 1000 && !signal.aborted) {
        const left = Math.ceil(cfg.durationSec - (now() - t0) / 1000);
        status(`đang đo, còn ${left}s`);
        await sleep(Math.min(1000, cfg.durationSec * 1000 - (now() - t0)), signal);
      }
      const summary = rec.stopMeasure();
      if (signal.aborted) return null;
      const memoryTotalMB = await memP;
      const batEnd = await batteryInfo();
      return {
        schema: SCHEMA_VERSION, session, option: spec.option, startedAt,
        device: { label, ...device },
        config: cfg, source: source.info, pipeline: pipeline.info?.() || {},
        load: loadSummary(), summary, memoryTotalMB,
        battery: { start: batStart, end: batEnd },
      };
    } catch (e) {
      log(`Lỗi ở ${cfg.label}: ${e.message}`, 'error');
      if (rec.measuring) rec.stopMeasure();
      return {
        schema: SCHEMA_VERSION, session, option: spec.option, startedAt,
        device: { label, ...device }, config: cfg, source: source?.info,
        pipeline: pipeline.info?.() || {}, load: loadSummary(),
        summary: { events: [{ type: 'error', msg: e.message }] }, error: e.message,
      };
    } finally {
      if (started) { try { await pipeline.stop(); } catch (e) { log(`stop: ${e.message}`, 'error'); } }
      rtc?.stop();
      source?.close();
    }
  }

  const RES_COLS = [
    ['cấu hình', (r) => r.config.label], ['FPS video', (r) => r.summary.fps?.video],
    ['FPS AI', (r) => r.summary.fps?.infer], ['E2E p50/p95', (r) => pair(r.summary.stages?.e2e)],
    ['infer p50', (r) => r.summary.stages?.infer?.p50], ['bỏ %', (r) => r.summary.frames?.droppedPct],
    ['tay %', (r) => (r.summary.handRate == null ? null : Math.round(r.summary.handRate * 100))],
    ['RAM MB', (r) => r.memoryTotalMB ?? r.summary.gauges?.mem_js_heap_mb?.max],
    ['lỗi', (r) => (r.error ? 'LỖI' : (r.summary.events || []).filter((e) => e.type === 'error').length || '')],
  ];
  function renderResult(r) {
    if (!resultsEl.rows.length) resultsEl.append(h('tr', {}, RES_COLS.map(([t]) => h('th', {}, t))));
    resultsEl.append(h('tr', {}, RES_COLS.map(([, f]) => h('td', {}, String(f(r) ?? '-')))));
  }

  async function upload(label, records) {
    try {
      const res = await fetch('/api/results', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: label, session, records }) });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error);
      log(`Đã gửi -> ${j.file}`);
    } catch (e) {
      log(`Gửi kết quả thất bại (${e.message}) — dùng nút Tải JSONL/CSV`, 'error');
    }
  }

  const download = (name, text, type) => {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove();
  };
  dlJson.addEventListener('click', () => download(`${session}.jsonl`,
    results.map((r) => JSON.stringify(r)).join('\n') + '\n', 'application/json'));
  dlCsv.addEventListener('click', () => download(`${session}.csv`,
    toCSV(results.map(flattenResult)), 'text/csv'));
  runBtn.addEventListener('click', () => runSuite().catch((e) => {
    log(e.message, 'error'); window.__bench.error = e.message; window.__bench.done = true;
  }));
  stopBtn.addEventListener('click', () => state.abort?.abort());

  if (params.get('autorun') === '1') runBtn.click();
}

function pair(s) { return s ? `${s.p50}/${s.p95}` : null; }

// ---------------- form helpers ----------------
function fieldEl(f, value) {
  const id = `f_${f.key}`;
  let input;
  if (f.type === 'select') {
    input = h('select', { id, name: f.key }, f.options.map((o) => h('option', { value: String(o) }, String(o))));
    input.value = String(value);
  } else if (f.type === 'multi') {
    input = h('span', { id, class: 'multi' }, f.options.map((o) => h('label', {},
      h('input', { type: 'checkbox', name: f.key, value: o, checked: (value || []).includes(o) }), ` ${o} `)));
  } else if (f.type === 'bool') {
    input = h('input', { id, type: 'checkbox', name: f.key, checked: !!value });
  } else {
    input = h('input', { id, type: 'number', name: f.key, value, min: 0, step: 1 });
  }
  return h('div', { class: 'field', title: f.help || '' }, h('label', { for: id }, f.label), input);
}

function writeField(form, f, value) {
  if (value === undefined) return;
  if (f.type === 'multi') {
    for (const e of form.querySelectorAll(`input[name="${f.key}"]`)) e.checked = (value || []).includes(e.value);
    return;
  }
  const el = form.querySelector(`[name="${f.key}"]`);
  if (!el) return;
  if (f.type === 'bool') el.checked = !!value;
  else el.value = String(value);
}

function readField(form, f) {
  if (f.type === 'multi') return [...form.querySelectorAll(`input[name="${f.key}"]:checked`)].map((e) => e.value);
  const el = form.querySelector(`[name="${f.key}"]`);
  if (f.type === 'bool') return el.checked;
  if (f.type === 'number') return Number(el.value);
  const num = f.options.every((o) => typeof o === 'number');
  return num ? Number(el.value) : el.value;
}

function applyParams(cfg, params, fields) {
  for (const [k, raw] of params) {
    if (!(k in cfg)) continue;
    const f = fields.find((x) => x.key === k);
    const cur = cfg[k];
    if (f?.type === 'multi' || Array.isArray(cur)) cfg[k] = raw ? raw.split(',').filter(Boolean) : [];
    else if (typeof cur === 'number') cfg[k] = Number(raw);
    else if (typeof cur === 'boolean') cfg[k] = raw === '1' || raw === 'true';
    else cfg[k] = raw;
  }
}

export { STANDARD_PRESETS };
