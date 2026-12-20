"""Server hardware info and lightweight rolling CPU/RAM telemetry."""

from __future__ import annotations

import os
import platform
import socket
import subprocess
import threading
import time
from typing import Any

import mediapipe as mp
import psutil


def _detect_cpu_model() -> str:
    sys_name = platform.system()
    if sys_name == "Darwin":
        try:
            out = subprocess.check_output(
                ["sysctl", "-n", "machdep.cpu.brand_string"],
                text=True,
                timeout=2,
            ).strip()
            if out:
                return out
        except Exception:
            pass
    elif sys_name == "Linux":
        try:
            with open("/proc/cpuinfo", "r", encoding="utf-8") as fh:
                for line in fh:
                    if line.lower().startswith("model name"):
                        return line.split(":", 1)[1].strip()
        except Exception:
            pass
    return platform.processor() or platform.machine()


class ServerTelemetry:
    """Caches system & process CPU/RAM samples every 500ms to avoid per-frame overhead."""

    def __init__(self, sample_interval_s: float = 0.5) -> None:
        self._proc = psutil.Process(os.getpid())
        self._lock = threading.Lock()
        self._sample_interval_s = sample_interval_s
        self._last_sample_ts = 0.0
        self._active_clients = 0
        self._total_frames = 0
        self._logical_cpus = psutil.cpu_count(logical=True) or 1
        self._physical_cpus = psutil.cpu_count(logical=False) or self._logical_cpus

        # Prime psutil counters
        psutil.cpu_percent(interval=None)
        self._proc.cpu_percent(interval=None)

        vm = psutil.virtual_memory()
        self._cached: dict[str, Any] = {
            "cpu_percent": 0.0,
            "process_cpu_percent": 0.0,
            "process_cpu_normalized_percent": 0.0,
            "ram_mb": round(self._proc.memory_info().rss / (1024 * 1024), 1),
            "system_ram_used_mb": round(vm.used / (1024 * 1024), 1),
            "system_ram_total_mb": round(vm.total / (1024 * 1024), 1),
            "system_ram_percent": round(vm.percent, 1),
        }

        self.server_info: dict[str, Any] = {
            "hostname": socket.gethostname(),
            "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
            "cpu_model": _detect_cpu_model(),
            "cpu_cores_physical": self._physical_cpus,
            "cpu_cores_logical": self._logical_cpus,
            "total_ram_gb": round(vm.total / (1024**3), 1),
            "python_version": platform.python_version(),
            "mediapipe_version": getattr(mp, "__version__", "unknown"),
            "inference_backend": "MediaPipe HandLandmarker (CPU / TFLite float16)",
        }

    def client_connected(self) -> int:
        with self._lock:
            self._active_clients += 1
            return self._active_clients

    def client_disconnected(self) -> int:
        with self._lock:
            self._active_clients = max(0, self._active_clients - 1)
            return self._active_clients

    def record_frame(self) -> None:
        with self._lock:
            self._total_frames += 1

    @property
    def active_clients(self) -> int:
        with self._lock:
            return self._active_clients

    def snapshot(self) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            if now - self._last_sample_ts >= self._sample_interval_s:
                sys_cpu = psutil.cpu_percent(interval=None)
                proc_cpu = self._proc.cpu_percent(interval=None)
                proc_rss_mb = self._proc.memory_info().rss / (1024 * 1024)
                vm = psutil.virtual_memory()
                self._cached = {
                    "cpu_percent": round(sys_cpu, 1),
                    "process_cpu_percent": round(proc_cpu, 1),
                    "process_cpu_normalized_percent": round(
                        min(100.0, proc_cpu / self._logical_cpus), 1
                    ),
                    "ram_mb": round(proc_rss_mb, 1),
                    "system_ram_used_mb": round(vm.used / (1024 * 1024), 1),
                    "system_ram_total_mb": round(vm.total / (1024 * 1024), 1),
                    "system_ram_percent": round(vm.percent, 1),
                }
                self._last_sample_ts = now

            return {
                **self._cached,
                "active_clients": self._active_clients,
                "total_frames": self._total_frames,
            }
