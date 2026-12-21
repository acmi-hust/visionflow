#!/usr/bin/env node
// ============================================================================
// run-bench.mjs — LUỒNG TEST/BENCH TỰ ĐỘNG trên máy desktop (Chrome thật, GPU thật).
//
//   node tools/run-bench.mjs --plan smoke        # e2e nhanh ~2 phút: mọi chế độ chạy được + kiểm tra kết quả
//   node tools/run-bench.mjs --plan quick        # 3 preset × mọi video × mọi profile
//   node tools/run-bench.mjs --plan full         # quick + quét đầy đủ trên video chính (mặc định)
//   node tools/run-bench.mjs --plan full --soak 15   # + soak 15 phút (profile đầu tiên)
//
// Tuỳ chọn: --profiles dgpu,igpu,igpu-cpu4x  --clips a.mp4,b.mp4  --primary hand_1tay_mudra.mp4
//           --duration 30 --warmup 5 --cooldown 3  --option client-opencvjs  --port 8090
//           --headful  --no-report
//
// Profile (máy này: Intel iGPU + NVIDIA dGPU):
//   dgpu        Chrome dùng GPU rời NVIDIA (PRIME offload)
//   igpu        Chrome dùng GPU tích hợp (đại diện laptop/máy văn phòng yếu)
//   igpu-cpu4x  igpu + DevTools CPU throttling 4× — GIẢ LẬP máy yếu, KHÔNG thay máy thật
//               (throttling chỉ áp lên main thread, Worker không bị làm chậm -> lệch có lợi cho Worker)
//   nogpu       SwiftShader (không GPU) — chỉ để chẩn đoán
//
// Ngoài số đo trong trang, script đo từ BÊN NGOÀI mỗi giây (gửi vào trang qua
// window.__benchHostProbe): %CPU thật của cây tiến trình Chrome (/proc) và %GPU NVIDIA (nvidia-smi).
// ============================================================================
import puppeteer from 'puppeteer-core';
import { STANDARD_PRESETS } from '../common/presets.js';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { readdir, readFile, mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const execFileP = promisify(execFile);
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const flag = (n) => argv.includes(n);

const PLAN = opt('--plan', 'full');
const SMOKE = PLAN === 'smoke';
const OPTION = opt('--option', 'client-opencvjs');
const PORT = Number(opt('--port', SMOKE ? 8095 : 8090));
const BASE = `http://localhost:${PORT}`;
const DUR = Number(opt('--duration', SMOKE ? 3 : 30));
const WARM = Number(opt('--warmup', SMOKE ? 1 : 5));
const COOL = Number(opt('--cooldown', SMOKE ? 0 : 3));
const SOAK_MIN = Number(opt('--soak', 0));
const HEADFUL = flag('--headful');
const CHROME = opt('--chrome', process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find((p) => existsSync(p)));

const hasNvidia = (() => { try { execFileSync('nvidia-smi', ['-L'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PRIME_ENV = { __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia',
  __EGL_VENDOR_LIBRARY_FILENAMES: '/usr/share/glvnd/egl_vendor.d/10_nvidia.json', __VK_LAYER_NV_optimus: 'NVIDIA_only' };
const GPU_ARGS = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl'];
const PROFILES = {
  dgpu: { label: 'desktop-dgpu', args: GPU_ARGS, env: PRIME_ENV, nvidia: true, needs: hasNvidia },
  igpu: { label: 'desktop-igpu', args: GPU_ARGS, env: {}, needs: true },
  'igpu-cpu4x': { label: 'desktop-igpu-cpu4x-gia-lap', args: GPU_ARGS, env: {}, cpuThrottle: 4, needs: true },
  nogpu: { label: 'desktop-nogpu', args: [], env: {}, needs: true },
};

const log = (...a) => console.log(`[${new Date().toLocaleTimeString()}]`, ...a);

// ---------------------------------------------------------------------------
// Đo CPU cây tiến trình Chrome qua /proc + GPU qua nvidia-smi
// ---------------------------------------------------------------------------
const CLK = (() => { try { return Number(execFileSync('getconf', ['CLK_TCK']).toString()) || 100; } catch { return 100; } })();
const CORES = os.cpus().length;

async function procTable() {
  const out = new Map();
  for (const d of await readdir('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const s = await readFile(`/proc/${d}/stat`, 'utf8');
      const f = s.slice(s.lastIndexOf(')') + 2).split(' ');
      // f[0]=state f[1]=ppid ... f[11]=utime f[12]=stime
      out.set(Number(d), { ppid: Number(f[1]), ticks: Number(f[11]) + Number(f[12]) });
    } catch {}
  }
  return out;
}

function makeHostProbe(rootPid, withNvidia) {
  let last = null;
  return async () => {
    const tab = await procTable();
    const tree = new Set([rootPid]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [pid, p] of tab) if (!tree.has(pid) && tree.has(p.ppid)) { tree.add(pid); grew = true; }
    }
    const t = performance.now();
    const per = new Map([...tree].filter((p) => tab.has(p)).map((p) => [p, tab.get(p).ticks]));
    const out = {};
    if (last) {
      const dt = (t - last.t) / 1000;
      let d = 0;
      for (const [pid, ticks] of per) if (last.per.has(pid)) d += Math.max(0, ticks - last.per.get(pid));
      out.cpu_chrome_pct = (d / CLK / dt) * 100;          // 100% = 1 lõi
      out.cpu_chrome_norm_pct = out.cpu_chrome_pct / CORES; // % của toàn máy
    }
    last = { t, per };
    if (withNvidia) {
      try {
        const { stdout } = await execFileP('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used',
          '--format=csv,noheader,nounits']);
        const [u, m] = stdout.trim().split('\n')[0].split(',').map(Number);
        out.gpu_util_pct = u;        // toàn GPU (gồm cả tiến trình khác)
        out.gpu_mem_used_mb = m;
      } catch {}
    }
    return out;
  };
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
async function ping() {
  try { return (await fetch(`${BASE}/api/ping`)).ok; } catch { return false; }
}
async function ensureServer() {
  if (await ping()) { log(`dùng server đang chạy ${BASE}`); return null; }
  const child = spawn(process.execPath, ['common/server.mjs', '--port', String(PORT)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  for (let i = 0; i < 100; i++) {
    if (await ping()) { log(`server ${BASE} (pid ${child.pid})`); return child; }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error('server không khởi động được');
}

// ---------------------------------------------------------------------------
// Chạy 1 trang = 1 bộ cấu hình
// ---------------------------------------------------------------------------
async function runPage(browser, profile, device, q, { hostProbe, estSec, shotsDir }) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  if (hostProbe) await page.exposeFunction('__benchHostProbe', hostProbe);
  if (profile.cpuThrottle) {
    const cdp = await page.createCDPSession();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuThrottle });
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('[bench]') && /Lỗi|lỗi|CẢNH BÁO|thất bại/.test(t)) log(`  ${t}`);
  });
  const params = new URLSearchParams({ device, upload: '1', autorun: '1', warmupSec: WARM, durationSec: DUR,
    cooldownSec: COOL, ...q });
  await page.goto(`${BASE}/${OPTION}/?${params}`, { waitUntil: 'load' });
  const deadline = Date.now() + (estSec + 180) * 1000;
  let lastStatus = '';
  const shot = new Set();
  let st;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    st = await page.evaluate(() => ({ done: !!window.__bench?.done, error: window.__bench?.error,
      n: window.__bench?.results?.length || 0, status: document.querySelector('.status')?.textContent || '' }))
      .catch((e) => ({ error: e.message }));
    if (st.status && st.status !== lastStatus && !/còn \d+s$/.test(st.status)) log(`  ${st.status}`);
    lastStatus = st.status || lastStatus;
    // Ảnh chụp giữa lượt đo của các preset -> đính kèm issue
    const m = /\] (preset:[\w-]+) — đang đo, còn (\d+)s/.exec(st.status || '');
    if (shotsDir && m && !shot.has(m[1]) && Number(m[2]) <= Math.max(1, DUR - 5)) {
      shot.add(m[1]);
      await mkdir(shotsDir, { recursive: true });
      await page.screenshot({ path: path.join(shotsDir, `${q.source}_${m[1].replace(':', '-')}.png`) }).catch(() => {});
    }
    if (st.done || st.error) break;
  }
  const results = await page.evaluate(() => (window.__bench?.results || []).map((r) => ({
    label: r.config.label, source: r.config.source, error: r.error || null,
    fpsVideo: r.summary.fps?.video, fpsInfer: r.summary.fps?.infer, e2e: r.summary.stages?.e2e,
    handRate: r.summary.handRate, mem: r.memoryTotalMB, cpu: r.summary.gauges?.cpu_chrome_pct?.mean,
    gpu: r.device?.gpu, errors: (r.summary.events || []).filter((e) => e.type === 'error').map((e) => e.msg),
  }))).catch(() => []);
  await page.close();
  if (!st?.done && !st?.error) errors.push('TIMEOUT');
  if (st?.error) errors.push(st.error);
  return { results, errors };
}

function printResults(rs) {
  for (const r of rs) {
    log(`    ${r.label.padEnd(36)} ${r.error ? `LỖI ${r.error}` :
      `video ${String(r.fpsVideo).padStart(5)} fps | AI ${String(r.fpsInfer).padStart(5)} fps | ` +
      `e2e p50/p95 ${r.e2e?.p50}/${r.e2e?.p95} ms | tay ${r.handRate == null ? '-' : Math.round(r.handRate * 100) + '%'}` +
      ` | RAM ${r.mem ?? '-'} MB | CPU ${r.cpu == null ? '-' : r.cpu.toFixed(0) + '%'}`}`);
  }
}

// ---------------------------------------------------------------------------
// Kế hoạch
// ---------------------------------------------------------------------------
const allClips = (await readdir(path.join(ROOT, 'common/videos')))
  .filter((f) => /\.(mp4|webm|mov)$/i.test(f) && !f.startsWith('_')).sort();
const clips = opt('--clips', null)?.split(',') || allClips;
if (!clips.length) { console.error('Không có video trong common/videos/ (xem tools/prepare_video.sh)'); process.exit(1); }
const PRIMARY = opt('--primary', clips.includes('hand_1tay_mudra.mp4') ? 'hand_1tay_mudra.mp4' : clips[0]);
const twoHandClip = clips.find((c) => /2tay/.test(c)) || PRIMARY;

let profileNames = opt('--profiles', SMOKE ? 'igpu' : 'dgpu,igpu').split(',');
profileNames = profileNames.filter((p) => {
  if (!PROFILES[p]) { console.error(`Profile không tồn tại: ${p}`); return false; }
  if (!PROFILES[p].needs) { log(`bỏ profile ${p} (máy không có GPU tương ứng)`); return false; }
  return true;
});

const N_PRESETS = Object.keys(STANDARD_PRESETS).length;

function jobsFor(phase) {
  if (phase.soakOnly) {
    return [{ q: { suite: 'soak', source: PRIMARY, soakSec: String(SOAK_MIN * 60) }, n: 1, soak: true }];
  }
  if (SMOKE) {
    return [
      { q: { suite: 'presets', source: PRIMARY }, n: N_PRESETS, check: 'hands' },
      { q: { suite: 'single', source: twoHandClip, thread: 'worker', numHands: '2' }, n: 1, check: 'hands' },
      { q: { suite: 'single', source: PRIMARY, ops: '', overlay: 'canvas2d', webrtc: '1' }, n: 1, check: 'hands' },
      { q: { suite: 'single', source: 'camera', delegate: 'CPU' }, n: 1, check: 'fps' },
    ];
  }
  const jobs = [{ q: { suite: 'presets', source: PRIMARY }, n: N_PRESETS }];  // trang đầu = tải NGUỘI
  for (const c of clips) if (c !== PRIMARY) jobs.push({ q: { suite: 'presets', source: c }, n: N_PRESETS });
  // 19 = sweep:base + các mức quét (client-opencvjs/main.js optionSweep + COMMON_SWEEP) + 3 extra
  if (PLAN === 'full') jobs.push({ q: { suite: 'sweep', source: PRIMARY }, n: 19 });
  return jobs;
}

// Soak chạy SAU CÙNG (profile đầu tiên) để máy nóng lên không ảnh hưởng các profile khác
const phases = profileNames.map((p) => ({ p }));
if (SOAK_MIN > 0 && !SMOKE) phases.push({ p: profileNames[0], soakOnly: true });
const perCfg = WARM + DUR + COOL + 4;
const est = phases.reduce((a, ph) => a + jobsFor(ph).reduce((b, j) =>
  b + (j.soak ? SOAK_MIN * 60 + 20 : j.n * perCfg + 15), 0), 0);
log(`plan=${PLAN} option=${OPTION} profiles=${profileNames.join(',')} clips=${clips.join(',')} primary=${PRIMARY}`);
log(`đo ${DUR}s/cấu hình — ước tính ${Math.ceil(est / 60)} phút`);

// ---------------------------------------------------------------------------
const server = await ensureServer();
const failures = [];
const startedAt = Date.now();
try {
  for (const phase of phases) {
    const pname = phase.p;
    const profile = PROFILES[pname];
    const device = SMOKE ? `_smoke-${pname}` : profile.label;
    const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'bench-chrome-'));  // profile MỚI -> lần tải đầu nguội
    log(`=== profile ${pname} -> thiết bị "${device}"${phase.soakOnly ? ' (soak)' : ''}`);
    const browser = await puppeteer.launch({
      executablePath: CHROME, headless: !HEADFUL, userDataDir,
      env: { ...process.env, ...profile.env },
      args: [...profile.args, '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows', '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream', '--window-size=1300,1000'],
    });
    const hostProbe = makeHostProbe(browser.process().pid, !!profile.nvidia);
    try {
      for (const job of jobsFor(phase)) {
        log(`--- ${job.q.suite} · ${job.q.source}${job.q.thread ? ' · ' + job.q.thread : ''}${job.q.webrtc ? ' · webrtc' : ''}`);
        const estSec = job.soak ? SOAK_MIN * 60 + 30 : job.n * perCfg;
        const { results, errors } = await runPage(browser, profile, device, job.q, {
          hostProbe, estSec, shotsDir: SMOKE ? null : path.join(ROOT, 'results', device, 'screens') });
        printResults(results);
        for (const e of errors) failures.push(`${pname} ${job.q.suite}/${job.q.source}: ${e}`);
        if (results.length < job.n) failures.push(`${pname} ${job.q.suite}/${job.q.source}: chỉ có ${results.length}/${job.n} kết quả`);
        for (const r of results) {
          if (r.error) failures.push(`${pname} ${r.label}: ${r.error}`);
          for (const e of r.errors) failures.push(`${pname} ${r.label}: ${e}`);
          if (SMOKE && !(r.fpsVideo > 0 && r.fpsInfer > 0)) failures.push(`${pname} ${r.label}: FPS = 0`);
          if (SMOKE && job.check === 'hands' && !(r.handRate > 0.3)) failures.push(`${pname} ${r.label}: AI không thấy tay (handRate ${r.handRate})`);
        }
      }
    } finally {
      await browser.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  }
} finally {
  if (server) server.kill();
}

log(`xong sau ${((Date.now() - startedAt) / 60000).toFixed(1)} phút`);
if (!SMOKE && !flag('--no-report')) {
  execFileSync(process.execPath, ['common/report.mjs'], { cwd: ROOT, stdio: 'inherit' });
}
if (failures.length) {
  console.error(`\n✗ ${failures.length} vấn đề:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log(SMOKE ? '\n✓ SMOKE PASS: mọi chế độ chạy được, có kết quả, AI thấy tay' : '\n✓ BENCH PASS');
if (SMOKE) await mkdir(path.join(ROOT, 'results'), { recursive: true });
if (SMOKE) await writeFile(path.join(ROOT, 'results', '.last-smoke-pass'), new Date().toISOString());
