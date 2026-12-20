"""Non-blocking background H.264 MP4 recorder for server-side benchmark analysis.

Runs entirely on a dedicated background thread fed via a bounded queue so
MediaPipe inference FPS is unaffected (~0.05 ms memcpy on the hot path).
Draws detected 21 hand landmarks + Open/Close state + server timings onto
the exact decoded frame MediaPipe received, making WebRTC vs WebSocket visual
inspection effortless.
"""

from __future__ import annotations

import logging
import pathlib
import queue
import re
import threading
import time
from fractions import Fraction
from typing import Any

import av
import cv2
import numpy as np

logger = logging.getLogger("visionflow.recorder")

HAND_CONNECTIONS: tuple[tuple[int, int], ...] = (
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
)
FINGERTIPS = {4, 8, 12, 16, 20}
SAFE_NAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")


def sanitize_recording_name(name: str) -> str:
    cleaned = SAFE_NAME_RE.sub("_", name.strip()).strip("._-")
    if not cleaned:
        cleaned = f"run_{int(time.time())}"
    return cleaned[:96]


def _draw_annotations(
    bgr: np.ndarray,
    *,
    hands: list[dict[str, Any]],
    exercise: dict[str, Any],
    timings_ms: dict[str, float],
    seq: int,
    transport: str,
) -> np.ndarray:
    h, w = bgr.shape[:2]

    # Draw 21 hand landmarks (color-coded by handedness: Left=Teal, Right=Sky)
    for hand in hands:
        lms = hand.get("landmarks") or []
        if len(lms) < 21:
            continue
        is_right = hand.get("handedness") == "Right"
        color = (248, 189, 56) if is_right else (191, 212, 45)  # BGR sky / teal
        pts = [(int(lm[0] * w), int(lm[1] * h)) for lm in lms]
        for a, b in HAND_CONNECTIONS:
            cv2.line(bgr, pts[a], pts[b], color, 2, cv2.LINE_AA)
        for idx, pt in enumerate(pts):
            r = 4 if idx in FINGERTIPS else 2
            c = (11, 158, 245) if idx in FINGERTIPS else (255, 255, 255)
            cv2.circle(bgr, pt, r, c, -1, cv2.LINE_AA)

    # Top diagnostic strip with independent Left / Right state & reps
    cv2.rectangle(bgr, (0, 0), (w, 22), (15, 23, 42), -1)
    left_ex = exercise.get("left")
    right_ex = exercise.get("right")
    infer_ms = float(timings_ms.get("inference", 0.0))
    if left_ex and right_ex:
        l_st = left_ex.get("hand_state", "NO_HAND")[:4]
        r_st = right_ex.get("hand_state", "NO_HAND")[:4]
        text = (
            f"L:{l_st}({left_ex.get('openness', 0):.2f})#{left_ex.get('rep_count', 0)} "
            f"R:{r_st}({right_ex.get('openness', 0):.2f})#{right_ex.get('rep_count', 0)} "
            f"AI:{infer_ms:.0f}ms"
        )
    else:
        state = exercise.get("hand_state", "NO_HAND")
        openness = float(exercise.get("openness", 0.0))
        reps = int(exercise.get("rep_count", 0))
        text = (
            f"{transport.upper()} {w}x{h} #{seq} | "
            f"{state} ({openness:.2f}) R:{reps} | AI:{infer_ms:.1f}ms"
        )
    cv2.putText(
        bgr,
        text,
        (6, 15),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.38 if w < 420 else 0.48,
        (220, 245, 240),
        1,
        cv2.LINE_AA,
    )
    return bgr


class BackgroundVideoRecorder:
    """Thread-safe async H.264 MP4 recorder with drop-on-full backpressure."""

    def __init__(self, recordings_dir: pathlib.Path) -> None:
        self._dir = recordings_dir
        self._dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._active = False
        self._transport = "ws"
        self._filename: str | None = None
        self._filepath: pathlib.Path | None = None
        self._queue: queue.Queue[dict[str, Any] | None] | None = None
        self._thread: threading.Thread | None = None
        self._frames_written = 0
        self._frames_dropped = 0
        self._started_mono = 0.0

    @property
    def is_recording(self) -> bool:
        with self._lock:
            return self._active

    def start(self, recording_id: str, transport: str = "ws") -> str:
        # Finish any prior recording cleanly first
        if self.is_recording:
            self.stop()

        ts = time.strftime("%Y%m%d_%H%M%S", time.localtime())
        safe_id = sanitize_recording_name(recording_id)
        filename = f"{ts}_{safe_id}.mp4"
        filepath = self._dir / filename

        q: queue.Queue[dict[str, Any] | None] = queue.Queue(maxsize=90)
        t = threading.Thread(
            target=self._encoder_worker,
            args=(filepath, q, transport),
            name=f"mp4-rec-{safe_id[:16]}",
            daemon=True,
        )

        with self._lock:
            self._active = True
            self._transport = transport
            self._filename = filename
            self._filepath = filepath
            self._queue = q
            self._thread = t
            self._frames_written = 0
            self._frames_dropped = 0
            self._started_mono = time.monotonic()

        t.start()
        logger.info("Started server recording: %s", filename)
        return filename

    def enqueue(
        self,
        bgr: np.ndarray,
        hands: list[dict[str, Any]],
        exercise: dict[str, Any],
        timings_ms: dict[str, float],
        seq: int,
    ) -> None:
        with self._lock:
            if not self._active or self._queue is None:
                return
            q = self._queue
            rel_ts = time.monotonic() - self._started_mono

        item = {
            "bgr": bgr.copy(),
            "hands": hands,
            "exercise": dict(exercise),
            "timings_ms": dict(timings_ms),
            "seq": seq,
            "rel_ts": rel_ts,
        }
        try:
            q.put_nowait(item)
        except queue.Full:
            with self._lock:
                self._frames_dropped += 1

    def stop(self) -> dict[str, Any] | None:
        with self._lock:
            if not self._active:
                return None
            self._active = False
            q = self._queue
            t = self._thread
            filename = self._filename
            filepath = self._filepath
            self._queue = None
            self._thread = None

        if q is not None:
            try:
                q.put(None, timeout=1.0)
            except queue.Full:
                pass
        if t is not None:
            t.join(timeout=8.0)

        size_bytes = filepath.stat().st_size if (filepath and filepath.exists()) else 0
        if size_bytes == 0 and filepath and filepath.exists():
            filepath.unlink(missing_ok=True)
            return None

        info = {
            "filename": filename,
            "url": f"/api/recordings/{filename}",
            "frames": self._frames_written,
            "dropped": self._frames_dropped,
            "size_kb": round(size_bytes / 1024.0, 1),
        }
        logger.info(
            "Saved server recording: %s (%d frames, %.1f KB, %d dropped)",
            filename,
            info["frames"],
            info["size_kb"],
            info["dropped"],
        )
        return info

    def _encoder_worker(
        self,
        filepath: pathlib.Path,
        q: queue.Queue[dict[str, Any] | None],
        transport: str,
    ) -> None:
        container: av.container.OutputContainer | None = None
        stream: Any = None
        out_w = 0
        out_h = 0
        last_pts = -1
        time_base = Fraction(1, 1000)

        try:
            while True:
                item = q.get()
                if item is None:
                    break

                bgr: np.ndarray = item["bgr"]
                h, w = bgr.shape[:2]
                # H.264 yuv420p requires even dimensions
                even_w = w - (w % 2)
                even_h = h - (h % 2)
                if even_w < 2 or even_h < 2:
                    continue

                if container is None:
                    out_w, out_h = even_w, even_h
                    container = av.open(
                        str(filepath),
                        mode="w",
                        options={"movflags": "faststart"},
                    )
                    stream = container.add_stream("libx264", rate=30)
                    stream.width = out_w
                    stream.height = out_h
                    stream.pix_fmt = "yuv420p"
                    stream.time_base = time_base
                    stream.options = {"preset": "ultrafast", "crf": "26"}

                if bgr.shape[1] != out_w or bgr.shape[0] != out_h:
                    bgr = cv2.resize(bgr, (out_w, out_h), interpolation=cv2.INTER_AREA)

                annotated = _draw_annotations(
                    bgr,
                    hands=item["hands"],
                    exercise=item["exercise"],
                    timings_ms=item["timings_ms"],
                    seq=item["seq"],
                    transport=transport,
                )

                vf = av.VideoFrame.from_ndarray(annotated, format="bgr24")
                pts = max(last_pts + 1, int(item["rel_ts"] * 1000))
                last_pts = pts
                vf.pts = pts
                vf.time_base = time_base

                for pkt in stream.encode(vf):
                    container.mux(pkt)
                self._frames_written += 1

            if container is not None and stream is not None:
                for pkt in stream.encode():
                    container.mux(pkt)
        except Exception as exc:
            logger.warning("Recorder worker error (%s): %s", filepath.name, exc)
        finally:
            if container is not None:
                try:
                    container.close()
                except Exception:
                    pass
