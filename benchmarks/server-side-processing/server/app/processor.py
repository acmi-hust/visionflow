"""Per-session OpenCV image processor + MediaPipe Hand Landmarker (21 landmarks)."""

from __future__ import annotations

import math
import pathlib
import struct
import threading
import time
from dataclasses import dataclass
from typing import Any

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

# Client -> Server binary frame header: little-endian 24 bytes
#   seq: uint32 (4B)
#   client_send_ms: float64 (8B)
#   flags: uint32 (4B)
#   width: uint16 (2B)
#   height: uint16 (2B)
#   reserved: uint32 (4B)
HEADER_STRUCT = struct.Struct("<IdIHHI")
HEADER_SIZE = HEADER_STRUCT.size

# Server -> Client binary response header ("VFR1"): little-endian 68 bytes
RESP_MAGIC = 0x31524656  # 'VFR1'
RESP_HEADER_STRUCT = struct.Struct("<IId5f4fHBBHfBBI")
RESP_HAND_STRUCT = struct.Struct("<Bf63f")

HAND_STATE_TO_CODE = {
    "NO_HAND": 0,
    "OPEN": 1,
    "CLOSED": 2,
    "PARTIAL": 3,
}
HANDEDNESS_TO_CODE = {
    "Unknown": 0,
    "Left": 1,
    "Right": 2,
}

FILTER_NONE = 0
FILTER_GRAYSCALE = 1
FILTER_CLAHE = 2
FILTER_EDGES = 3

FLAG_FILTER_MASK = 0x07
FLAG_RETURN_PROCESSED = 1 << 3
FLAG_MAX_HANDS_2 = 1 << 4


@dataclass(slots=True)
class FrameHeader:
    seq: int
    client_send_ms: float
    filter_mode: int
    return_processed: bool
    max_hands: int
    width: int
    height: int


def parse_frame_packet(payload: bytes) -> tuple[FrameHeader, bytes]:
    if len(payload) <= HEADER_SIZE:
        raise ValueError(f"Frame packet too small ({len(payload)} bytes)")
    seq, client_send_ms, flags, width, height, _reserved = HEADER_STRUCT.unpack_from(
        payload, 0
    )
    header = FrameHeader(
        seq=seq,
        client_send_ms=client_send_ms,
        filter_mode=flags & FLAG_FILTER_MASK,
        return_processed=bool(flags & FLAG_RETURN_PROCESSED),
        max_hands=2 if (flags & FLAG_MAX_HANDS_2) else 1,
        width=width,
        height=height,
    )
    return header, payload[HEADER_SIZE:]


class OpenCloseCounter:
    """Lightweight BRD §3.4 Hand Open-Close state machine with EMA smoothing & hysteresis."""

    def __init__(self) -> None:
        self._ema_ratio: float | None = None
        self._state: str = "NO_HAND"
        self._phase: str = "IDLE"  # IDLE -> OPEN -> CLOSED (counts rep on reopen)
        self.rep_count: int = 0

    def reset(self) -> None:
        self._ema_ratio = None
        self._state = "NO_HAND"
        self._phase = "IDLE"
        self.rep_count = 0

    def update(
        self,
        landmarks: list[list[float]] | None,
        frame_w: int = 1,
        frame_h: int = 1,
    ) -> dict[str, Any]:
        if not landmarks or len(landmarks) < 21:
            # BRD §3.4: Pause evaluation when tracking is lost
            self._state = "NO_HAND"
            return {
                "hand_state": "NO_HAND",
                "openness": 0.0,
                "rep_count": self.rep_count,
                "tracking_valid": False,
            }

        sx = float(max(1, frame_w))
        sy = float(max(1, frame_h))
        wrist = landmarks[0]
        middle_mcp = landmarks[9]
        palm_scale = math.hypot(
            (middle_mcp[0] - wrist[0]) * sx,
            (middle_mcp[1] - wrist[1]) * sy,
        )
        if palm_scale < 1e-4:
            self._state = "NO_HAND"
            return {
                "hand_state": "NO_HAND",
                "openness": 0.0,
                "rep_count": self.rep_count,
                "tracking_valid": False,
            }

        tip_indices = (8, 12, 16, 20)
        avg_tip_dist = sum(
            math.hypot(
                (landmarks[i][0] - wrist[0]) * sx,
                (landmarks[i][1] - wrist[1]) * sy,
            )
            for i in tip_indices
        ) / len(tip_indices)
        ratio = avg_tip_dist / palm_scale

        # EMA smoothing to suppress landmark jitter
        alpha = 0.45
        if self._ema_ratio is None:
            self._ema_ratio = ratio
        else:
            self._ema_ratio = alpha * ratio + (1.0 - alpha) * self._ema_ratio

        # Map ratio [1.05 .. 1.95] -> [0.0 .. 1.0]
        openness = max(0.0, min(1.0, (self._ema_ratio - 1.05) / 0.90))

        # Hysteresis thresholds
        if self._ema_ratio >= 1.72:
            self._state = "OPEN"
            if self._phase == "CLOSED":
                self.rep_count += 1
            self._phase = "OPEN"
        elif self._ema_ratio <= 1.24:
            self._state = "CLOSED"
            if self._phase == "OPEN":
                self._phase = "CLOSED"
        else:
            self._state = "PARTIAL"

        return {
            "hand_state": self._state,
            "openness": round(openness, 3),
            "rep_count": self.rep_count,
            "tracking_valid": True,
        }


class HandSessionProcessor:
    """Owns a dedicated MediaPipe HandLandmarker (VIDEO mode) for one WebSocket session."""

    def __init__(self, model_path: pathlib.Path, max_hands: int = 1) -> None:
        self._model_path = model_path
        self._max_hands = max_hands
        self._lock = threading.Lock()
        self._last_ts_ms = 0
        self._closed = False
        self._counter = OpenCloseCounter()
        self._clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
        self._landmarker = self._create_landmarker(max_hands)

    def _create_landmarker(self, max_hands: int) -> vision.HandLandmarker:
        options = vision.HandLandmarkerOptions(
            base_options=mp_python.BaseOptions(
                model_asset_path=str(self._model_path)
            ),
            running_mode=vision.RunningMode.VIDEO,
            num_hands=max_hands,
            min_hand_detection_confidence=0.5,
            min_hand_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )
        return vision.HandLandmarker.create_from_options(options)

    def reset_reps(self) -> None:
        with self._lock:
            self._counter.reset()

    def close(self) -> None:
        with self._lock:
            if not self._closed and self._landmarker is not None:
                self._landmarker.close()
                self._closed = True

    def _apply_filter(self, bgr: np.ndarray, filter_mode: int) -> np.ndarray:
        if filter_mode == FILTER_NONE:
            return bgr
        if filter_mode == FILTER_GRAYSCALE:
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
            return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
        if filter_mode == FILTER_CLAHE:
            lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            l_eq = self._clahe.apply(l_ch)
            return cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        if filter_mode == FILTER_EDGES:
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
            edges = cv2.Canny(gray, 70, 150)
            out = (bgr.astype(np.float32) * 0.45).astype(np.uint8)
            out[edges > 0] = (0, 235, 190)  # Teal-green highlight in BGR
            return out
        return bgr

    def process_bgr(
        self,
        bgr: np.ndarray,
        *,
        seq: int,
        client_send_ms: float,
        filter_mode: int = FILTER_NONE,
        return_processed: bool = False,
        max_hands: int = 1,
        decode_ms: float = 0.0,
        max_return_edge: int = 0,
        recorder: Any | None = None,
    ) -> dict[str, Any]:
        t_start = time.perf_counter()

        # 2. Image processing filter + BGR->RGB conversion
        processed_bgr = self._apply_filter(bgr, filter_mode)
        ai_source_bgr = bgr if filter_mode == FILTER_EDGES else processed_bgr
        rgb = np.ascontiguousarray(cv2.cvtColor(ai_source_bgr, cv2.COLOR_BGR2RGB))
        t_preprocess = time.perf_counter()

        # 3. MediaPipe Hand Landmarker inference
        with self._lock:
            if self._closed:
                raise RuntimeError("Session processor already closed")

            if max_hands != self._max_hands:
                self._landmarker.close()
                self._max_hands = max_hands
                self._landmarker = self._create_landmarker(self._max_hands)
                self._last_ts_ms = 0

            now_ms = int(time.monotonic() * 1000)
            ts_ms = max(now_ms, self._last_ts_ms + 1)
            self._last_ts_ms = ts_ms

            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            result = self._landmarker.detect_for_video(mp_image, ts_ms)

            hands: list[dict[str, Any]] = []
            for idx, hand_lms in enumerate(result.hand_landmarks):
                handedness = "Unknown"
                score = 0.0
                if idx < len(result.handedness) and result.handedness[idx]:
                    cat = result.handedness[idx][0]
                    handedness = cat.category_name or "Unknown"
                    score = round(float(cat.score), 3)
                coords = [
                    [round(lm.x, 4), round(lm.y, 4), round(lm.z, 4)]
                    for lm in hand_lms
                ]
                hands.append(
                    {
                        "handedness": handedness,
                        "score": score,
                        "landmarks": coords,
                    }
                )

            primary_landmarks = hands[0]["landmarks"] if hands else None
            exercise = self._counter.update(
                primary_landmarks, int(bgr.shape[1]), int(bgr.shape[0])
            )

        t_infer = time.perf_counter()

        # 4. Optional return of raw binary JPEG frame (zero Base64 bloat)
        processed_frame_bytes: bytes = b""
        if return_processed:
            enc_src = processed_bgr
            if max_return_edge > 0:
                h, w = processed_bgr.shape[:2]
                longest = max(h, w)
                if longest > max_return_edge:
                    scale = max_return_edge / longest
                    enc_src = cv2.resize(
                        processed_bgr,
                        (max(1, int(w * scale)), max(1, int(h * scale))),
                        interpolation=cv2.INTER_AREA,
                    )
            quality = 55 if max_return_edge > 0 else 60
            ok, enc = cv2.imencode(
                ".jpg", enc_src, [int(cv2.IMWRITE_JPEG_QUALITY), quality]
            )
            if ok:
                processed_frame_bytes = enc.tobytes()
        t_end = time.perf_counter()

        preprocess_ms = (t_preprocess - t_start) * 1000.0
        inference_ms = (t_infer - t_preprocess) * 1000.0
        encode_ms = (t_end - t_infer) * 1000.0
        total_ms = decode_ms + preprocess_ms + inference_ms + encode_ms

        timings_dict = {
            "decode": round(decode_ms, 2),
            "preprocess": round(preprocess_ms, 2),
            "inference": round(inference_ms, 2),
            "encode": round(encode_ms, 2),
            "total": round(total_ms, 2),
        }

        # Non-blocking background MP4 recording hook (~0.05 ms memcpy when active)
        if recorder is not None and recorder.is_recording:
            recorder.enqueue(processed_bgr, hands, exercise, timings_dict, seq)

        return {
            "type": "result",
            "seq": seq,
            "client_send_ms": client_send_ms,
            "server_ts_ms": round(time.time() * 1000.0, 2),
            "frame_shape": [int(bgr.shape[1]), int(bgr.shape[0])],
            "hands": hands,
            "exercise": exercise,
            "timings_ms": timings_dict,
            "processed_frame_bytes": processed_frame_bytes,
        }

    def process_frame(
        self, payload: bytes, recorder: Any | None = None
    ) -> dict[str, Any]:
        t0 = time.perf_counter()
        header, jpeg_bytes = parse_frame_packet(payload)

        # 1. Decode JPEG/WebP
        buf = np.frombuffer(jpeg_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Invalid image frame")
        decode_ms = (time.perf_counter() - t0) * 1000.0

        return self.process_bgr(
            bgr,
            seq=header.seq,
            client_send_ms=header.client_send_ms,
            filter_mode=header.filter_mode,
            return_processed=header.return_processed,
            max_hands=header.max_hands,
            decode_ms=decode_ms,
            recorder=recorder,
        )


def pack_binary_result(result: dict[str, Any], server_snap: dict[str, Any]) -> bytes:
    """Serialize AI result + server telemetry + optional raw JPEG into compact VFR1 binary."""
    timings = result["timings_ms"]
    exercise = result["exercise"]
    hands = result["hands"]
    frame_bytes: bytes = result.get("processed_frame_bytes") or b""

    num_hands = min(len(hands), 255)
    frame_mime_code = 1 if frame_bytes else 0  # 1 = image/jpeg

    header = RESP_HEADER_STRUCT.pack(
        RESP_MAGIC,
        int(result["seq"]),
        float(result["client_send_ms"]),
        float(timings["decode"]),
        float(timings["preprocess"]),
        float(timings["inference"]),
        float(timings["encode"]),
        float(timings["total"]),
        float(server_snap["cpu_percent"]),
        float(server_snap["process_cpu_percent"]),
        float(server_snap["process_cpu_normalized_percent"]),
        float(server_snap["ram_mb"]),
        int(server_snap["active_clients"]),
        HAND_STATE_TO_CODE.get(exercise["hand_state"], 0),
        1 if exercise["tracking_valid"] else 0,
        int(exercise["rep_count"]),
        float(exercise["openness"]),
        num_hands,
        frame_mime_code,
        len(frame_bytes),
    )

    parts = [header]
    for h in hands[:num_hands]:
        handed_code = HANDEDNESS_TO_CODE.get(h["handedness"], 0)
        flat_lms: list[float] = []
        for lm in h["landmarks"]:
            flat_lms.extend((float(lm[0]), float(lm[1]), float(lm[2])))
        parts.append(RESP_HAND_STRUCT.pack(handed_code, float(h["score"]), *flat_lms))

    if frame_bytes:
        parts.append(frame_bytes)

    return b"".join(parts)
