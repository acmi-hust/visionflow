"""Multi-client WebSocket load & concurrency benchmark for Issue #4.

Usage:
  uv run --python server/.venv/bin/python scripts/load_test.py \
      --url wss://hiep-macbook16.coho-mimosa.ts.net:8443/ws?consent=1 \
      --concurrency 1,2,4,8,12 \
      --duration 15 --fps 15 --width 480 --height 360 --quality 65
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import struct
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import websockets

HEADER_STRUCT = struct.Struct("<IdIHHI")
RESP_MAGIC_V1 = 0x31524656
RESP_MAGIC_V2 = 0x32524656
RESP_HEADER_STRUCT = struct.Struct("<IId5f4fHBBHfBBI")


def build_test_jpeg(
    width: int, height: int, quality: int, image_path: str | None
) -> bytes:
    if image_path and Path(image_path).is_file():
        img = cv2.imread(image_path)
        if img is None:
            raise RuntimeError(f"Could not read image: {image_path}")
        img = cv2.resize(img, (width, height), interpolation=cv2.INTER_AREA)
    else:
        # Synthetic textured image (simulates camera frame JPEG entropy)
        rng = np.random.default_rng(42)
        base = np.zeros((height, width, 3), dtype=np.uint8)
        y_grad = np.linspace(40, 200, height, dtype=np.uint8)[:, None]
        x_grad = np.linspace(30, 180, width, dtype=np.uint8)[None, :]
        base[:, :, 0] = y_grad
        base[:, :, 1] = x_grad
        base[:, :, 2] = 120
        noise = rng.integers(0, 35, size=(height, width, 3), dtype=np.uint8)
        img = cv2.add(base, noise)
        cv2.circle(img, (width // 2, height // 2), min(width, height) // 4, (220, 180, 150), -1)

    ok, enc = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise RuntimeError("Failed to JPEG-encode test frame")
    return enc.tobytes()


async def run_single_client(
    client_id: int,
    ws_url: str,
    jpeg_bytes: bytes,
    width: int,
    height: int,
    target_fps: float,
    duration_s: float,
    filter_mode: int,
    max_in_flight: int,
    return_processed: bool = False,
) -> dict[str, Any]:
    interval = 1.0 / target_fps
    e2e_ms: list[float] = []
    infer_ms: list[float] = []
    server_total_ms: list[float] = []
    server_cpu: list[float] = []
    server_proc_cpu: list[float] = []
    server_ram: list[float] = []
    hands_detected_frames = 0
    sent = 0
    received = 0
    skipped = 0
    up_bytes = 0
    down_bytes = 0
    in_flight = 0
    stop_evt = asyncio.Event()

    async with websockets.connect(ws_url, max_size=4 * 1024 * 1024) as ws:
        # Consume initial ready message
        ready_raw = await ws.recv()
        _ = json.loads(ready_raw)

        async def receiver() -> None:
            nonlocal received, down_bytes, in_flight, hands_detected_frames
            while not stop_evt.is_set() or in_flight > 0:
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
                except asyncio.TimeoutError:
                    if stop_evt.is_set():
                        break
                    continue
                except websockets.ConnectionClosed:
                    break
                now_ms = time.perf_counter() * 1000.0
                if isinstance(raw, (bytes, bytearray)) and len(raw) >= RESP_HEADER_STRUCT.size:
                    down_bytes += len(raw)
                    vals = RESP_HEADER_STRUCT.unpack_from(raw, 0)
                    if vals[0] in (RESP_MAGIC_V1, RESP_MAGIC_V2):
                        received += 1
                        in_flight = max(0, seq - vals[1])
                        e2e_ms.append(now_ms - vals[2])
                        infer_ms.append(vals[5])
                        server_total_ms.append(vals[7])
                        server_cpu.append(vals[8])
                        server_proc_cpu.append(vals[9])
                        server_ram.append(vals[11])
                        if vals[17] > 0:
                            hands_detected_frames += 1
                elif isinstance(raw, str):
                    down_bytes += len(raw.encode("utf-8"))
                    msg = json.loads(raw)
                    if msg.get("type") == "result":
                        received += 1
                        in_flight = max(0, in_flight - 1)
                        e2e = now_ms - msg["client_send_ms"]
                        e2e_ms.append(e2e)
                        infer_ms.append(msg["timings_ms"]["inference"])
                        server_total_ms.append(msg["timings_ms"]["total"])
                        srv = msg.get("server", {})
                        if srv:
                            server_cpu.append(srv["cpu_percent"])
                            server_proc_cpu.append(srv["process_cpu_percent"])
                            server_ram.append(srv["ram_mb"])
                        if msg.get("hands"):
                            hands_detected_frames += 1

        recv_task = asyncio.create_task(receiver())
        t_start = time.perf_counter()
        seq = 0
        next_tick = t_start

        while time.perf_counter() - t_start < duration_s:
            now = time.perf_counter()
            if now < next_tick:
                await asyncio.sleep(next_tick - now)
            next_tick += interval

            if in_flight >= max_in_flight:
                skipped += 1
                continue

            seq += 1
            send_ms = time.perf_counter() * 1000.0
            flags = (filter_mode & 0x07) | (8 if return_processed else 0)
            header = HEADER_STRUCT.pack(seq, send_ms, flags, width, height, 0)
            packet = header + jpeg_bytes
            await ws.send(packet)
            sent += 1
            in_flight += 1
            up_bytes += len(packet)

        stop_evt.set()
        await asyncio.wait_for(recv_task, timeout=5.0)
        elapsed = time.perf_counter() - t_start

    return {
        "client_id": client_id,
        "elapsed_s": elapsed,
        "sent": sent,
        "received": received,
        "skipped": skipped,
        "ai_fps": received / elapsed if elapsed > 0 else 0.0,
        "up_kbps": (up_bytes / 1024.0) / elapsed if elapsed > 0 else 0.0,
        "down_kbps": (down_bytes / 1024.0) / elapsed if elapsed > 0 else 0.0,
        "e2e_ms": e2e_ms,
        "infer_ms": infer_ms,
        "server_total_ms": server_total_ms,
        "server_cpu": server_cpu,
        "server_proc_cpu": server_proc_cpu,
        "server_ram": server_ram,
        "hands_detected_frames": hands_detected_frames,
    }


def pctl(vals: list[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return s[idx]


async def benchmark_level(
    n_clients: int,
    args: argparse.Namespace,
    jpeg_bytes: bytes,
) -> dict[str, Any]:
    tasks = [
        run_single_client(
            client_id=i,
            ws_url=args.url,
            jpeg_bytes=jpeg_bytes,
            width=args.width,
            height=args.height,
            target_fps=args.fps,
            duration_s=args.duration,
            filter_mode=args.filter_mode,
            max_in_flight=args.max_in_flight,
            return_processed=args.return_processed,
        )
        for i in range(n_clients)
    ]
    results = await asyncio.gather(*tasks)

    all_e2e = [v for r in results for v in r["e2e_ms"]]
    all_infer = [v for r in results for v in r["infer_ms"]]
    all_srv_tot = [v for r in results for v in r["server_total_ms"]]
    all_cpu = [v for r in results for v in r["server_cpu"]]
    all_proc_cpu = [v for r in results for v in r["server_proc_cpu"]]
    all_ram = [v for r in results for v in r["server_ram"]]

    avg_fps_per_client = statistics.mean(r["ai_fps"] for r in results)
    total_fps = sum(r["ai_fps"] for r in results)
    avg_up_kbps = statistics.mean(r["up_kbps"] for r in results)
    avg_down_kbps = statistics.mean(r["down_kbps"] for r in results)
    total_hands = sum(r["hands_detected_frames"] for r in results)
    total_recv = sum(r["received"] for r in results)

    return {
        "clients": n_clients,
        "per_client_ai_fps": round(avg_fps_per_client, 1),
        "aggregate_ai_fps": round(total_fps, 1),
        "e2e_avg_ms": round(statistics.mean(all_e2e), 1) if all_e2e else 0.0,
        "e2e_p50_ms": round(pctl(all_e2e, 50), 1),
        "e2e_p95_ms": round(pctl(all_e2e, 95), 1),
        "server_infer_avg_ms": round(statistics.mean(all_infer), 1) if all_infer else 0.0,
        "server_total_avg_ms": round(statistics.mean(all_srv_tot), 1) if all_srv_tot else 0.0,
        "server_sys_cpu_pct": round(statistics.mean(all_cpu), 1) if all_cpu else 0.0,
        "server_proc_cpu_pct": round(statistics.mean(all_proc_cpu), 1) if all_proc_cpu else 0.0,
        "server_ram_mb": round(max(all_ram), 1) if all_ram else 0.0,
        "uplink_kbps_per_client": round(avg_up_kbps, 1),
        "downlink_kbps_per_client": round(avg_down_kbps, 1),
        "frame_kb": round(len(jpeg_bytes) / 1024.0, 1),
        "hands_detected_pct": round((total_hands / max(1, total_recv)) * 100.0, 1),
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="VisionFlow W1 Server Concurrency Benchmark")
    parser.add_argument("--url", default="ws://127.0.0.1:8765/ws?consent=1")
    parser.add_argument("--concurrency", default="1,2,4,8", help="Comma-separated client counts")
    parser.add_argument("--duration", type=float, default=12.0)
    parser.add_argument("--fps", type=float, default=15.0)
    parser.add_argument("--width", type=int, default=480)
    parser.add_argument("--height", type=int, default=360)
    parser.add_argument("--quality", type=int, default=65)
    parser.add_argument("--filter-mode", type=int, default=0)
    parser.add_argument("--max-in-flight", type=int, default=1)
    parser.add_argument("--return-processed", action="store_true", help="Ask server to return filtered JPEG frame")
    parser.add_argument("--image", default=None, help="Optional path to a real hand JPEG/PNG")
    args = parser.parse_args()

    jpeg_bytes = build_test_jpeg(args.width, args.height, args.quality, args.image)
    levels = [int(x.strip()) for x in args.concurrency.split(",") if x.strip()]

    print(
        f"Target: {args.url} | Frame: {args.width}x{args.height} Q{args.quality} "
        f"({len(jpeg_bytes)/1024:.1f} KB) | Target FPS: {args.fps} | Duration: {args.duration}s"
    )
    print(
        "\n| Clients | AI FPS/client | Total AI FPS | E2E avg / p95 (ms) | Server Infer (ms) | Sys CPU % | Proc CPU % | RAM (MB) | Up / Down (KB/s) |"
    )
    print(
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"
    )

    rows = []
    for n in levels:
        row = await benchmark_level(n, args, jpeg_bytes)
        rows.append(row)
        print(
            f"| {row['clients']} | {row['per_client_ai_fps']} | {row['aggregate_ai_fps']} | "
            f"{row['e2e_avg_ms']} / {row['e2e_p95_ms']} | {row['server_infer_avg_ms']} | "
            f"{row['server_sys_cpu_pct']}% | {row['server_proc_cpu_pct']}% | {row['server_ram_mb']} | "
            f"{row['uplink_kbps_per_client']} / {row['downlink_kbps_per_client']} |",
            flush=True,
        )
        await asyncio.sleep(1.5)


if __name__ == "__main__":
    asyncio.run(main())
