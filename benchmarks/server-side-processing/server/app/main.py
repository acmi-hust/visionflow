"""FastAPI server for VisionFlow Week 1 Server-side AI Processing Benchmark."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import pathlib
import time

os.environ.setdefault("MPLCONFIGDIR", "/tmp/visionflow-mpl")
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from download_model import ensure_model

from .ice import get_ice_servers
from .processor import HandSessionProcessor, pack_binary_result
from .recorder import BackgroundVideoRecorder
from .telemetry import ServerTelemetry
from .webrtc_handler import WebRtcManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("visionflow.benchmark")

BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
CLIENT_DIST_DIR = pathlib.Path(
    os.environ.get("CLIENT_DIST_DIR", str(BASE_DIR.parent / "client" / "dist"))
)
RUNS_FILE = pathlib.Path(
    os.environ.get("BENCHMARK_RUNS_FILE", str(BASE_DIR / "data" / "benchmark-runs.jsonl"))
)
RECORDINGS_DIR = pathlib.Path(
    os.environ.get("BENCHMARK_RECORDINGS_DIR", str(BASE_DIR / "data" / "recordings"))
)

telemetry = ServerTelemetry()
model_path: pathlib.Path | None = None
# Thread pool sized to logical CPUs (MediaPipe C++ releases GIL)
MAX_WORKERS = int(os.environ.get("INFERENCE_WORKERS", str(max(2, (os.cpu_count() or 4)))))
executor = ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="mp-worker")
webrtc_manager = WebRtcManager(
    telemetry=telemetry, executor=executor, recordings_dir=RECORDINGS_DIR
)

# Persisted numeric benchmark runs (loaded from JSONL on startup, appended on POST)
benchmark_runs: deque[dict[str, Any]] = deque(maxlen=500)


def _load_saved_runs() -> None:
    if not RUNS_FILE.exists():
        return
    loaded = 0
    try:
        with RUNS_FILE.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    benchmark_runs.append(json.loads(line))
                    loaded += 1
                except json.JSONDecodeError:
                    continue
        if loaded:
            logger.info("Loaded %d persisted benchmark runs from %s", loaded, RUNS_FILE)
    except OSError as exc:
        logger.warning("Could not load benchmark runs from %s: %s", RUNS_FILE, exc)


def _append_run_to_disk(entry: dict[str, Any]) -> None:
    try:
        RUNS_FILE.parent.mkdir(parents=True, exist_ok=True)
        with RUNS_FILE.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError as exc:
        logger.warning("Could not persist benchmark run to %s: %s", RUNS_FILE, exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global model_path
    _load_saved_runs()
    model_path = ensure_model()
    logger.info(
        "Server ready on %s (%s, %d logical CPUs, %d inference workers)",
        telemetry.server_info["hostname"],
        telemetry.server_info["cpu_model"],
        telemetry.server_info["cpu_cores_logical"],
        MAX_WORKERS,
    )
    yield
    await webrtc_manager.close_all()
    executor.shutdown(wait=False)


app = FastAPI(
    title="VisionFlow W1 Benchmark — Server-side Processing",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "model_loaded": model_path is not None and model_path.exists(),
        "telemetry": telemetry.snapshot(),
    }


@app.get("/api/info")
async def info() -> dict[str, Any]:
    return {
        "server": telemetry.server_info,
        "telemetry": telemetry.snapshot(),
        "inference_workers": MAX_WORKERS,
        "saved_runs_count": len(benchmark_runs),
    }


@app.post("/api/benchmark-runs")
async def save_benchmark_run(payload: dict[str, Any]) -> JSONResponse:
    """Persist benchmark run summary to memory and disk (JSONL)."""
    allowed_keys = {
        "iteration",
        "label",
        "device_type",
        "user_agent",
        "viewport",
        "duration_s",
        "config",
        "metrics",
        "server_host",
        "recording",
    }
    sanitized = {k: v for k, v in payload.items() if k in allowed_keys}
    sanitized["recorded_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    sanitized["server_info"] = telemetry.server_info
    benchmark_runs.append(sanitized)
    _append_run_to_disk(sanitized)
    return JSONResponse({"status": "saved", "count": len(benchmark_runs)})


@app.get("/api/benchmark-runs")
async def list_benchmark_runs() -> dict[str, Any]:
    return {"runs": list(benchmark_runs), "file": str(RUNS_FILE)}


@app.get("/api/recordings")
async def list_recordings() -> dict[str, Any]:
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for f in sorted(
        RECORDINGS_DIR.glob("*.mp4"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    ):
        st = f.stat()
        items.append(
            {
                "filename": f.name,
                "url": f"/api/recordings/{f.name}",
                "size_kb": round(st.st_size / 1024.0, 1),
                "modified_at": time.strftime(
                    "%Y-%m-%dT%H:%M:%SZ", time.gmtime(st.st_mtime)
                ),
            }
        )
    return {"recordings": items, "dir": str(RECORDINGS_DIR)}


@app.get("/api/recordings/{filename}")
async def get_recording(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename or not filename.endswith(".mp4"):
        return JSONResponse({"error": "Invalid filename"}, status_code=400)
    target = (RECORDINGS_DIR / filename).resolve()
    if not str(target).startswith(str(RECORDINGS_DIR.resolve())) or not target.is_file():
        return JSONResponse({"error": "Recording not found"}, status_code=404)
    return FileResponse(target, media_type="video/mp4", filename=filename)


@app.get("/api/webrtc/ice-servers")
async def webrtc_ice_servers() -> JSONResponse:
    """Mint short-lived STUN/TURN credentials for browser RTCPeerConnection."""
    loop = asyncio.get_running_loop()
    servers, turn_enabled = await loop.run_in_executor(executor, get_ice_servers)
    return JSONResponse({"iceServers": servers, "turn_enabled": turn_enabled})


@app.post("/api/webrtc/offer")
async def webrtc_offer(payload: dict[str, Any]) -> JSONResponse:
    if model_path is None:
        return JSONResponse({"error": "Model not initialized"}, status_code=503)
    try:
        answer = await webrtc_manager.handle_offer(payload, model_path)
        return JSONResponse(answer)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except Exception as exc:
        logger.warning("WebRTC offer failed: %s", exc)
        return JSONResponse({"error": str(exc)}, status_code=500)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    if model_path is None:
        await websocket.close(code=1011, reason="Model not initialized")
        return

    await websocket.accept()
    active = telemetry.client_connected()
    logger.info("WS client connected (active=%d)", active)

    loop = asyncio.get_running_loop()
    processor = await loop.run_in_executor(
        executor, HandSessionProcessor, model_path, 1
    )
    recorder = BackgroundVideoRecorder(RECORDINGS_DIR)

    # v4: 1-slot latest-frame-wins buffer so pipelined frames never queue up under jitter
    pending_frame: list[bytes | None] = [None]
    frame_ready = asyncio.Event()
    stop_event = asyncio.Event()
    stale_dropped = 0

    async def inference_worker() -> None:
        while not stop_event.is_set():
            await frame_ready.wait()
            frame_ready.clear()
            raw_bytes = pending_frame[0]
            pending_frame[0] = None
            if raw_bytes is None:
                continue
            try:
                result = await loop.run_in_executor(
                    executor, processor.process_frame, raw_bytes, recorder
                )
                telemetry.record_frame()
                packet = pack_binary_result(result, telemetry.snapshot())
                await websocket.send_bytes(packet)
            except ValueError as exc:
                await websocket.send_json({"type": "error", "message": str(exc)})
            except Exception:
                break

    worker_task = asyncio.create_task(inference_worker())

    try:
        await websocket.send_json(
            {
                "type": "ready",
                "server_info": telemetry.server_info,
                "telemetry": telemetry.snapshot(),
            }
        )

        while True:
            message = await websocket.receive()
            msg_type = message.get("type")
            if msg_type == "websocket.disconnect":
                break

            raw_bytes = message.get("bytes")
            if raw_bytes is not None:
                if pending_frame[0] is not None:
                    stale_dropped += 1
                pending_frame[0] = raw_bytes
                frame_ready.set()
                continue

            text_data = message.get("text")
            if text_data is not None:
                try:
                    cmd = json.loads(text_data)
                except json.JSONDecodeError:
                    continue
                action = cmd.get("type")
                if action == "reset_reps":
                    processor.reset_reps()
                    await websocket.send_json({"type": "reps_reset"})
                elif action == "start_recording":
                    rec_id = str(cmd.get("recording_id") or "ws_run")
                    fname = recorder.start(rec_id, transport="ws")
                    await websocket.send_json(
                        {"type": "recording_started", "filename": fname}
                    )
                elif action == "stop_recording":
                    info = await loop.run_in_executor(executor, recorder.stop)
                    if info:
                        await websocket.send_json(
                            {"type": "recording_saved", "recording": info}
                        )
                elif action == "ping":
                    await websocket.send_json(
                        {
                            "type": "pong",
                            "client_ts": cmd.get("client_ts"),
                            "server_ts_ms": round(time.time() * 1000.0, 2),
                            "server": telemetry.snapshot(),
                        }
                    )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("WS session ended with error: %s", type(exc).__name__)
    finally:
        stop_event.set()
        frame_ready.set()
        worker_task.cancel()
        try:
            await worker_task
        except (asyncio.CancelledError, Exception):
            pass
        await loop.run_in_executor(executor, recorder.stop)
        await loop.run_in_executor(executor, processor.close)
        active = telemetry.client_disconnected()
        logger.info("WS client disconnected (active=%d, stale_dropped=%d)", active, stale_dropped)


# Serve built Vue 3 client when available (single-origin HTTPS deployment)
if CLIENT_DIST_DIR.exists() and (CLIENT_DIST_DIR / "index.html").exists():
    assets_dir = CLIENT_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        candidate = (CLIENT_DIST_DIR / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(CLIENT_DIST_DIR.resolve()))
        ):
            return FileResponse(candidate)
        return FileResponse(CLIENT_DIST_DIR / "index.html")
