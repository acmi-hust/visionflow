"""WebRTC (UDP SRTP video + unordered DataChannel) handler for v6 benchmark."""

from __future__ import annotations

import asyncio
import json
import logging
import pathlib
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import av
from aiortc import (
    RTCConfiguration,
    RTCDataChannel,
    RTCPeerConnection,
    RTCSessionDescription,
)
from aiortc.mediastreams import MediaStreamError

from .ice import get_ice_servers, to_aiortc_ice_servers
from .processor import HandSessionProcessor, pack_binary_result
from .recorder import BackgroundVideoRecorder
from .telemetry import ServerTelemetry

logger = logging.getLogger("visionflow.webrtc")


class WebRtcManager:
    """Manages active aiortc peer connections for UDP video -> MediaPipe -> DataChannel VFR1."""

    def __init__(
        self,
        telemetry: ServerTelemetry,
        executor: ThreadPoolExecutor,
        recordings_dir: pathlib.Path,
    ) -> None:
        self._telemetry = telemetry
        self._executor = executor
        self._recordings_dir = recordings_dir
        self._pcs: dict[str, RTCPeerConnection] = {}

    async def handle_offer(
        self,
        payload: dict[str, Any],
        model_path: pathlib.Path,
    ) -> dict[str, Any]:
        sdp = payload.get("sdp")
        sdp_type = payload.get("type", "offer")
        if not isinstance(sdp, str) or not sdp:
            raise ValueError("Missing SDP offer")

        cfg = {
            "filter_mode": int(payload.get("filter_mode", 0)),
            "max_hands": 2 if int(payload.get("max_hands", 1)) == 2 else 1,
            "target_fps": max(5, min(30, int(payload.get("target_fps", 15)))),
            "return_processed": bool(payload.get("return_processed", False)),
        }

        session_id = uuid.uuid4().hex[:8]
        loop = asyncio.get_running_loop()
        raw_ice, turn_enabled = await loop.run_in_executor(self._executor, get_ice_servers)
        pc = RTCPeerConnection(
            configuration=RTCConfiguration(iceServers=to_aiortc_ice_servers(raw_ice))
        )
        self._pcs[session_id] = pc

        processor = await loop.run_in_executor(
            self._executor, HandSessionProcessor, model_path, cfg["max_hands"]
        )
        recorder = BackgroundVideoRecorder(self._recordings_dir)

        active = self._telemetry.client_connected()
        logger.info(
            "WebRTC session %s created (active=%d, turn=%s)",
            session_id,
            active,
            turn_enabled,
        )

        channel_ref: list[RTCDataChannel | None] = [None]
        stop_evt = asyncio.Event()
        tasks: list[asyncio.Task[Any]] = []
        cleaned_up = False

        async def cleanup() -> None:
            nonlocal cleaned_up
            if cleaned_up:
                return
            cleaned_up = True
            stop_evt.set()
            for t in tasks:
                t.cancel()
            for t in tasks:
                try:
                    await t
                except (asyncio.CancelledError, Exception):
                    pass
            self._pcs.pop(session_id, None)
            try:
                await pc.close()
            except Exception:
                pass
            await loop.run_in_executor(self._executor, recorder.stop)
            await loop.run_in_executor(self._executor, processor.close)
            rem = self._telemetry.client_disconnected()
            logger.info("WebRTC session %s closed (active=%d)", session_id, rem)

        @pc.on("connectionstatechange")
        async def on_connectionstatechange() -> None:
            state = pc.connectionState
            logger.info("WebRTC session %s state -> %s", session_id, state)
            if state in ("failed", "closed", "disconnected"):
                await cleanup()

        @pc.on("datachannel")
        def on_datachannel(channel: RTCDataChannel) -> None:
            if channel.label == "landmarks" or channel_ref[0] is None:
                channel_ref[0] = channel
            logger.info("WebRTC session %s datachannel '%s' attached", session_id, channel.label)

            def send_ready() -> None:
                if channel.readyState == "open" and channel.label == "landmarks":
                    channel.send(
                        json.dumps(
                            {
                                "type": "ready",
                                "server_info": self._telemetry.server_info,
                                "telemetry": self._telemetry.snapshot(),
                            }
                        )
                    )

            if channel.readyState == "open":
                send_ready()
            else:
                channel.on("open")(send_ready)

            @channel.on("message")
            def on_message(message: Any) -> None:
                if not isinstance(message, str):
                    return
                try:
                    cmd = json.loads(message)
                except json.JSONDecodeError:
                    return
                action = cmd.get("type")
                if action == "ping":
                    if channel.readyState == "open":
                        channel.send(
                            json.dumps(
                                {
                                    "type": "pong",
                                    "client_ts": cmd.get("client_ts"),
                                    "server_ts_ms": round(time.time() * 1000.0, 2),
                                }
                            )
                        )
                elif action == "config":
                    if "filter_mode" in cmd:
                        cfg["filter_mode"] = int(cmd["filter_mode"])
                    if "max_hands" in cmd:
                        cfg["max_hands"] = 2 if int(cmd["max_hands"]) == 2 else 1
                    if "target_fps" in cmd:
                        cfg["target_fps"] = max(5, min(30, int(cmd["target_fps"])))
                    if "return_processed" in cmd:
                        cfg["return_processed"] = bool(cmd["return_processed"])
                elif action == "reset_reps":
                    processor.reset_reps()
                    if channel.readyState == "open":
                        channel.send(json.dumps({"type": "reps_reset"}))
                elif action == "start_recording":
                    rec_id = str(cmd.get("recording_id") or f"webrtc_{session_id}")
                    fname = recorder.start(rec_id, transport="webrtc")
                    if channel.readyState == "open":
                        channel.send(
                            json.dumps({"type": "recording_started", "filename": fname})
                        )
                elif action == "stop_recording":
                    async def _finish_rec() -> None:
                        info = await loop.run_in_executor(self._executor, recorder.stop)
                        if info and channel.readyState == "open":
                            channel.send(
                                json.dumps({"type": "recording_saved", "recording": info})
                            )

                    asyncio.create_task(_finish_rec())

        @pc.on("track")
        def on_track(track: Any) -> None:
            if track.kind != "video":
                return

            latest_frame: list[av.VideoFrame | None] = [None]
            frame_ready = asyncio.Event()

            async def reader_loop() -> None:
                # Continuously drain aiortc jitter buffer (latest-frame-wins)
                try:
                    while not stop_evt.is_set():
                        frame = await track.recv()
                        latest_frame[0] = frame
                        frame_ready.set()
                except MediaStreamError:
                    pass
                except asyncio.CancelledError:
                    pass
                except Exception as exc:
                    logger.warning("WebRTC reader error (%s): %s", session_id, type(exc).__name__)

            async def inference_loop() -> None:
                seq = 0
                last_proc_ts = 0.0
                logged_shape = False
                try:
                    while not stop_evt.is_set():
                        await frame_ready.wait()
                        frame_ready.clear()
                        frame = latest_frame[0]
                        latest_frame[0] = None
                        if frame is None:
                            continue

                        min_interval = 1.0 / max(1, cfg["target_fps"])
                        now = time.perf_counter()
                        if now - last_proc_ts < min_interval * 0.85:
                            continue
                        last_proc_ts = now

                        t_dec0 = time.perf_counter()
                        bgr = await loop.run_in_executor(
                            self._executor,
                            lambda f=frame: f.to_ndarray(format="bgr24"),
                        )
                        decode_ms = (time.perf_counter() - t_dec0) * 1000.0
                        if not logged_shape:
                            logged_shape = True
                            logger.info(
                                "WebRTC session %s incoming video frame shape=%dx%d",
                                session_id,
                                int(bgr.shape[1]),
                                int(bgr.shape[0]),
                            )

                        seq += 1
                        result = await loop.run_in_executor(
                            self._executor,
                            lambda arr=bgr, s=seq, d=decode_ms, c=dict(cfg): processor.process_bgr(
                                arr,
                                seq=s,
                                client_send_ms=0.0,
                                filter_mode=c["filter_mode"],
                                return_processed=c["return_processed"],
                                max_hands=c["max_hands"],
                                decode_ms=d,
                                max_return_edge=320 if c["return_processed"] else 0,
                                recorder=recorder,
                            ),
                        )
                        self._telemetry.record_frame()

                        ch = channel_ref[0]
                        if ch is not None and ch.readyState == "open":
                            packet = pack_binary_result(result, self._telemetry.snapshot())
                            # Guard against SCTP max message size (16 KB safe cap)
                            if len(packet) <= 16000:
                                ch.send(packet)
                except asyncio.CancelledError:
                    pass
                except Exception as exc:
                    logger.warning("WebRTC inference error (%s): %s", session_id, type(exc).__name__)

            tasks.append(asyncio.create_task(reader_loop()))
            tasks.append(asyncio.create_task(inference_loop()))

        offer = RTCSessionDescription(sdp=sdp, type=sdp_type)
        await pc.setRemoteDescription(offer)
        answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)

        # Wait briefly for ICE gathering (STUN + TURN relay) to finish
        for _ in range(60):
            if pc.iceGatheringState == "complete":
                break
            await asyncio.sleep(0.05)

        return {
            "session_id": session_id,
            "sdp": pc.localDescription.sdp,
            "type": pc.localDescription.type,
        }

    async def close_all(self) -> None:
        pcs = list(self._pcs.values())
        self._pcs.clear()
        await asyncio.gather(*(pc.close() for pc in pcs), return_exceptions=True)
