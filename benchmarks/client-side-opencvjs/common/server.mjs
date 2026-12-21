#!/usr/bin/env node
// Server tĩnh DÙNG CHUNG cho cả 3 phương án benchmark (không cần dependency).
//
//   node common/server.mjs [--port 8080] [--no-compress] [--no-isolation] [--https]
//
// - Phục vụ thư mục benchmark/ (vd http://localhost:8080/client-opencvjs/)
// - Nén gzip/brotli như CDN thật -> số "transfer size" lúc load gần thực tế.
//   --no-compress để đo kích thước thô.
// - Header COOP/COEP (cross-origin isolated) -> cho phép
//   performance.measureUserAgentSpecificMemory() đo tổng RAM tab (Chrome).
// - vendor/ cache 1 năm (immutable) như production; code thì no-cache.
// - POST /api/results : nhận kết quả từ trình duyệt (kể cả điện thoại)
//   -> ghi results/<thiết-bị>/<phiên>.jsonl
// - GET  /api/videos  : danh sách video mẫu trong common/videos/
//
// Điện thoại cần HTTPS để mở camera: xem HUONG_DAN.md (cloudflared tunnel hoặc
// Chrome Android "Port forwarding"). --https dùng chứng chỉ tự ký (sẽ có cảnh báo).
import http from 'node:http';
import https from 'node:https';
import { createReadStream } from 'node:fs';
import { stat, readFile, readdir, mkdir, appendFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(opt('--port', process.env.PORT || 8080));
const COMPRESS = !flag('--no-compress');
const ISOLATION = !flag('--no-isolation');
const USE_HTTPS = flag('--https');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.jsonl': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.wasm', '.task', '.md', '.csv']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov']);

// Cache bản nén trong RAM (key: path+mtime+encoding) để không nén lại mỗi request.
const compressedCache = new Map();

function safeJoin(urlPath) {
  const p = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  const full = path.join(ROOT, p);
  if (!full.startsWith(ROOT)) return null;
  // không phục vụ node_modules / chứng chỉ
  const rel = path.relative(ROOT, full);
  if (rel.startsWith('node_modules') || rel.startsWith('.cert')) return null;
  return full;
}

function baseHeaders(file) {
  const h = {};
  if (ISOLATION) {
    h['Cross-Origin-Opener-Policy'] = 'same-origin';
    h['Cross-Origin-Embedder-Policy'] = 'require-corp';
    h['Cross-Origin-Resource-Policy'] = 'same-origin';
  }
  const rel = path.relative(ROOT, file);
  h['Cache-Control'] = rel.startsWith('vendor') ? 'public, max-age=31536000, immutable' : 'no-cache';
  return h;
}

async function serveFile(req, res, file) {
  let st;
  try { st = await stat(file); } catch { return send(res, 404, 'Not found'); }
  if (st.isDirectory()) {
    if (!req.url.split('?')[0].endsWith('/')) {
      res.writeHead(301, { Location: req.url.split('?')[0] + '/' }); return res.end();
    }
    return serveFile(req, res, path.join(file, 'index.html'));
  }
  const ext = path.extname(file).toLowerCase();
  const headers = { ...baseHeaders(file), 'Content-Type': MIME[ext] || 'application/octet-stream' };
  const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  headers.ETag = etag;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }

  // Video: hỗ trợ Range (Safari bắt buộc)
  if (VIDEO_EXT.has(ext)) {
    headers['Accept-Ranges'] = 'bytes';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Number(m[2]) : st.size - 1;
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`,
        'Content-Length': end - start + 1 });
      return createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    return createReadStream(file).pipe(res);
  }

  const accept = req.headers['accept-encoding'] || '';
  const enc = !COMPRESS || !COMPRESSIBLE.has(ext) ? null
    : /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (enc) {
    const key = `${file}|${st.mtimeMs}|${enc}`;
    let buf = compressedCache.get(key);
    if (!buf) {
      const raw = await readFile(file);
      buf = enc === 'br'
        ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } })
        : zlib.gzipSync(raw, { level: 9 });
      compressedCache.set(key, buf);
    }
    res.writeHead(200, { ...headers, 'Content-Encoding': enc, 'Content-Length': buf.length,
      Vary: 'Accept-Encoding' });
    return res.end(buf);
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  createReadStream(file).pipe(res);
}

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, ...(ISOLATION ? {
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin' } : {}) });
  res.end(body);
}

const slug = (s) => String(s || 'unknown').trim().replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80) || 'unknown';

async function readBody(req, limit = 50e6) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('payload quá lớn');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/results' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req));
      const dir = path.join(ROOT, 'results', slug(body.device));
      await mkdir(dir, { recursive: true });
      const file = path.join(dir, `${slug(body.session)}.jsonl`);
      const records = Array.isArray(body.records) ? body.records : [body.record];
      await appendFile(file, records.map((r) => JSON.stringify(r)).join('\n') + '\n');
      console.log(`[results] +${records.length} -> ${path.relative(ROOT, file)}`);
      return send(res, 200, JSON.stringify({ ok: true, file: path.relative(ROOT, file) }),
        'application/json');
    } catch (e) {
      return send(res, 400, JSON.stringify({ ok: false, error: e.message }), 'application/json');
    }
  }
  if (url.pathname === '/api/videos' && req.method === 'GET') {
    let files = [];
    try {
      files = (await readdir(path.join(ROOT, 'common/videos')))
        .filter((f) => VIDEO_EXT.has(path.extname(f).toLowerCase())).sort();
    } catch {}
    return send(res, 200, JSON.stringify(files), 'application/json');
  }
  if (url.pathname === '/api/ping') return send(res, 200, '{"ok":true}', 'application/json');
  return send(res, 404, 'Unknown API');
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/') { res.writeHead(302, { Location: '/client-opencvjs/' }); return res.end(); }
    const file = safeJoin(url.pathname);
    if (!file) return send(res, 403, 'Forbidden');
    await serveFile(req, res, file);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, String(e.message));
  }
}

async function makeServer() {
  if (!USE_HTTPS) return http.createServer(handler);
  const certDir = path.join(ROOT, '.cert');
  const key = path.join(certDir, 'key.pem'), cert = path.join(certDir, 'cert.pem');
  try { await stat(key); } catch {
    await mkdir(certDir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365',
      '-keyout', key, '-out', cert, '-subj', '/CN=bench.local'], { stdio: 'ignore' });
  }
  return https.createServer({ key: await readFile(key), cert: await readFile(cert) }, handler);
}

// Nén sẵn các file vendor lúc khởi động -> lần tải đầu tiên không bị cộng thời gian nén
async function prewarm() {
  if (!COMPRESS) return;
  const walk = async (d) => {
    const out = [];
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) out.push(...(await walk(p))); else out.push(p);
    }
    return out;
  };
  const files = (await walk(path.join(ROOT, 'vendor')))
    .filter((f) => COMPRESSIBLE.has(path.extname(f).toLowerCase()));
  const t = Date.now();
  for (const f of files) {
    const st = await stat(f);
    const raw = await readFile(f);
    compressedCache.set(`${f}|${st.mtimeMs}|br`,
      zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }));
    compressedCache.set(`${f}|${st.mtimeMs}|gzip`, zlib.gzipSync(raw, { level: 9 }));
  }
  console.log(`  đã nén sẵn ${files.length} file vendor (${((Date.now() - t) / 1000).toFixed(1)} s)`);
}

const server = await makeServer();
await prewarm();
server.listen(PORT, '0.0.0.0', () => {
  const proto = USE_HTTPS ? 'https' : 'http';
  console.log(`Benchmark server: ${proto}://localhost:${PORT}/  (root: ${ROOT})`);
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  LAN: ${proto}://${a.address}:${PORT}/`);
    }
  }
  console.log(`  nén: ${COMPRESS ? 'br/gzip' : 'tắt'} | cross-origin isolation: ${ISOLATION ? 'bật' : 'tắt'}`);
});
