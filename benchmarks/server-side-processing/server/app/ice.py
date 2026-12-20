"""ICE / Cloudflare Realtime TURN ephemeral credential provider for WebRTC."""

from __future__ import annotations

import json
import logging
import os
import pathlib
import threading
import time
import urllib.request
from typing import Any

from aiortc import RTCIceServer

logger = logging.getLogger("visionflow.ice")

DEFAULT_STUN_SERVERS: list[dict[str, Any]] = [
    {"urls": ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"]}
]

_ENV_FILE = pathlib.Path(__file__).resolve().parent.parent / ".env.turn"
_cache_lock = threading.Lock()
_cached_servers: list[dict[str, Any]] | None = None
_cached_expires_at: float = 0.0


def _load_turn_env() -> tuple[str, str]:
    """Read CF_TURN_KEY_ID and CF_TURN_API_TOKEN from env or optional server/.env.turn."""
    key_id = os.environ.get("CF_TURN_KEY_ID", "").strip()
    api_token = os.environ.get("CF_TURN_API_TOKEN", "").strip()
    if key_id and api_token:
        return key_id, api_token

    if _ENV_FILE.is_file():
        try:
            for raw_line in _ENV_FILE.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k == "CF_TURN_KEY_ID" and not key_id:
                    key_id = v
                elif k == "CF_TURN_API_TOKEN" and not api_token:
                    api_token = v
        except OSError as exc:
            logger.warning("Could not read %s: %s", _ENV_FILE, exc)

    return key_id, api_token


def is_turn_configured() -> bool:
    key_id, api_token = _load_turn_env()
    return bool(key_id and api_token)


def get_ice_servers(ttl: int = 3600) -> tuple[list[dict[str, Any]], bool]:
    """Return (ice_servers_json, turn_enabled). Caches Cloudflare TURN creds until near expiry."""
    global _cached_servers, _cached_expires_at

    key_id, api_token = _load_turn_env()
    if not key_id or not api_token:
        return [dict(s) for s in DEFAULT_STUN_SERVERS], False

    now = time.time()
    with _cache_lock:
        if _cached_servers is not None and now < _cached_expires_at:
            return [dict(s) for s in _cached_servers], True

    url = (
        f"https://rtc.live.cloudflare.com/v1/turn/keys/{key_id}"
        "/credentials/generate-ice-servers"
    )
    req = urllib.request.Request(
        url,
        data=json.dumps({"ttl": ttl}).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
            "User-Agent": "visionflow-benchmark/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        servers = payload.get("iceServers")
        if isinstance(servers, list) and servers:
            with _cache_lock:
                _cached_servers = servers
                _cached_expires_at = time.time() + max(60, ttl - 300)
            logger.info(
                "Minted Cloudflare Realtime ICE/TURN credentials (%d entries, ttl=%ds)",
                len(servers),
                ttl,
            )
            return [dict(s) for s in servers], True
        logger.warning("Unexpected Cloudflare TURN response shape; falling back to STUN")
    except Exception as exc:
        logger.warning("Cloudflare TURN credential request failed (%s); falling back to STUN", exc)

    return [dict(s) for s in DEFAULT_STUN_SERVERS], False


def to_aiortc_ice_servers(raw_servers: list[dict[str, Any]]) -> list[RTCIceServer]:
    """Convert browser-format ICE server dicts into aiortc RTCIceServer objects."""
    result: list[RTCIceServer] = []
    for item in raw_servers:
        urls = item.get("urls")
        if not urls:
            continue
        username = item.get("username")
        credential = item.get("credential")
        if username and credential:
            result.append(RTCIceServer(urls=urls, username=username, credential=credential))
        else:
            result.append(RTCIceServer(urls=urls))
    return result
