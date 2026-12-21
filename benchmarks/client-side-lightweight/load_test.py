"""E3 (simulated): MediaPipe init time on a cold vs warm cache under throttled networks.

Headless Chromium, ai-main mode (asset fetches happen on the page, where CDP network
throttling applies for sure). Assets are served from this folder (/vendor, /models),
like self-hosting. init_ms = asset download + WASM compile + model creation.
Not a real phone: CPU-side compile is the Mac's; only the network is emulated.
"""
import argparse, json, statistics, threading, time
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
# (name, download Mbps, upload Mbps, RTT ms); None = no throttling (localhost)
PROFILES = [('localhost', None, None, 0), ('4G-good', 20, 5, 40), ('4G-typical', 9, 1.5, 60), ('slow-4G', 1.6, 0.75, 150)]

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def run_once(page, cdp, profile):
    _, down, up, rtt = profile
    if down:
        cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': rtt,
                 'downloadThroughput': down * 1e6 / 8, 'uploadThroughput': up * 1e6 / 8})
    t = time.monotonic()
    page.reload(wait_until='load') if page.url.startswith('http') else None
    page.wait_for_function('typeof window.runBenchmark === "function"')
    r = page.evaluate('c => window.runBenchmark(c)', dict(source='pattern', mode='ai-main', width=640, fps=15, seconds=1, warmup=0, numHands=2, base='/vendor/mediapipe', model='/models/hand_landmarker.task'))
    return dict(init_ms=r['init_ms'], wall_s=time.monotonic() - t, asset_transfer_kb=r['asset_transfer_kb'])

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--repeats', type=int, default=3); ap.add_argument('--output', required=True)
    args = ap.parse_args()
    srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{srv.server_port}/'
    rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        for prof in PROFILES:
            for rep in range(1, args.repeats + 1):
                ctx = browser.new_context()  # fresh context = empty HTTP cache
                page = ctx.new_page(); cdp = ctx.new_cdp_session(page); cdp.send('Network.enable')
                page.goto(url, wait_until='load')
                cold = run_once(page, cdp, prof)  # first load in this context: cold
                warm = run_once(page, cdp, prof)  # reload: HTTP cache (server sends Last-Modified only)
                for kind, r in (('cold', cold), ('warm', warm)):
                    rows.append(dict(profile=prof[0], repeat=rep, cache=kind, **r))
                    print(prof[0], rep, kind, round(r['init_ms']), 'ms', r['asset_transfer_kb'], 'KB', flush=True)
                ctx.close()
        meta = dict(browser=browser.version, profiles=PROFILES, mode='ai-main 640 numHands=2', note=__doc__)
        browser.close()
    srv.shutdown()
    out = Path(args.output); out.mkdir(parents=True, exist_ok=True)
    (out / 'raw.json').write_text(json.dumps(dict(meta=meta, rows=rows), indent=2))
    with (out / 'summary.csv').open('w') as f:
        f.write('profile,cache,init_ms_median,asset_transfer_kb_median\n')
        for prof in PROFILES:
            for kind in ('cold', 'warm'):
                rs = [r for r in rows if r['profile'] == prof[0] and r['cache'] == kind]
                f.write(f"{prof[0]},{kind},{statistics.median(r['init_ms'] for r in rs):.0f},{statistics.median(r['asset_transfer_kb'] or 0 for r in rs):.0f}\n")

if __name__ == '__main__':
    main()
