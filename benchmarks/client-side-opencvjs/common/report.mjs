#!/usr/bin/env node
// ============================================================================
// report.mjs — DÙNG CHUNG: gom results/**/*.jsonl -> báo cáo kỹ thuật Markdown
// theo bảng của issue + phụ lục đầy đủ + CSV gộp. Đọc được kết quả của cả 3 phương án.
//
//   node common/report.mjs                      # mọi phương án, mọi thiết bị thật
//   node common/report.mjs --option client-opencvjs --out results/REPORT.md
//   node common/report.mjs --include-simulated  # thêm cả profile giả lập (thư mục *-gia-lap)
//
// Thông tin thiết bị và số đo bằng công cụ ngoài: results/<thiết-bị>/manual.json
//   { "name": "iPhone XS Max", "hardware": "A12, 4 GB", "os": "iOS 18.4 · Safari 18.4",
//     "method": "Thủ công, camera trước", "cpu": "38% (Task Manager)", "gpu": "N/A", "notes": "..." }
// Phần mô tả tĩnh của từng phương án: <phương-án>/REPORT_INTRO.md
//   (phần sau dòng "<!-- limitations -->" được đưa vào mục Hạn chế).
// Báo cáo chỉ ghi số liệu, không chấm đạt/không đạt (nhóm chưa chốt ngưỡng).
// ============================================================================
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flattenResult, toCSV } from './metrics.js';
import { PRESET_LABELS, STANDARD_PRESETS } from './presets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const RESULTS = path.resolve(opt('--results', path.join(ROOT, 'results')));
const OPTION = opt('--option', null);
const OUT = path.resolve(opt('--out', path.join(RESULTS, 'REPORT.md')));
const INCLUDE_SMOKE = args.includes('--include-smoke');
const INCLUDE_SIM = args.includes('--include-simulated');
const NO_SCREENS = args.includes('--no-screens');   // bỏ Phụ lục B (bản đưa lên repo không kèm ảnh)
const NO_CSV = args.includes('--no-csv');
const NAV = args.includes('--nav');   // bản README trên repo: thêm dòng dẫn tới hướng dẫn chạy và tài liệu
const PRIMARY_ARG = opt('--primary', null);
const SIMULATED = /gia-lap|simulated/i;

async function readAll() {
  const out = [];
  let devices = [];
  try { devices = await readdir(RESULTS); } catch { return { records: [], manual: {} }; }
  const manual = {};
  for (const d of devices) {
    if (!INCLUDE_SMOKE && (d.startsWith('_') || d.startsWith('.'))) continue;
    if (!INCLUDE_SIM && SIMULATED.test(d)) continue;
    const dir = path.join(RESULTS, d);
    if (!(await stat(dir)).isDirectory()) continue;
    for (const f of await readdir(dir)) {
      const p = path.join(dir, f);
      if (f === 'manual.json') { try { manual[d] = JSON.parse(await readFile(p, 'utf8')); } catch {} continue; }
      if (!f.endsWith('.jsonl')) continue;
      for (const line of (await readFile(p, 'utf8')).split('\n')) {
        if (!line.trim()) continue;
        try { out.push({ ...JSON.parse(line), _deviceDir: d }); } catch {}
      }
    }
  }
  return { records: OPTION ? out.filter((r) => r.option === OPTION) : out, manual };
}

const f1 = (v, d = 1) => (v == null || Number.isNaN(v) ? '–' : Number(v).toFixed(d));
const pct = (v) => (v == null ? '–' : `${f1(v, 0)}%`);

/** Lấy kết quả mới nhất cho (thiết bị, nhãn cấu hình, nguồn). */
function latest(records, device, label, source) {
  return records.filter((r) => r._deviceDir === device && r.config?.label === label && !r.error &&
    (source == null || r.config?.source === source))
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0];
}
/** Như latest(); thiết bị không có lượt đo bằng nguồn chính thì lấy lượt camera. */
function latestOrCamera(records, device, label, source) {
  return latest(records, device, label, source) || (source !== 'camera' && latest(records, device, label, 'camera')) || null;
}

function loadCell(r, all) {
  // Ưu tiên lần tải nguội (không lấy từ cache) của thiết bị đó
  const same = all.filter((x) => x._deviceDir === r._deviceDir && x.load);
  const cold = same.find((x) => x.load.bundle && !x.load.bundle.anyCached) || r;
  const L = cold.load || {};
  const b = L.bundle || {};
  const state = b.anyCached ? (b.allCached ? 'có cache' : 'cache một phần') : 'không cache';
  return `${f1(L.ready_ms, 0)} ms (${state})` +
    `<br>tải ${f1(b.transferKB / 1024, 1)} MB, giải nén ${f1(b.decodedKB / 1024, 1)} MB` +
    (L.opencv_ms != null ? `<br>OpenCV ${f1(L.opencv_ms, 0)} ms · MediaPipe ${f1(L.mediapipe_ms, 0)} ms · suy luận đầu tiên ${f1(L.first_infer_ms, 0)} ms` : '');
}

function cpuCell(r, manual) {
  const s = r.summary;
  const parts = [];
  if (s.busyPct?.main != null) parts.push(`main thread bận ${pct(s.busyPct.main)}`);
  if (s.busyPct?.worker != null) parts.push(`worker bận ${pct(s.busyPct.worker)}`);
  if (s.longTaskPct != null) parts.push(`long task ${pct(s.longTaskPct)}`);
  const g = s.gauges || {};
  if (g.cpu_chrome_pct) {
    const n = r.device?.hardwareConcurrency;
    parts.push(`CPU Chrome ${f1(g.cpu_chrome_pct.mean, 0)}% (100% = 1 luồng; ${f1(g.cpu_chrome_norm_pct?.mean)}% của ${n || '?'} luồng)`);
  }
  const m = manual[r._deviceDir];
  if (m?.cpu) parts.push(`CPU: ${m.cpu}`);
  if (g.gpu_util_pct) parts.push(`GPU ${f1(g.gpu_util_pct.mean, 0)}%, max ${f1(g.gpu_util_pct.max, 0)}% (nvidia-smi)`);
  else parts.push(`GPU: ${m?.gpu || 'không đo'}`);
  return parts.join('<br>');
}

function memCell(r) {
  const g = r.summary.gauges || {};
  const parts = [];
  parts.push(r.memoryTotalMB != null ? `toàn tab ${f1(r.memoryTotalMB, 0)} MB` : 'toàn tab: không có API');
  if (g.mem_js_heap_mb) parts.push(`JS heap max ${f1(g.mem_js_heap_mb.max, 0)} MB`);
  if (g.mem_cv_heap_mb) parts.push(`OpenCV heap ${f1(g.mem_cv_heap_mb.max, 0)} MB`);
  return parts.join('<br>');
}

function bwCell(r) {
  const b = r.summary.bandwidth || {};
  const parts = [b.ai ? `AI ↑${f1(b.ai.up_KBps)} ↓${f1(b.ai.down_KBps)} KB/s` : 'AI: 0 (xử lý cục bộ)'];
  if (b.rtc) parts.push(`WebRTC ↑${f1(b.rtc.up_KBps)} ↓${f1(b.rtc.down_KBps)} KB/s`);
  return parts.join('<br>');
}

function autoNotes(r) {
  const s = r.summary, n = [];
  const st = s.stages || {};
  const top = Object.entries(st).filter(([k]) => !k.includes('.') && !['e2e', 'ai_age'].includes(k))
    .sort((a, b) => (b[1].p50 || 0) - (a[1].p50 || 0))[0];
  if (top) n.push(`bước lâu nhất: ${top[0]} ${f1(top[1].p50)} ms`);
  if (s.frames?.droppedPct > 20) n.push(`frame bị bỏ ${pct(s.frames.droppedPct)}`);
  if (s.handRate != null && s.handRate < 0.5) n.push(`phát hiện tay ${pct(s.handRate * 100)} số lần suy luận`);
  const errs = (s.events || []).filter((e) => e.type === 'error');
  if (errs.length) n.push(`${errs.length} lỗi: ${errs[0].msg}`);
  if (r.source?.upscaleCapped) n.push(`nguồn nhỏ hơn ${r.config.res}p`);
  return n.join('; ');
}

/** grab / pre / infer / post (+ transfer khi Worker). "pre + infer" đối chiếu được với "Server total"
 *  (decode + preprocess + inference) của phương án server-side. */
function breakdownCell(r) {
  const st = r.summary.stages || {};
  const v = (k) => st[k]?.p50;
  const parts = ['grab', 'pre', 'infer', 'post', 'transfer'].filter((k) => v(k) != null).map((k) => `${k} ${f1(v(k))}`);
  if (!parts.length) return '–';
  const pi = (v('pre') || 0) + (v('infer') || 0);
  return `${parts.join(' · ')}<br>pre + infer: ${f1(pi)}`;
}

const devName = (manual, d) => manual[d]?.name || d;
const colHead = (manual, d, r, source) => `${devName(manual, d)}<br><sub>${r?.source?.procSize || ''}${r && r.config.source !== source ? ' · camera' : ''}</sub>`;

function mainTable(records, manual, devices, label, source) {
  const rows = devices.map((d) => latestOrCamera(records, d, label, source));
  if (!rows.some(Boolean)) return null;
  const cell = (fn) => rows.map((r) => (r ? fn(r) : '–'));
  const lines = [
    ['Video FPS: trung bình (min theo giây)', cell((r) => `${f1(r.summary.fps.video)} (${f1(r.summary.fpsSeries?.video?.min)})`)],
    ['AI inference FPS: trung bình (min theo giây)', cell((r) => `${f1(r.summary.fps.infer)} (${f1(r.summary.fpsSeries?.infer?.min)})`)],
    ['Độ trễ end-to-end p50 / p95 (ms)', cell((r) => { const e = r.summary.stages?.e2e; return e ? `${f1(e.p50, 0)} / ${f1(e.p95, 0)}` : '–'; })],
    ['Thời gian xử lý mỗi frame, p50 (ms)', cell(breakdownCell)],
    ['CPU / GPU', cell((r) => cpuCell(r, manual))],
    ['Bộ nhớ', cell(memCell)],
    ['Băng thông mạng', cell(bwCell)],
    ['Tải ban đầu / dung lượng', cell((r) => loadCell(r, records))],
    ['Ghi chú', cell((r) => [manual[r._deviceDir]?.notes, autoNotes(r)].filter(Boolean).join('; ') || '–')],
  ];
  const head = devices.map((d, i) => colHead(manual, d, rows[i], source));
  return [`| Chỉ số | ${head.join(' | ')} |`, `|---|${devices.map(() => '---').join('|')}|`,
    ...lines.map(([k, v]) => `| ${k} | ${v.join(' | ')} |`)].join('\n');
}

function shortGpu(g) {
  if (!g) return '';
  // "ANGLE (Vendor, Renderer, API)" -> "Renderer" rút gọn
  const inner = /^ANGLE \((.*)\)$/.exec(g)?.[1];
  let r = inner ? inner.split(', ')[1] || inner : g;
  r = r.replace(/\/PCIe.*$/, '').replace(/\(R\)|\(TM\)/g, '').replace(/\s*\([^)]*\)/g, '').trim();
  if (/^Mesa Intel/.test(r)) r = 'Intel iGPU';
  if (/SwiftShader/.test(g)) r = 'SwiftShader (không GPU)';
  return r.slice(0, 48);
}

/** Bảng thiết bị: mỗi thiết bị một dòng. */
function deviceTable(records, manual, devices) {
  const lines = devices.map((d) => {
    const rs = records.filter((r) => r._deviceDir === d);
    const r = rs[0], m = manual[d] || {};
    const srcs = [...new Set(rs.map((x) => x.config?.source))].map((s) => (s === 'camera' ? 'camera' : 'video mẫu'));
    return `| ${devName(manual, d)} | ${m.hardware || '–'} | ${m.os || r.device?.browser || '–'} | ${shortGpu(r.device?.gpu)} | ` +
      `${m.method || (srcs.includes('camera') ? 'thủ công' : '–')} | ${rs.length} |`;
  });
  return ['| Thiết bị | Phần cứng | Hệ điều hành · trình duyệt | GPU (WebGL) | Cách chạy | Số lượt đo |',
    '|---|---|---|---|---|---|', ...lines].join('\n');
}

function presetTable() {
  return ['| Cấu hình | Độ phân giải xử lý (cạnh ngắn) | Số tay tối đa |', '|---|---|---|',
    ...Object.entries(STANDARD_PRESETS).map(([k, p]) => `| \`${k}\` | ${p.res}p | ${p.numHands} |`)].join('\n');
}

/** Bảng gọn: mỗi (video × preset) một dòng, mỗi thiết bị một cột. */
function clipTable(records, manual, devices, sources) {
  const head = devices.map((d) => devName(manual, d));
  const lines = [];
  for (const src of sources) {
    for (const label of Object.keys(STANDARD_PRESETS).map((k) => `preset:${k}`)) {
      const cells = devices.map((d) => {
        const r = latest(records, d, label, src);
        if (!r) return '–';
        const s = r.summary;
        return `${f1(s.fps.video)} / ${f1(s.fps.infer)} · ${f1(s.stages?.e2e?.p95, 0)} ms · ${s.handRate == null ? '–' : f1(s.handRate * 100, 0) + '%'}`;
      });
      if (cells.every((c) => c === '–')) continue;
      lines.push(`| ${src} | ${label.replace('preset:', '')} | ${cells.join(' | ')} |`);
    }
  }
  if (!lines.length) return null;
  return [`| Nguồn | Cấu hình | ${head.join(' | ')} |`, `|---|---|${devices.map(() => '---').join('|')}|`, ...lines].join('\n');
}

// Các bước con do pipeline ghi (lap trong processor.js), theo thứ tự thực thi trong 1 frame.
const STEPS = [
  ['grab.draw', 'Lấy frame (drawImage, getImageData → Mat)', 'đầy đủ'],
  ['grab.bitmap', 'Tạo ImageBitmap gửi sang Worker', 'đầy đủ'],
  ['transfer', 'Chuyển frame main → Worker', '–'],
  ['pre.gray', 'Chuyển xám', 'đầy đủ'],
  ['pre.clahe', 'CLAHE (RGBA → Lab, cân bằng kênh L, Lab → RGBA)', 'đầy đủ'],
  ['pre.resize', 'Resize cho đầu vào AI', 'đầy đủ → ½'],
  ['pre.blur', 'Gaussian blur', '½'],
  ['infer', 'MediaPipe HandLandmarker (gồm Mat → ImageData)', '½'],
  ['pre.edge', 'Canny, cộng biên lên ảnh hiển thị', 'đầy đủ'],
  ['post.overlay', 'Vẽ khung xương', 'đầy đủ'],
  ['post.show', 'putImageData ra canvas hiển thị', 'đầy đủ'],
];

/** Phân rã: ms p50 từng bước + tỉ trọng trên tổng các bước, cùng 1 preset, mỗi thiết bị 1 cột. */
function stepTable(records, manual, devices, label, source) {
  const rows = devices.map((d) => latestOrCamera(records, d, label, source));
  const cols = devices.filter((_, i) => rows[i]);
  const rs = rows.filter(Boolean);
  if (!rs.length) return null;
  const v = (r, k) => r.summary.stages?.[k]?.p50;
  const total = rs.map((r) => STEPS.reduce((s, [k]) => s + (v(r, k) || 0), 0));
  const used = STEPS.filter(([k]) => rs.some((r) => v(r, k) != null));
  const lines = used.map(([k, desc, res]) => `| ${desc} <sub>\`${k}\`</sub> | ${res} | ` +
    rs.map((r, i) => (v(r, k) == null ? '–' : `${f1(v(r, k))} <sub>(${f1(100 * v(r, k) / total[i], 0)}%)</sub>`)).join(' | ') + ' |');
  lines.push(`| **Tổng** | | ${total.map((t) => `**${f1(t)}**`).join(' | ')} |`);
  lines.push(`| FPS tối đa theo thời gian xử lý (1000 / tổng) | | ${total.map((t) => f1(1000 / t)).join(' | ')} |`);
  lines.push(`| Video FPS đo được | | ${rs.map((r) => f1(r.summary.fps.video)).join(' | ')} |`);
  const head = cols.map((d, i) => colHead(manual, d, rs[i], source));
  return [`| Bước | Ảnh | ${head.join(' | ')} |`, `|---|---|${cols.map(() => '---').join('|')}|`, ...lines].join('\n');
}

/** Bật riêng từng thao tác (bộ quét, 480p 1 tay) -> FPS và ms của chính thao tác đó. */
const ISO = [
  ['extra:baseline-khong-opencv', 'Không dùng OpenCV (MediaPipe + Canvas 2D)', null],
  ['sweep:ops=none', 'OpenCV, không lọc (chỉ lấy và hiển thị frame)', null],
  ['sweep:ops=gray', 'Chỉ chuyển xám', 'pre.gray'],
  ['sweep:ops=resize', 'Chỉ resize', 'pre.resize'],
  ['sweep:ops=blur', 'Chỉ blur', 'pre.blur'],
  ['sweep:ops=edge', 'Chỉ Canny', 'pre.edge'],
  ['sweep:ops=clahe', 'Chỉ CLAHE', 'pre.clahe'],
  ['sweep:base', 'Đầy đủ (resize + CLAHE + blur + Canny)', null],
];
function isolatedTable(records, manual, devices, source) {
  const ds = devices.filter((d) => ISO.some(([l]) => latest(records, d, l, source)));
  if (!ds.length) return null;
  const lines = ISO.map(([l, desc, k]) => `| ${desc} <sub>\`${l}\`</sub> | ` + ds.map((d) => {
    const r = latest(records, d, l, source);
    if (!r) return '–';
    const st = r.summary.stages || {};
    return `${f1(r.summary.fps.video)} · ${k ? f1(st[k]?.p50) : (st.pre ? `pre ${f1(st.pre.p50)}` : '–')} · ${f1(st.infer?.p50)}`;
  }).join(' | ') + ' |');
  return [`| Cấu hình | ${ds.map((d) => devName(manual, d)).join(' | ')} |`, `|---|${ds.map(() => '---').join('|')}|`, ...lines].join('\n');
}

function appendix(records, device) {
  const rs = records.filter((r) => r._deviceDir === device && r.config?.group !== 'soak')
    .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  if (!rs.length) return '';
  const cols = ['cấu hình', 'nguồn', 'ảnh xử lý', 'Video FPS', 'AI FPS', 'E2E p50/p95', 'grab', 'pre', 'infer', 'post', 'transfer',
    'main %', 'worker %', 'CPU %', 'RAM tab (MB)', 'bỏ frame %', 'có tay %'];
  const st = (r, k) => f1(r.summary.stages?.[k]?.p50);
  const lines = rs.map((r) => r.error ? `| ${r.config.label} | LỖI: ${r.error} |${' |'.repeat(cols.length - 2)}` : [
    r.config.label, r.config.source, r.source?.procSize, f1(r.summary.fps.video), f1(r.summary.fps.infer),
    `${f1(r.summary.stages?.e2e?.p50, 0)}/${f1(r.summary.stages?.e2e?.p95, 0)}`,
    st(r, 'grab'), st(r, 'pre'), st(r, 'infer'), st(r, 'post'), st(r, 'transfer'),
    f1(r.summary.busyPct?.main, 0), f1(r.summary.busyPct?.worker, 0),
    f1(r.summary.gauges?.cpu_chrome_pct?.mean, 0), f1(r.memoryTotalMB, 0),
    f1(r.summary.frames?.droppedPct, 0), r.summary.handRate == null ? '–' : f1(r.summary.handRate * 100, 0),
  ].join(' | ').replace(/^/, '| ').concat(' |'));
  return [`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...lines].join('\n');
}

function soak(records, manual, device) {
  const r = records.filter((x) => x._deviceDir === device && x.config?.group === 'soak' && !x.error).pop();
  if (!r?.summary?.series?.length) return '';
  const s = r.summary.series;
  const win = (a) => {
    const avg = (k) => { const v = a.map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null; };
    return { fv: avg('fps_video'), fi: avg('fps_infer'), e2e: avg('e2e_p50'), mem: avg('mem_js_heap_mb') };
  };
  const a = win(s.slice(0, 60)), b = win(s.slice(-60));
  return `| ${devName(manual, device)} | ${f1(r.summary.durationSec / 60, 0)} phút · ${r.source?.procSize} · ${r.config.numHands} tay | ` +
    `${f1(a.fv)} → ${f1(b.fv)} | ${f1(a.e2e, 0)} → ${f1(b.e2e, 0)} | ${f1(a.mem, 0)} → ${f1(b.mem, 0)} | ` +
    `${r.battery?.start && r.battery?.end ? (r.battery.start.charging ? 'đang sạc' : `${r.battery.start.level}% → ${r.battery.end.level}%`) : '–'} |`;
}

async function readIntro(option) {
  try {
    const t = await readFile(path.join(ROOT, option, 'REPORT_INTRO.md'), 'utf8');
    const [intro, lim = ''] = t.split('<!-- limitations -->');
    return { intro: intro.trim(), lim: lim.trim() };
  } catch { return { intro: '', lim: '' }; }
}

const { records, manual } = await readAll();
if (!records.length) { console.error(`Không có kết quả trong ${RESULTS}`); process.exit(1); }
const options = [...new Set(records.map((r) => r.option))];
const dates = records.map((r) => String(r.startedAt || '').slice(0, 10)).filter(Boolean).sort();
const md = [`# Báo cáo benchmark AI pipeline trên trình duyệt`, '',
  `Thời gian đo: ${dates[0]}${dates.at(-1) !== dates[0] ? ` – ${dates.at(-1)}` : ''} · Lập báo cáo: ${new Date().toISOString().slice(0, 10)} · Số lượt đo: ${records.length}`, ''];
if (NAV) md.push('Cài đặt, chạy bench và đo lại: [HUONG_DAN.md](HUONG_DAN.md) · Định nghĩa chỉ số: [common/METRICS.md](common/METRICS.md) · ' +
  'Tham chiếu: [BRD v1.2 §4.2](../../docs/project-14/BRD.md#42-ai-pipeline), [Issue #4](https://github.com/acmi-hust/web-dev-tech/issues/4)', '');

for (const option of options) {
  const recs = records.filter((r) => r.option === option);
  const devices = [...new Set(recs.map((r) => r._deviceDir))].sort((a, b) => devName(manual, a).localeCompare(devName(manual, b)));
  const first = recs[0];
  const { intro, lim } = await readIntro(option);
  const sources = [...new Set(recs.map((r) => r.config?.source).filter(Boolean))].sort();
  const count = (src) => recs.filter((r) => r.config?.source === src).length;
  const primary = PRIMARY_ARG || [...sources].sort((a, b) => count(b) - count(a))[0];
  const std = recs.find((r) => r.config?.label === 'preset:standard') || first;

  md.push(`## Phương án \`${option}\``, '');
  if (intro) md.push(intro, '');

  md.push('### Môi trường đo', '', deviceTable(recs, manual, devices), '',
    `Phần mềm: OpenCV.js ${first.pipeline?.opencv || '–'} · MediaPipe tasks-vision ${first.pipeline?.mediapipe || '–'}, mô hình \`hand_landmarker.task\` (float16).`, '',
    `Mỗi cấu hình: khởi động ${std.config?.warmupSec ?? '–'} s, đo ${std.config?.durationSec ?? '–'} s, nghỉ ${std.config?.cooldownSec ?? '–'} s giữa hai cấu hình. Nguồn chính cho bảng so sánh: \`${primary}\`; thiết bị không có lượt đo bằng nguồn này dùng lượt đo camera (đánh dấu "camera" ở tiêu đề cột).`, '',
    presetTable(), '',
    'Định nghĩa chỉ số (chi tiết: `common/METRICS.md`):', '',
    '- **Video FPS**: số frame đã xử lý xong và hiển thị trong một giây. "min" là giá trị thấp nhất theo từng cửa sổ 1 giây.',
    '- **AI inference FPS**: số lần MediaPipe trả kết quả trong một giây.',
    '- **Độ trễ end-to-end**: từ thời điểm frame được chụp (`captureTime` của `requestVideoFrameCallback`) đến khi frame đó, kèm kết quả AI, được vẽ xong. Percentile theo phương pháp nearest-rank.',
    '- **Thời gian xử lý**: `grab` lấy frame, `pre` tiền xử lý OpenCV, `infer` suy luận MediaPipe, `post` vẽ và hiển thị; giá trị p50.',
    '- **CPU**: "main thread bận" là tỉ lệ thời gian main thread chạy pipeline; "CPU Chrome" đo từ ngoài trình duyệt qua `/proc` (chỉ có ở lượt chạy tự động). **GPU**: `nvidia-smi`, chỉ có với GPU NVIDIA.',
    '- **Bộ nhớ**: "toàn tab" từ `performance.measureUserAgentSpecificMemory()` (cần cross-origin isolation, chỉ Chromium); "OpenCV heap" là heap WASM của OpenCV.js.',
    '- **Tải ban đầu**: từ lúc mở trang đến khi pipeline sẵn sàng, lần tải không có cache.', '');

  md.push('### Kết quả theo cấu hình', '');
  for (const label of PRESET_LABELS) {
    const t = mainTable(recs, manual, devices, label, primary);
    const p = STANDARD_PRESETS[label.replace('preset:', '')];
    if (t) md.push(`#### \`${label.replace('preset:', '')}\`: ${p.res}p, ${p.numHands} tay${label === 'preset:standard' ? ' (cấu hình so sánh chính)' : ''}`, '', t, '');
  }

  md.push('### Phân rã thời gian xử lý mỗi frame', '',
    'Thời gian từng bước của pipeline mặc định (ms, p50); trong ngoặc là tỉ trọng trên tổng các bước. Cột "Ảnh" cho biết bước chạy trên ảnh kích thước đầy đủ hay ảnh thu nhỏ ½ đưa vào AI.', '');
  for (const label of PRESET_LABELS) {
    const t = stepTable(recs, manual, devices, label, primary);
    if (!t) continue;
    const p = STANDARD_PRESETS[label.replace('preset:', '')];
    const name = label.replace('preset:', '');
    if (label === 'preset:standard') md.push(`#### \`${name}\`: ${p.res}p, ${p.numHands} tay`, '', t, '');
    else md.push(`<details><summary><code>${name}</code>: ${p.res}p, ${p.numHands} tay</summary>`, '', t, '', '</details>', '');
  }

  const it = isolatedTable(recs, manual, devices, primary);
  if (it) md.push('### Chi phí riêng của từng thao tác OpenCV', '',
    'Mỗi dòng là một lượt đo độc lập ở 480p, 1 tay, main thread, chỉ bật thao tác ghi ở cột đầu. Giá trị trong ô: Video FPS · thời gian của thao tác (ms, p50) · thời gian suy luận (ms, p50). Khi không bật resize, blur và suy luận chạy trên ảnh kích thước đầy đủ, nên thời gian blur lớn hơn ở bảng phân rã.', '', it, '');

  const sk = devices.map((d) => soak(recs, manual, d)).filter(Boolean);
  if (sk.length) md.push('### Độ ổn định khi chạy liên tục', '',
    'Trung bình phút đầu → trung bình phút cuối.', '',
    '| Thiết bị | Cấu hình | Video FPS | E2E p50 (ms) | JS heap (MB) | Pin |', '|---|---|---|---|---|---|', ...sk, '');

  const ct = clipTable(recs, manual, devices, sources);
  if (ct) md.push('### Kết quả theo nguồn hình', '',
    'Giá trị trong ô: Video FPS / AI FPS · E2E p95 · tỉ lệ lần suy luận phát hiện được tay.', '', ct, '');

  // Hạn chế: phần tĩnh của phương án + phần suy ra từ dữ liệu
  const auto = [];
  const camOnly = devices.filter((d) => !recs.some((r) => r._deviceDir === d && r.config?.source === primary));
  if (camOnly.length) auto.push(`${camOnly.map((d) => devName(manual, d)).join(', ')}: đo bằng camera trước thay cho \`${primary}\`. Nội dung hình (tay, nền, ánh sáng, khung dọc) khác video mẫu; số pixel xử lý tương đương.`);
  const noMem = devices.filter((d) => recs.filter((r) => r._deviceDir === d).every((r) => r.memoryTotalMB == null));
  if (noMem.length) auto.push(`${noMem.map((d) => devName(manual, d)).join(', ')}: trình duyệt không cung cấp API đo bộ nhớ toàn tab; CPU và GPU không đo được từ bên ngoài.`);
  const noSweep = devices.filter((d) => !recs.some((r) => r._deviceDir === d && r.config?.group === 'sweep'));
  if (noSweep.length && it) auto.push(`${noSweep.map((d) => devName(manual, d)).join(', ')}: chưa chạy bộ quét, nên không có số ở mục chi phí riêng của từng thao tác.`);
  if (lim || auto.length) md.push('### Hạn chế của phép đo', '', ...(lim ? [lim] : []), ...auto.map((x) => `- ${x}`), '');

  md.push('### Phụ lục A. Toàn bộ cấu hình đã đo', '', 'Thời gian tính bằng ms, giá trị p50.', '');
  for (const d of devices) {
    const a = appendix(recs, d);
    if (a) md.push(`#### ${devName(manual, d)}`, '', a, '');
  }
}
// Ảnh chụp màn hình (tools/run-bench.mjs tự chụp giữa lượt đo preset)
const shots = [];
if (!NO_SCREENS) for (const d of [...new Set(records.map((r) => r._deviceDir))].sort()) {
  try {
    for (const f of (await readdir(path.join(RESULTS, d, 'screens'))).sort()) {
      shots.push(`- ${devName(manual, d)}: [${f}](${path.relative(path.dirname(OUT), path.join(RESULTS, d, 'screens', f))})`);
    }
  } catch {}
}
if (shots.length) md.push('### Phụ lục B. Ảnh chụp màn hình', '', ...shots, '');
await writeFile(OUT, md.join('\n'));
console.log(`✓ ${path.relative(process.cwd(), OUT)}  (${records.length} kết quả, ${options.length} phương án)`);
if (!NO_CSV) {
  const csvPath = OUT.replace(/\.md$/, '') + '.csv';
  await writeFile(csvPath, toCSV(records.map(flattenResult)));
  console.log(`✓ ${path.relative(process.cwd(), csvPath)}`);
}
