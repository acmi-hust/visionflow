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

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from download_model import ensure_model

from .processor import HandSessionProcessor
from .telemetry import ServerTelemetry

# BRD §3.5: Never log frames, landmarks, or PII
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("visionflow.benchmark")

BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
CLIENT_DIST_DIR = pathlib.Path(
    os.environ.get("CLIENT_DIST_DIR", str(BASE_DIR.parent / "client" / "dist"))
)

telemetry = ServerTelemetry()
model_path: pathlib.Path | None = None
# Thread pool sized to logical CPUs (MediaPipe C++ releases GIL)
MAX_WORKERS = int(os.environ.get("INFERENCE_WORKERS", str(max(2, (os.cpu_count() or 4)))))
executor = ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="mp-worker")

# Ephemeral in-memory numeric benchmark summaries (no images, no landmarks, no PII)
benchmark_runs: deque[dict[str, Any]] = deque(maxlen=50)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global model_path
    model_path = ensure_model()
    logger.info(
        "Server ready on %s (%s, %d logical CPUs, %d inference workers)",
        telemetry.server_info["hostname"],
        telemetry.server_info["cpu_model"],
        telemetry.server_info["cpu_cores_logical"],
        MAX_WORKERS,
    )
    yield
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
        "privacy_policy": {
            "stores_frames": False,
            "logs_frames_or_landmarks": False,
            "requires_explicit_consent": True,
            "skeleton_only_blocks_upload": True,
        },
    }


@app.post("/api/benchmark-runs")
async def save_benchmark_run(payload: dict[str, Any]) -> JSONResponse:
    """Store anonymous numeric benchmark summary in memory for cross-device collection."""
    allowed_keys = {
        "label",
        "device_type",
        "user_agent",
        "viewport",
        "duration_s",
        "config",
        "metrics",
        "server_host",
    }
    sanitized = {k: v for k, v in payload.items() if k in allowed_keys}
    sanitized["recorded_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    sanitized["server_info"] = telemetry.server_info
    benchmark_runs.append(sanitized)
    return JSONResponse({"status": "saved", "count": len(benchmark_runs)})


@app.get("/api/benchmark-runs")
async def list_benchmark_runs() -> dict[str, Any]:
    return {"runs": list(benchmark_runs)}


@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    consent: int = Query(default=0),
) -> None:
    # BRD §4.2: Server-side processing is ONLY permitted with explicit user consent
    if consent != 1:
        await websocket.close(code=4003, reason="Explicit upload consent required (BRD 4.2)")
        return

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
                try:
                    result = await loop.run_in_executor(
                        executor, processor.process_frame, raw_bytes
                    )
                    telemetry.record_frame()
                    result["server"] = telemetry.snapshot()
                    await websocket.send_json(result)
                except ValueError as exc:
                    await websocket.send_json({"type": "error", "message": str(exc)})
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
        await loop.run_in_executor(executor, processor.close)
        active = telemetry.client_disconnected()
        logger.info("WS client disconnected (active=%d)", active)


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
