// Unit test cho phần DÙNG CHUNG (chạy bằng: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stats, Recorder, flattenResult, toCSV, now } from '../common/metrics.js';
import { buildSuite, COMMON_DEFAULTS, STANDARD_PRESETS } from '../common/presets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('stats: percentile nearest-rank + mean/max', () => {
  const s = stats(Array.from({ length: 100 }, (_, i) => i + 1));
  assert.equal(s.n, 100);
  assert.equal(s.mean, 50.5);
  assert.equal(s.p50, 50);
  assert.equal(s.p95, 95);
  assert.equal(s.p99, 99);
  assert.equal(s.max, 100);
  assert.deepEqual(stats([]), { n: 0, mean: null, p50: null, p95: null, p99: null, max: null });
  assert.equal(stats([7]).p95, 7);
});

test('Recorder: e2e, công đoạn con cộng vào cha, frame bỏ, ai_age', () => {
  const rec = new Recorder();
  clearInterval(rec._timer);
  rec.startMeasure();
  const t = now();
  // 10 frame nguồn (presentedFrames 1..10), chỉ 8 frame được hiển thị
  for (let i = 1; i <= 10; i++) {
    rec.sourceFrame(i);
    if (i > 8) continue;
    const f = rec.beginFrame(t - 40, 'captureTime');
    rec.span(f, 'pre.resize', 2);
    rec.span(f, 'pre.blur', 3);
    rec.span(f, 'infer', 10);
    rec.inference(i % 2);           // 4/8 lần thấy tay
    rec.endFrame(f, { renderEnd: t, aiCapture: t - 70 });
  }
  rec.busy('main', 500);
  const s = rec.stopMeasure();
  assert.equal(s.stages.pre.p50, 5, 'pre = resize + blur');
  assert.equal(s.stages['pre.resize'].p50, 2);
  assert.equal(Math.round(s.stages.e2e.p50), 40);
  assert.equal(Math.round(s.stages.ai_age.p50), 70);
  assert.equal(s.frames.source, 10);
  assert.equal(s.frames.video, 8);
  assert.equal(s.frames.dropped, 2);
  assert.equal(s.frames.droppedPct, 20);
  assert.equal(s.handRate, 0.5);
  assert.deepEqual(s.captureClock, { captureTime: 8 });
});

test('Recorder: không tích luỹ ngoài cửa sổ đo (warmup)', () => {
  const rec = new Recorder();
  clearInterval(rec._timer);
  const f = rec.beginFrame(now() - 10);
  rec.span(f, 'infer', 5);
  rec.endFrame(f);
  rec.startMeasure();
  const s = rec.stopMeasure();
  assert.equal(s.frames.video, 0);
  assert.equal(s.stages.infer, undefined);
});

test('buildSuite: presets / sweep / soak, không trùng cấu hình', () => {
  const base = { ...COMMON_DEFAULTS, thread: 'main', ops: ['resize', 'blur', 'edge'], overlay: 'opencv', inferEvery: 1 };
  const optionSweep = { thread: ['main', 'worker'], ops: [[], ['resize']], inferEvery: [1, 2] };
  const presets = buildSuite({ mode: 'presets', base });
  assert.equal(presets.length, Object.keys(STANDARD_PRESETS).length);
  assert.ok(presets.some((c) => c.label === 'preset:standard-2tay' && c.res === 480 && c.numHands === 2));
  assert.deepEqual(presets.map((c) => [c.res, c.numHands]),
    Object.values(STANDARD_PRESETS).map((p) => [p.res, p.numHands]));
  const sweep = buildSuite({ mode: 'sweep', base, optionSweep, extra: [{ label: 'x', ops: [] }] });
  const keys = sweep.map((c) => JSON.stringify({ ...c, label: 0, group: 0 }));
  assert.equal(new Set(keys).size, keys.length, 'không có cấu hình trùng');
  assert.ok(sweep.some((c) => c.label === 'sweep:thread=worker'));
  assert.ok(sweep.some((c) => c.label === 'sweep:ops=none'));
  assert.ok(!sweep.some((c) => c.label === 'extra:x'), 'extra trùng sweep:ops=none bị gộp');
  assert.ok(sweep.every((c) => c.label === 'sweep:base' || c.res === 480 || c.group === 'sweep:res'));
  const soak = buildSuite({ mode: 'soak', base: { ...base, soakSec: 120 } });
  assert.equal(soak.length, 1);
  assert.equal(soak[0].durationSec, 120);
  assert.equal(soak[0].numHands, STANDARD_PRESETS.heavy.numHands);
});

function fakeResult(over = {}) {
  return {
    schema: 1, session: 's1', option: 'client-opencvjs', startedAt: '2026-12-19T00:00:00Z',
    device: { label: 'dev-a', browser: 'Chrome 151', gpu: 'ANGLE (Intel, Mesa Intel(R) Graphics (RPL-S), OpenGL 4.6)' },
    config: { label: 'preset:standard', group: 'preset', source: 'clip.mp4', res: 480, numHands: 1, delegate: 'GPU',
      webrtc: false, thread: 'main', ops: ['resize', 'blur'], soakSec: 900 },
    source: { procSize: '854x480' }, memoryTotalMB: 230,
    load: { ready_ms: 2000, bundle: { transferKB: 11000, decodedKB: 32000, allCached: false, anyCached: false } },
    summary: {
      durationSec: 30, fps: { source: 30, video: 29, infer: 29 }, fpsSeries: { video: { min: 27 }, infer: { min: 27 } },
      frames: { droppedPct: 3 }, handRate: 0.9, busyPct: { main: 60 }, longTaskPct: 1,
      stages: { e2e: { p50: 30, p95: 45, p99: 50 }, infer: { p50: 15, p95: 20 }, 'pre.blur': { p50: 1 } },
      gauges: { mem_js_heap_mb: { max: 90 }, cpu_chrome_pct: { mean: 120, max: 150 }, cpu_chrome_norm_pct: { mean: 3.8 } },
      bandwidth: {}, events: [],
    },
    ...over,
  };
}

test('flattenResult + toCSV: cột chuẩn trước, mảng nối bằng +, escape CSV', () => {
  const row = flattenResult(fakeResult());
  assert.equal(row.fps_video, 29);
  assert.equal(row.e2e_p95, 45);
  assert.equal(row.cfg_ops, 'resize+blur');
  assert.equal(row.cfg_soakSec, undefined, 'soakSec không thành cột');
  assert.equal(row.pre_blur_p50, 1);
  assert.equal(row.cpu_chrome_pct_mean, 120);
  const csv = toCSV([row, { ...row, run_label: 'a,"b"' }]);
  const [head, , l2] = csv.trim().split('\n');
  assert.ok(head.startsWith('session,option,device_label'));
  assert.ok(l2.includes('"a,""b"""'));
  assert.equal(flattenResult(fakeResult({ config: { ...fakeResult().config, ops: [] } })).cfg_ops, 'none');
});

test('report.mjs: sinh bảng theo mẫu issue, bỏ qua kết quả smoke', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bench-report-'));
  try {
    await mkdir(path.join(dir, 'dev-a'));
    await mkdir(path.join(dir, '_smoke-x'));
    const lines = [fakeResult(), fakeResult({ config: { ...fakeResult().config, label: 'preset:heavy', numHands: 2 } })];
    await writeFile(path.join(dir, 'dev-a', 's1.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    await mkdir(path.join(dir, 'dev-sim-gia-lap'));
    await writeFile(path.join(dir, 'dev-sim-gia-lap', 's.jsonl'), JSON.stringify(fakeResult()) + '\n');
    await writeFile(path.join(dir, '_smoke-x', 's.jsonl'), JSON.stringify(fakeResult({ device: { label: '_smoke-x' } })) + '\n');
    await writeFile(path.join(dir, 'dev-a', 'manual.json'), JSON.stringify({ notes: 'ghi chú tay' }));
    const out = path.join(dir, 'R.md');
    execFileSync(process.execPath, [path.join(ROOT, 'common/report.mjs'), '--results', dir, '--out', out], { stdio: 'ignore' });
    const md = await readFile(out, 'utf8');
    assert.match(md, /`standard`: 480p, 1 tay \(cấu hình so sánh chính\)/);
    assert.match(md, /\| Video FPS: trung bình \(min theo giây\) \| 29\.0 \(27\.0\) \|/);
    assert.match(md, /pre \+ infer: /);
    assert.ok(!/✅|❌/.test(md), 'báo cáo không chấm đạt/không đạt');
    assert.match(md, /CPU Chrome 120%/);
    assert.doesNotMatch(md, /dev-sim-gia-lap/, 'mặc định bỏ profile giả lập');
    assert.match(md, /ghi chú tay/);
    assert.match(md, /Intel iGPU/);
    assert.doesNotMatch(md, /_smoke-x/);
    const csv = await readFile(path.join(dir, 'R.csv'), 'utf8');
    assert.equal(csv.trim().split('\n').length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
