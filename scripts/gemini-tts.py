#!/usr/bin/env python3
"""
Reels Studio v3.2 - Gemini AI Studio TTS Bridge (Python 3 stdlib, 0 external deps)
- Supports 2 secure key sources: local env (GEMINI_API_KEYS/GEMINI_API_KEY) and remote VPS pool via SSH.
- Single-shot full-script synthesis, NoRedirectHandler (blocks 3xx key-header leaks),
  429/503 key rotation, model fallback (3.8 -> 2.5-flash -> 2.5-pro), 50MB response cap.
- Outputs 48kHz stereo PCM_16 WAV using FFmpeg soxr resampler (zero atempo WSOLA).
- Always emits a single JSON object to stdout; routes all diagnostics to stderr; never prints keys.
"""

from __future__ import annotations

import argparse
import base64
import http.client
import io
import json
import os
import re
import secrets
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from pathlib import Path, PurePosixPath

DEFAULT_VOICE = "Charon"
DEFAULT_MODEL = "gemini-3.8-flash-tts"
DEFAULT_MODELS = [
    "gemini-3.8-flash-tts",
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-pro-preview-tts",
]

GEMINI_VOICES = [
    {"id": "Charon", "gender": "Nam", "tone": "Trầm ấm, điềm đạm, đáng tin cậy", "recommended_for": "storyteller, calm, mentor"},
    {"id": "Puck", "gender": "Nam", "tone": "Tươi sáng, nhanh nhẹn, cuốn hút", "recommended_for": "energetic, hook, social"},
    {"id": "Kore", "gender": "Nữ", "tone": "Trong trẻo, mạch lạc, chuyên nghiệp", "recommended_for": "news, explainer, tutorial"},
    {"id": "Fenrir", "gender": "Nam", "tone": "Mạnh mẽ, dứt khoát, nội lực", "recommended_for": "dramatic, urgent, cta"},
    {"id": "Aoede", "gender": "Nữ", "tone": "Nhẹ nhàng, tự nhiên, truyền cảm", "recommended_for": "warm, storytelling"},
    {"id": "Leda", "gender": "Nữ", "tone": "Trẻ trung, linh hoạt, dễ nghe", "recommended_for": "social, product-demo"},
    {"id": "Orus", "gender": "Nam", "tone": "Chững chạc, rõ ràng, sắc nét", "recommended_for": "news, analysis, b2b"},
    {"id": "Zephyr", "gender": "Nữ", "tone": "Êm ái, thân thiện, thư giãn", "recommended_for": "calm, onboarding"},
]
VOICE_LOOKUP = {v["id"].lower(): v["id"] for v in GEMINI_VOICES}

EMOTION_STYLES = {
    "storyteller": (
        "Male or natural Southern Vietnamese mentor voice, warm grounded tone sharing practical experience "
        "with a friend over coffee. Clear crisp Vietnamese articulation, steady conversational pace, subtle "
        "thoughtful pauses on commas and ellipses, warm vocal emphasis on key insights, zero salesy hype."
    ),
    "energetic": (
        "Bright, confident Vietnamese narrator with crisp articulation and punchy opening energy for the first "
        "3 seconds. Keep delivery snappy through natural phrasing and rhythm, clear emphasis on numbers and "
        "action verbs, friendly and persuasive without shouting."
    ),
    "news": (
        "Professional Vietnamese news anchor delivery: crisp pronunciation, balanced neutral pitch, clear "
        "articulation across data points, steady rhythmic phrasing and clean clause separation."
    ),
    "calm": (
        "Calm, analytical Vietnamese mentor voice: relaxed steady pacing, clean breathing room between ideas, "
        "warm low resonance, thoughtful clarity suitable for deep breakdowns."
    ),
    "dramatic": (
        "Compelling Vietnamese storyteller with intentional contrast: measured suspenseful setup, crisp pause "
        "before revealing the twist, grounded vocal authority without theatrical yelling."
    ),
    "warm": (
        "Sincere, approachable 1-on-1 Vietnamese conversational tone, natural breathing cadence, helpful and "
        "empathetic delivery with zero commercial exaggeration."
    ),
    "urgent": (
        "Focused, decisive Vietnamese presenter with brisk conversational tempo, tight pauses between points, "
        "and strong clear emphasis on the final call to action."
    ),
}

SSH_HOST_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
MODEL_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
PRODUCTION_API_HOST = "generativelanguage.googleapis.com"
PRODUCTION_API_BASE = f"https://{PRODUCTION_API_HOST}"
MAX_RESPONSE_BYTES = 50 * 1024 * 1024
REQUEST_TIMEOUT_SEC = 120
BRIDGE_WORK_BUDGET_SEC = 210.0
CLEANUP_RESERVE_SEC = 15.0
BRIDGE_TOTAL_BUDGET_SEC = BRIDGE_WORK_BUDGET_SEC + CLEANUP_RESERVE_SEC
SCP_UP_TIMEOUT_SEC = 15.0
SCP_DOWN_TIMEOUT_SEC = 25.0
CLEANUP_TIMEOUT_SEC = CLEANUP_RESERVE_SEC
SSH_OVERHEAD_SEC = 10.0
_GOOGLE_KEY_PREFIX = "AI" + "za"
_GOOGLE_AQ_PREFIX = "AQ." + "A"
_GOOGLE_KEY_RE = re.compile(r"(?:" + _GOOGLE_KEY_PREFIX + r"|" + re.escape(_GOOGLE_AQ_PREFIX) + r")[0-9A-Za-z_.-]{6,}")
_QUERY_KEY_RE = re.compile(r"(?i)(\bkey\s*=\s*)([^\s&'\"<>]+)")
_HEADER_KEY_RE = re.compile(r"(?i)(x-goog-api-key\s*[:=]\s*)([^\s,'\"<>]+)")


def is_google_production_key(key: str) -> bool:
    s = str(key or "").strip()
    return s.startswith(_GOOGLE_KEY_PREFIX) or s.startswith(_GOOGLE_AQ_PREFIX)


def redact_secrets(text: str, keys: list[str] | tuple[str, ...] = ()) -> str:
    s = str(text or "")
    for k in sorted((str(item) for item in keys if item), key=len, reverse=True):
        s = s.replace(k, "[REDACTED]")
    s = _GOOGLE_KEY_RE.sub("[REDACTED]", s)
    s = _QUERY_KEY_RE.sub(r"\1[REDACTED]", s)
    s = _HEADER_KEY_RE.sub(r"\1[REDACTED]", s)
    return s


def log_err(msg: str, keys: list[str] | tuple[str, ...] = ()) -> None:
    print(redact_secrets(msg, keys), file=sys.stderr, flush=True)


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(
            req.full_url,
            code,
            f"Blocked HTTP {code} redirect to protect API key header",
            headers,
            fp,
        )


def validate_ssh_host(host: str) -> str:
    h = str(host or "").strip()
    if not h or len(h) > 253 or h.startswith("-") or not SSH_HOST_RE.match(h):
        raise ValueError(f"Unsafe or invalid SSH host: {host!r}")
    return h


def validate_model(model: str) -> str:
    m = str(model or "").strip()
    if not m or len(m) > 128 or m.startswith("-") or not MODEL_RE.match(m):
        raise ValueError(f"Invalid Gemini model name: {model!r}")
    return m


def validate_voice(voice: str) -> str:
    v = str(voice or DEFAULT_VOICE).strip()
    if not v:
        return DEFAULT_VOICE
    if v.lower() in VOICE_LOOKUP:
        return VOICE_LOOKUP[v.lower()]
    if re.match(r"^[A-Za-z][A-Za-z0-9_-]{1,40}$", v):
        return v
    return DEFAULT_VOICE


def _is_macos_root_alias(p: Path) -> bool:
    if sys.platform != "darwin":
        return False
    s = str(p)
    if s not in ("/tmp", "/var", "/etc"):
        return False
    try:
        return p.is_symlink() and os.readlink(p) in (f"private{s}", f"/private{s}")
    except OSError:
        return False


def _assert_no_symlink_ancestors(abs_lex: Path, label: str, raw_path: str) -> None:
    parts = abs_lex.parts
    if not parts:
        raise ValueError(f"Invalid {label} path: {raw_path}")
    cur = Path(parts[0])
    for idx, part in enumerate(parts[1:], start=1):
        cur = cur / part
        exists_or_link = cur.is_symlink() or cur.exists()
        if not exists_or_link:
            continue
        if cur.is_symlink() and not _is_macos_root_alias(cur):
            kind = "path" if idx == len(parts) - 1 else "parent directory"
            raise ValueError(f"Symlink forbidden in {label} ({kind}): {raw_path}")


def validate_local_path(raw_path: str, label: str, must_exist: bool = False) -> Path:
    s = str(raw_path or "")
    if not s.strip() or "\x00" in s:
        raise ValueError(f"Invalid {label} path")
    if re.search(r"(^|[\\/])\.\.([\\/]|$)", s) or ".." in Path(s).parts:
        raise ValueError(f"Path traversal ('..') forbidden in {label}: {raw_path}")
    abs_lex = Path(os.path.abspath(s))
    _assert_no_symlink_ancestors(abs_lex, label, raw_path)
    if abs_lex.exists() or abs_lex.is_symlink():
        st = abs_lex.lstat()
        import stat
        if stat.S_ISLNK(st.st_mode):
            raise ValueError(f"Symlink forbidden in {label}: {raw_path}")
    abs_p = abs_lex.resolve()
    if must_exist and not abs_p.is_file():
        raise FileNotFoundError(f"{label} file not found: {raw_path}")
    return abs_p


def assert_distinct_source_and_dest(src_paths: list[Path], out_path: Path) -> None:
    out_resolved = out_path.resolve()
    for src in src_paths:
        if not src:
            continue
        src_resolved = src.resolve()
        if src_resolved == out_resolved:
            raise ValueError(f"Refusing to overwrite source file: {out_path}")
        if src.exists() and out_path.exists():
            try:
                if os.path.samefile(src, out_path):
                    raise ValueError(f"Refusing to overwrite source identity: {out_path}")
            except OSError:
                pass
    if out_path.exists() or out_path.is_symlink():
        st = out_path.lstat()
        import stat
        if stat.S_ISLNK(st.st_mode):
            raise ValueError(f"Refusing to write through symlink destination: {out_path}")
        if stat.S_ISDIR(st.st_mode):
            raise ValueError(f"Destination path is an existing directory: {out_path}")
        if st.st_nlink > 1:
            raise ValueError(f"Refusing to clobber hardlinked destination (nlink={st.st_nlink}): {out_path}")


def validate_remote_env_file(raw_path: str) -> str:
    s = str(raw_path or "").strip()
    if not s:
        return ""
    if "\x00" in s or len(s) > 512 or any(ch.isspace() or ord(ch) < 32 for ch in s):
        raise ValueError("Invalid --remote-env-file path")
    p = PurePosixPath(s)
    if not p.is_absolute() or ".." in p.parts:
        raise ValueError("--remote-env-file must be an absolute POSIX path without '..'")
    return str(p)


def validate_target_url(url: str, *, allow_mock: bool = False) -> tuple[str, bool]:
    u = str(url or "").strip()
    if not u or any(ch.isspace() or ord(ch) < 32 for ch in u):
        raise ValueError("Invalid empty or whitespace Gemini target URL")
    parts = urllib.parse.urlsplit(u)
    if parts.fragment:
        raise ValueError("Fragment not allowed in Gemini target URL")
    if parts.username is not None or parts.password is not None or "@" in (parts.netloc or ""):
        raise ValueError("Userinfo ('@') forbidden in Gemini target URL")
    try:
        port = parts.port
    except ValueError as exc:
        raise ValueError("Invalid port in Gemini target URL") from exc
    scheme = (parts.scheme or "").lower()
    host = (parts.hostname or "").lower()
    if scheme == "https" and host == PRODUCTION_API_HOST and port in (None, 443):
        return u, False
    if allow_mock and scheme == "http" and host in ("127.0.0.1", "localhost"):
        if port is None or port < 1 or port > 65535:
            raise ValueError("Mock Gemini URL requires explicit valid port 1..65535")
        return u, True
    raise ValueError(f"Disallowed Gemini TTS target URL: scheme={scheme!r} host={host!r}")


def resolve_api_base() -> tuple[str, bool]:
    override = str(os.environ.get("REELS_STUDIO_GEMINI_TEST_BASE_URL", "")).strip()
    allow_mock = str(os.environ.get("REELS_STUDIO_GEMINI_ALLOW_MOCK", "")).strip() == "1"
    if override:
        if not allow_mock:
            raise ValueError("REELS_STUDIO_GEMINI_TEST_BASE_URL requires REELS_STUDIO_GEMINI_ALLOW_MOCK=1")
        parts = urllib.parse.urlsplit(override)
        if parts.path not in ("", "/") or parts.query or parts.fragment:
            raise ValueError("REELS_STUDIO_GEMINI_TEST_BASE_URL must not contain path, query, or fragment")
        base_clean = override.rstrip("/")
        validate_target_url(base_clean, allow_mock=True)
        return base_clean, True
    return PRODUCTION_API_BASE, False


def load_keys_from_ags_sqlite(db_candidates: list[Path] | None = None) -> list[str]:
    if str(os.environ.get("REELS_STUDIO_DISABLE_AGS_SQLITE", "")).strip() == "1":
        return []
    if str(os.environ.get("REELS_STUDIO_GEMINI_ALLOW_MOCK", "")).strip() == "1":
        return []
    sqlite_opt_in = str(os.environ.get("REELS_STUDIO_ENABLE_SQLITE_KEY_STORE", "")).strip() == "1"
    if db_candidates is None and not sqlite_opt_in:
        return []
    if db_candidates is not None:
        cands = db_candidates
    else:
        explicit_db = str(os.environ.get("REELS_STUDIO_SQLITE_KEY_STORE_PATH", "")).strip()
        cands = [Path(explicit_db)] if explicit_db else []
    found: list[str] = []
    for db_p in cands:
        try:
            if not db_p.exists():
                continue
            real_db = db_p.resolve()
            if not real_db.is_file():
                continue
            uri = f"file:{urllib.parse.quote(str(real_db))}?mode=ro"
            conn = sqlite3.connect(uri, uri=True, timeout=3.0)
            try:
                rows = conn.execute(
                    "SELECT data FROM providerConnections WHERE lower(provider) IN ('gemini','google','ai-studio') "
                    "ORDER BY COALESCE(isActive, 1) DESC, COALESCE(priority, 0) DESC, id ASC"
                ).fetchall()
            finally:
                conn.close()
            for (raw_data,) in rows:
                if not isinstance(raw_data, str) or not raw_data.strip():
                    continue
                try:
                    obj = json.loads(raw_data)
                except Exception:
                    continue
                psd = obj.get("providerSpecificData") if isinstance(obj.get("providerSpecificData"), dict) else {}
                cand_key = str(obj.get("apiKey") or obj.get("api_key") or psd.get("apiKey") or psd.get("api_key") or "").strip()
                if len(cand_key) >= 35 and is_google_production_key(cand_key) and cand_key not in found:
                    found.append(cand_key)
        except Exception:
            continue
    return found


def load_keys_from_env() -> list[str]:
    merged: list[str] = []
    for var_name in ("GEMINI_API_KEYS", "GEMINI_API_KEY"):
        raw = os.environ.get(var_name, "")
        for token in re.split(r"[,;\s]+", raw):
            t = token.strip().strip("'\"")
            if len(t) >= 35 and t not in merged:
                merged.append(t)
    if not merged:
        for k in load_keys_from_ags_sqlite():
            if k not in merged:
                merged.append(k)
    return merged


def parse_sample_rate_from_mime(mime_type: str, default_rate: int = 24000) -> int:
    m = re.search(r"rate=(\d+)", str(mime_type or ""), flags=re.IGNORECASE)
    if m:
        rate = int(m.group(1))
        if 8000 <= rate <= 192000:
            return rate
    return default_rate


def write_decoded_wav(audio_b64: str, raw_wav_path: Path, mime_type: str = "") -> tuple[int, int, float]:
    raw = base64.b64decode(audio_b64)
    if raw[:4] == b"RIFF":
        raw_wav_path.write_bytes(raw)
    else:
        sr_in = parse_sample_rate_from_mime(mime_type, 24000)
        with wave.open(str(raw_wav_path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr_in)
            w.writeframes(raw)
    with wave.open(str(raw_wav_path), "rb") as w:
        rate = w.getframerate()
        ch = w.getnchannels()
        frames = w.getnframes()
        dur = round(frames / rate, 3) if rate > 0 else 0.0
    return rate, ch, dur


def _extract_interactions_audio(resp: dict) -> tuple[str | None, str]:
    for st in resp.get("steps", []):
        for c in st.get("content", []):
            if c.get("type") == "audio" and isinstance(c.get("data"), str):
                return c["data"], str(c.get("mimeType") or c.get("mime_type") or "")
    out_audio = resp.get("output_audio") or {}
    if isinstance(out_audio.get("data"), str):
        return out_audio["data"], str(out_audio.get("mimeType") or out_audio.get("mime_type") or "")
    return None, ""


def _extract_generate_content_audio(resp: dict) -> tuple[str | None, str]:
    for cand in resp.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            d = part.get("inlineData") or part.get("inline_data")
            if d and isinstance(d.get("data"), str):
                return d["data"], str(d.get("mimeType") or d.get("mime_type") or "")
    return None, ""


def _remaining_work_sec(deadline: float | None, step_cap: float, label: str, min_needed: float = 0.5) -> float:
    cap = max(0.5, float(step_cap))
    if deadline is None:
        return cap
    rem = float(deadline) - time.monotonic()
    if rem < min_needed:
        raise TimeoutError(f"Bridge overall {BRIDGE_WORK_BUDGET_SEC:.0f}s work deadline exceeded before {label} (rem={rem:.2f}s)")
    return min(cap, rem)


def _find_response_socket(resp):
    seen = set()
    cur = resp
    for _ in range(8):
        if cur is None or id(cur) in seen:
            break
        seen.add(id(cur))
        if isinstance(cur, socket.socket):
            return cur
        for attr in ("_sock", "raw", "fp"):
            nxt = getattr(cur, attr, None)
            if isinstance(nxt, socket.socket):
                return nxt
        cur = getattr(cur, "fp", None) or getattr(cur, "raw", None)
    return None


def _read_response_bounded(
    resp,
    max_bytes: int,
    deadline: float | None,
    label: str,
    *,
    raise_on_overflow: bool = True,
    chunk_size: int = 16384,
) -> bytes:
    if isinstance(resp, urllib.error.HTTPError) and getattr(resp, "fp", None) is None:
        return b""
    reader = getattr(resp, "read1", None)
    if not callable(reader):
        fp = getattr(resp, "fp", None)
        reader = getattr(fp, "read1", None) if fp is not None else None
    if not callable(reader):
        reader = getattr(resp, "read", None)
    if not callable(reader):
        return b""

    sock = _find_response_socket(resp)
    limit = int(max_bytes) + 1 if raise_on_overflow else int(max_bytes)
    buf = bytearray()

    while len(buf) < limit:
        if deadline is not None:
            rem = float(deadline) - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"HTTP body read exceeded cumulative deadline during {label}")
            if sock is not None:
                try:
                    sock.settimeout(max(0.05, rem))
                except Exception:
                    pass
        to_read = min(int(chunk_size), limit - len(buf))
        try:
            chunk = reader(to_read)
        except socket.timeout as exc:
            raise TimeoutError(f"HTTP body socket read timed out during {label}") from exc
        if not chunk:
            break
        buf.extend(chunk)
        if deadline is not None and time.monotonic() > float(deadline):
            raise TimeoutError(f"HTTP body read exceeded cumulative deadline during {label}")

    if raise_on_overflow and len(buf) > max_bytes:
        raise ValueError(f"Gemini TTS response exceeded {max_bytes} bytes limit")
    return bytes(buf[:max_bytes])


class _DeadlineRawIO(io.RawIOBase):
    def __init__(self, raw, sock, deadline: float) -> None:
        super().__init__()
        self._raw = raw
        self._sock = sock
        self._deadline = float(deadline)

    def readable(self) -> bool:
        return True

    def fileno(self) -> int:
        return self._raw.fileno()

    @property
    def closed(self) -> bool:
        return getattr(self._raw, "closed", False)

    def close(self) -> None:
        try:
            self._raw.close()
        finally:
            super().close()

    def readinto(self, b):
        rem = self._deadline - time.monotonic()
        if rem <= 0:
            raise TimeoutError("HTTP response headers/body exceeded cumulative deadline")
        if self._sock is not None:
            try:
                self._sock.settimeout(max(0.05, rem))
            except Exception:
                pass
        try:
            n = self._raw.readinto(b)
        except (TimeoutError, socket.timeout) as exc:
            raise TimeoutError("HTTP socket read timed out against cumulative deadline") from exc
        if time.monotonic() > self._deadline:
            raise TimeoutError("HTTP response exceeded cumulative deadline")
        return n


def _make_deadline_response_class(deadline: float):
    dl = float(deadline)

    class _DeadlineHTTPResponse(http.client.HTTPResponse):
        def __init__(self, sock, debuglevel=0, method=None, url=None):
            super().__init__(sock, debuglevel=debuglevel, method=method, url=url)
            if self.fp is not None:
                detached = self.fp.detach()
                self.fp = io.BufferedReader(_DeadlineRawIO(detached, sock, dl))

    return _DeadlineHTTPResponse


def _deadline_getaddrinfo(host, port, deadline: float, timeout=None):
    rem = float(deadline) - time.monotonic()
    if rem <= 0:
        raise TimeoutError("DNS resolution timed out against cumulative deadline")
    wait_sec = min(float(timeout), rem) if isinstance(timeout, (int, float)) and float(timeout) > 0 else rem
    wait_sec = max(0.001, wait_sec)
    done = threading.Event()
    box: dict = {}

    def _resolve() -> None:
        try:
            box["res"] = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
        except BaseException as exc:
            box["err"] = exc
        finally:
            done.set()

    t = threading.Thread(target=_resolve, name="gemini-tts-dns", daemon=True)
    t.start()
    if not done.wait(wait_sec) or time.monotonic() > float(deadline):
        raise TimeoutError("DNS resolution timed out against cumulative deadline")
    if "err" in box:
        raise box["err"]
    return box.get("res", [])


def _deadline_create_connection(address, timeout, source_address, deadline: float):
    host, port = address
    last_err = None
    for res in _deadline_getaddrinfo(host, port, deadline, timeout=timeout):
        af, socktype, proto, _canonname, sa = res
        sock = None
        try:
            rem = float(deadline) - time.monotonic()
            if rem <= 0:
                raise TimeoutError("TCP connect exceeded cumulative deadline")
            eff = max(0.05, min(float(timeout), rem)) if isinstance(timeout, (int, float)) else max(0.05, rem)
            sock = socket.socket(af, socktype, proto)
            sock.settimeout(eff)
            if source_address:
                sock.bind(source_address)
            sock.connect(sa)
            if time.monotonic() > float(deadline):
                raise TimeoutError("TCP connect exceeded cumulative deadline")
            return sock
        except OSError as exc:
            last_err = exc
            if sock is not None:
                try:
                    sock.close()
                except Exception:
                    pass
    if last_err is not None:
        raise last_err
    raise OSError("getaddrinfo returns an empty list")


class _DeadlineConnMixin:
    def _remaining_or_raise(self, stage: str) -> float:
        rem = float(self._deadline) - time.monotonic()
        if rem <= 0:
            raise TimeoutError(f"HTTP {stage} exceeded cumulative deadline")
        return max(0.05, rem)

    def _connect_tcp_bounded(self) -> None:
        rem = self._remaining_or_raise("TCP connect")
        eff_to = min(float(self.timeout), rem) if isinstance(self.timeout, (int, float)) else rem
        self.sock = _deadline_create_connection(
            (self.host, self.port),
            eff_to,
            self.source_address,
            self._deadline,
        )
        try:
            self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
        if getattr(self, "_tunnel_host", None):
            rem_t = self._remaining_or_raise("HTTP CONNECT tunnel")
            self.sock.settimeout(rem_t)
            self._tunnel()

    def send(self, data) -> None:
        if self.sock is None:
            if self.auto_open:
                self.connect()
            else:
                raise http.client.NotConnected()
        rem = self._remaining_or_raise("send")
        self.sock.settimeout(rem)
        if isinstance(data, (bytes, bytearray, memoryview)):
            raw_bytes = bytes(data)
            off = 0
            total = len(raw_bytes)
            while off < total:
                rem = self._remaining_or_raise("send chunk")
                self.sock.settimeout(rem)
                try:
                    sent = self.sock.send(raw_bytes[off : off + 65536])
                except (TimeoutError, socket.timeout) as exc:
                    raise TimeoutError("HTTP send timed out against cumulative deadline") from exc
                if not sent:
                    raise ConnectionAbortedError("Socket closed while sending HTTP request")
                off += sent
            return
        try:
            super().send(data)
        except (TimeoutError, socket.timeout) as exc:
            raise TimeoutError("HTTP send timed out against cumulative deadline") from exc
        if time.monotonic() > float(self._deadline):
            raise TimeoutError("HTTP send exceeded cumulative deadline")

    def getresponse(self):
        rem = self._remaining_or_raise("response")
        if self.sock is not None:
            try:
                self.sock.settimeout(rem)
            except Exception:
                pass
        return super().getresponse()


class _DeadlineHTTPConnection(_DeadlineConnMixin, http.client.HTTPConnection):
    def __init__(self, *args, deadline: float, **kwargs) -> None:
        self._deadline = float(deadline)
        super().__init__(*args, **kwargs)
        self.response_class = _make_deadline_response_class(self._deadline)

    def connect(self) -> None:
        self._connect_tcp_bounded()


class _DeadlineHTTPSConnection(_DeadlineConnMixin, http.client.HTTPSConnection):
    def __init__(self, *args, deadline: float, **kwargs) -> None:
        self._deadline = float(deadline)
        super().__init__(*args, **kwargs)
        self.response_class = _make_deadline_response_class(self._deadline)

    def connect(self) -> None:
        self._connect_tcp_bounded()
        try:
            server_hostname = self._tunnel_host if getattr(self, "_tunnel_host", None) else self.host
            rem = self._remaining_or_raise("TLS handshake")
            self.sock.settimeout(rem)
            self.sock = self._context.wrap_socket(self.sock, server_hostname=server_hostname)
            self._remaining_or_raise("after TLS handshake")
        except (TimeoutError, socket.timeout) as exc:
            self.close()
            raise TimeoutError(f"HTTPS handshake timed out against cumulative deadline: {exc}") from exc
        except Exception:
            self.close()
            raise


class _DeadlineHTTPHandler(urllib.request.HTTPHandler):
    def __init__(self, deadline: float, debuglevel: int = 0) -> None:
        super().__init__(debuglevel=debuglevel)
        self._deadline = float(deadline)

    def http_open(self, req):
        return self.do_open(
            lambda *args, **kwargs: _DeadlineHTTPConnection(*args, deadline=self._deadline, **kwargs),
            req,
        )


class _DeadlineHTTPSHandler(urllib.request.HTTPSHandler):
    def __init__(self, deadline: float, debuglevel: int = 0, context=None) -> None:
        super().__init__(debuglevel=debuglevel, context=context)
        self._deadline = float(deadline)

    def https_open(self, req):
        return self.do_open(
            lambda *args, **kwargs: _DeadlineHTTPSConnection(*args, deadline=self._deadline, **kwargs),
            req,
            context=self._context,
        )


def _post_json_no_redirect(
    url: str,
    body: dict,
    api_key: str,
    timeout_sec: float | int,
    *,
    allow_mock: bool = False,
    deadline: float | None = None,
) -> dict:
    validated_url, is_mock = validate_target_url(url, allow_mock=allow_mock)
    if is_mock and is_google_production_key(api_key):
        raise ValueError("Refusing to send production Google API key to mock loopback endpoint")
    effective_deadline = float(deadline) if deadline is not None else (time.monotonic() + max(0.5, float(timeout_sec)))
    open_rem = effective_deadline - time.monotonic()
    if open_rem <= 0:
        raise TimeoutError("HTTP request exceeded cumulative deadline before open")
    open_timeout = max(0.05, min(float(timeout_sec), open_rem))
    opener = urllib.request.build_opener(
        NoRedirectHandler(),
        _DeadlineHTTPHandler(effective_deadline),
        _DeadlineHTTPSHandler(effective_deadline),
    )
    req = urllib.request.Request(
        validated_url,
        data=json.dumps(body).encode("utf8"),
        method="POST",
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
    )
    try:
        with opener.open(req, timeout=open_timeout) as resp:
            raw = _read_response_bounded(resp, MAX_RESPONSE_BYTES, effective_deadline, "HTTP response body", raise_on_overflow=True)
    except urllib.error.HTTPError:
        raise
    except (TimeoutError, socket.timeout) as exc:
        raise TimeoutError(f"HTTP request timed out against cumulative deadline: {exc}") from exc
    except urllib.error.URLError as exc:
        reason = getattr(exc, "reason", None)
        if (
            isinstance(reason, (TimeoutError, socket.timeout))
            or time.monotonic() >= effective_deadline
            or "timed out" in str(reason or "").lower()
        ):
            raise TimeoutError(f"HTTP request timed out against cumulative deadline: {reason}") from exc
        raise
    return json.loads(raw.decode("utf8"))


def synth_local_env(
    *,
    keys: list[str],
    api_base: str,
    allow_mock: bool = False,
    requested_model: str,
    voice: str,
    style: str,
    text: str,
    timeout_sec: float | int,
    deadline: float | None = None,
    raw_wav_path: Path,
) -> dict:
    if not keys:
        raise RuntimeError("No Gemini API keys configured in GEMINI_API_KEYS or GEMINI_API_KEY")

    validated_base, is_mock = validate_target_url(api_base, allow_mock=allow_mock)
    if is_mock and any(is_google_production_key(k) for k in keys):
        raise ValueError("Refusing to send production Google API key to mock loopback endpoint")

    if deadline is None:
        deadline = time.monotonic() + BRIDGE_WORK_BUDGET_SEC

    models_to_try = [requested_model] + [m for m in DEFAULT_MODELS if m != requested_model]
    audio_b64 = None
    mime_type = ""
    used_model = None
    used_key_idx = None

    for mname in models_to_try:
        use_interactions = "3.8" in mname
        for ki, k in enumerate(keys):
            step_timeout = _remaining_work_sec(deadline, float(timeout_sec), f"HTTP model={mname} key={ki+1}/{len(keys)}")
            try:
                if use_interactions:
                    url = f"{validated_base}/v1beta/interactions"
                    body = {
                        "model": mname,
                        "input": [
                            {
                                "type": "user_input",
                                "content": [
                                    {
                                        "type": "text",
                                        "text": text,
                                        "annotations": [{"type": "speech_metadata", "style": style}],
                                    }
                                ],
                            }
                        ],
                        "response_format": {"type": "audio"},
                        "generation_config": {"speech_config": [{"voice": voice}]},
                    }
                    resp = _post_json_no_redirect(url, body, k, step_timeout, allow_mock=allow_mock, deadline=deadline)
                    data, mime = _extract_interactions_audio(resp)
                else:
                    url = f"{validated_base}/v1beta/models/{mname}:generateContent"
                    prompt = f"[Director voice guidance - do not speak these instructions: {style}]\n\n{text}"
                    body = {
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "responseModalities": ["AUDIO"],
                            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
                        },
                    }
                    resp = _post_json_no_redirect(url, body, k, step_timeout, allow_mock=allow_mock, deadline=deadline)
                    data, mime = _extract_generate_content_audio(resp)

                if data:
                    audio_b64 = data
                    mime_type = mime
                    used_model = mname
                    used_key_idx = ki + 1
                    break
                log_err(f"[gemini-tts] model={mname} key={ki+1}/{len(keys)} empty audio payload", keys)
            except urllib.error.HTTPError as e:
                try:
                    if e.code in (301, 302, 303, 307, 308):
                        raise RuntimeError(f"Blocked HTTP {e.code} redirect from Gemini endpoint to protect API key header")
                    raw_msg = ""
                    try:
                        err_raw = _read_response_bounded(
                            e,
                            65536,
                            deadline,
                            f"HTTP {e.code} error body",
                            raise_on_overflow=False,
                        ).decode("utf8", "replace")
                        try:
                            err_obj = json.loads(err_raw).get("error", {})
                            if isinstance(err_obj, dict):
                                raw_msg = str(err_obj.get("message", ""))
                        except Exception:
                            raw_msg = ""
                        if not raw_msg:
                            raw_msg = err_raw
                    except TimeoutError:
                        raise
                    except Exception:
                        raw_msg = str(getattr(e, "reason", ""))
                    if not raw_msg:
                        raw_msg = str(getattr(e, "reason", ""))
                    redacted_full = redact_secrets(raw_msg, keys)
                    msg = re.sub(r"\s+", " ", redacted_full).strip()[:180]
                    log_err(f"[gemini-tts] model={mname} key={ki+1}/{len(keys)} HTTP {e.code} {msg}", keys)
                    if (deadline - time.monotonic()) < 0.5:
                        raise TimeoutError(f"Bridge overall {BRIDGE_WORK_BUDGET_SEC:.0f}s work deadline exceeded during HTTP fallback")
                    if e.code in (429, 503):
                        continue
                    if e.code in (400, 404):
                        break
                    continue
                finally:
                    try:
                        e.close()
                    except Exception:
                        pass
            except Exception as e:
                log_err(f"[gemini-tts] model={mname} key={ki+1}/{len(keys)} ERR {type(e).__name__}: {e}", keys)
                if (deadline - time.monotonic()) < 0.5 or isinstance(e, TimeoutError):
                    raise TimeoutError(f"Bridge overall {BRIDGE_WORK_BUDGET_SEC:.0f}s work deadline exceeded: {e}") from e
                continue
        if audio_b64:
            break

    if not audio_b64 or not used_model or used_key_idx is None:
        raise RuntimeError("All Gemini TTS models/keys failed")

    rate, ch, dur = write_decoded_wav(audio_b64, raw_wav_path, mime_type)
    return {
        "model_used": used_model,
        "voice": voice,
        "key_slot_used": f"{used_key_idx}/{len(keys)}",
        "raw_duration_sec": dur,
        "raw_sample_rate_hz": rate,
        "raw_channels": ch,
        "single_shot": True,
        "key_source": "env",
    }


REMOTE_WORKER = r'''
import base64, http.client, io, json, os, re, shutil, signal, socket, sqlite3, sys, threading, time, urllib.error, urllib.parse, urllib.request, wave
from pathlib import Path, PurePosixPath

MAX_RESPONSE_BYTES = 50 * 1024 * 1024
PRODUCTION_API_HOST = "generativelanguage.googleapis.com"
_GOOGLE_KEY_RE = re.compile(r"(?:AI" + r"za|AQ\.A)[0-9A-Za-z_.-]{6,}")
_QUERY_KEY_RE = re.compile(r"(?i)(\bkey\s*=\s*)([^\s&'\"<>]+)")
_HEADER_KEY_RE = re.compile(r"(?i)(x-goog-api-key\s*[:=]\s*)([^\s,'\"<>]+)")

def redact(text, keys=()):
    s = str(text or "")
    for k in sorted((str(item) for item in keys if item), key=len, reverse=True):
        s = s.replace(k, "[REDACTED]")
    s = _GOOGLE_KEY_RE.sub("[REDACTED]", s)
    s = _QUERY_KEY_RE.sub(r"\1[REDACTED]", s)
    s = _HEADER_KEY_RE.sub(r"\1[REDACTED]", s)
    return s

def validate_prod_url(url):
    parts = urllib.parse.urlsplit(str(url or "").strip())
    if parts.fragment or parts.username is not None or parts.password is not None or "@" in (parts.netloc or ""):
        raise ValueError("Invalid Gemini URL")
    port = parts.port
    if (parts.scheme or "").lower() != "https" or (parts.hostname or "").lower() != PRODUCTION_API_HOST or port not in (None, 443):
        raise ValueError("Disallowed Gemini endpoint host/scheme/port")

class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(
            req.full_url, code, f"Blocked HTTP {code} redirect to protect API key header", headers, fp
        )

class DeadlineRawIO(io.RawIOBase):
    def __init__(self, raw, sock, deadline):
        super().__init__()
        self._raw = raw
        self._sock = sock
        self._deadline = float(deadline)

    def readable(self):
        return True

    def fileno(self):
        return self._raw.fileno()

    @property
    def closed(self):
        return getattr(self._raw, "closed", False)

    def close(self):
        try:
            self._raw.close()
        finally:
            super().close()

    def readinto(self, b):
        rem = self._deadline - time.monotonic()
        if rem <= 0:
            raise TimeoutError("HTTP response headers/body exceeded cumulative deadline")
        if self._sock is not None:
            try:
                self._sock.settimeout(max(0.05, rem))
            except Exception:
                pass
        try:
            n = self._raw.readinto(b)
        except (TimeoutError, socket.timeout) as exc:
            raise TimeoutError("HTTP socket read timed out against cumulative deadline") from exc
        if time.monotonic() > self._deadline:
            raise TimeoutError("HTTP response exceeded cumulative deadline")
        return n

def make_deadline_response_class(deadline):
    dl = float(deadline)

    class DeadlineHTTPResponse(http.client.HTTPResponse):
        def __init__(self, sock, debuglevel=0, method=None, url=None):
            super().__init__(sock, debuglevel=debuglevel, method=method, url=url)
            if self.fp is not None:
                detached = self.fp.detach()
                self.fp = io.BufferedReader(DeadlineRawIO(detached, sock, dl))

    return DeadlineHTTPResponse

def deadline_getaddrinfo(host, port, deadline, timeout=None):
    rem = float(deadline) - time.monotonic()
    if rem <= 0:
        raise TimeoutError("DNS resolution timed out against cumulative deadline")
    wait_sec = min(float(timeout), rem) if isinstance(timeout, (int, float)) and float(timeout) > 0 else rem
    wait_sec = max(0.001, wait_sec)
    done = threading.Event()
    box = {}

    def _resolve():
        try:
            box["res"] = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
        except BaseException as exc:
            box["err"] = exc
        finally:
            done.set()

    t = threading.Thread(target=_resolve, name="gemini-tts-dns", daemon=True)
    t.start()
    if not done.wait(wait_sec) or time.monotonic() > float(deadline):
        raise TimeoutError("DNS resolution timed out against cumulative deadline")
    if "err" in box:
        raise box["err"]
    return box.get("res", [])

def deadline_create_connection(address, timeout, source_address, deadline):
    host, port = address
    last_err = None
    for res in deadline_getaddrinfo(host, port, deadline, timeout=timeout):
        af, socktype, proto, _canonname, sa = res
        sock = None
        try:
            rem = float(deadline) - time.monotonic()
            if rem <= 0:
                raise TimeoutError("TCP connect exceeded cumulative deadline")
            eff = max(0.05, min(float(timeout), rem)) if isinstance(timeout, (int, float)) else max(0.05, rem)
            sock = socket.socket(af, socktype, proto)
            sock.settimeout(eff)
            if source_address:
                sock.bind(source_address)
            sock.connect(sa)
            if time.monotonic() > float(deadline):
                raise TimeoutError("TCP connect exceeded cumulative deadline")
            return sock
        except OSError as exc:
            last_err = exc
            if sock is not None:
                try:
                    sock.close()
                except Exception:
                    pass
    if last_err is not None:
        raise last_err
    raise OSError("getaddrinfo returns an empty list")

class DeadlineConnMixin:
    def _remaining_or_raise(self, stage):
        rem = float(self._deadline) - time.monotonic()
        if rem <= 0:
            raise TimeoutError(f"HTTP {stage} exceeded cumulative deadline")
        return max(0.05, rem)

    def _connect_tcp_bounded(self):
        rem = self._remaining_or_raise("TCP connect")
        eff_to = min(float(self.timeout), rem) if isinstance(self.timeout, (int, float)) else rem
        self.sock = deadline_create_connection(
            (self.host, self.port),
            eff_to,
            self.source_address,
            self._deadline,
        )
        try:
            self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
        if getattr(self, "_tunnel_host", None):
            rem_t = self._remaining_or_raise("HTTP CONNECT tunnel")
            self.sock.settimeout(rem_t)
            self._tunnel()

    def send(self, data):
        if self.sock is None:
            if self.auto_open:
                self.connect()
            else:
                raise http.client.NotConnected()
        rem = self._remaining_or_raise("send")
        self.sock.settimeout(rem)
        if isinstance(data, (bytes, bytearray, memoryview)):
            raw_bytes = bytes(data)
            off = 0
            total = len(raw_bytes)
            while off < total:
                rem = self._remaining_or_raise("send chunk")
                self.sock.settimeout(rem)
                try:
                    sent = self.sock.send(raw_bytes[off : off + 65536])
                except (TimeoutError, socket.timeout) as exc:
                    raise TimeoutError("HTTP send timed out against cumulative deadline") from exc
                if not sent:
                    raise ConnectionAbortedError("Socket closed while sending HTTP request")
                off += sent
            return
        try:
            super().send(data)
        except (TimeoutError, socket.timeout) as exc:
            raise TimeoutError("HTTP send timed out against cumulative deadline") from exc
        if time.monotonic() > float(self._deadline):
            raise TimeoutError("HTTP send exceeded cumulative deadline")

    def getresponse(self):
        rem = self._remaining_or_raise("response")
        if self.sock is not None:
            try:
                self.sock.settimeout(rem)
            except Exception:
                pass
        return super().getresponse()

class DeadlineHTTPConnection(DeadlineConnMixin, http.client.HTTPConnection):
    def __init__(self, *args, deadline, **kwargs):
        self._deadline = float(deadline)
        super().__init__(*args, **kwargs)
        self.response_class = make_deadline_response_class(self._deadline)

    def connect(self):
        self._connect_tcp_bounded()

class DeadlineHTTPSConnection(DeadlineConnMixin, http.client.HTTPSConnection):
    def __init__(self, *args, deadline, **kwargs):
        self._deadline = float(deadline)
        super().__init__(*args, **kwargs)
        self.response_class = make_deadline_response_class(self._deadline)

    def connect(self):
        self._connect_tcp_bounded()
        try:
            server_hostname = self._tunnel_host if getattr(self, "_tunnel_host", None) else self.host
            rem = self._remaining_or_raise("TLS handshake")
            self.sock.settimeout(rem)
            self.sock = self._context.wrap_socket(self.sock, server_hostname=server_hostname)
            self._remaining_or_raise("after TLS handshake")
        except (TimeoutError, socket.timeout) as exc:
            self.close()
            raise TimeoutError(f"HTTPS handshake timed out against cumulative deadline: {exc}") from exc
        except Exception:
            self.close()
            raise

class DeadlineHTTPHandler(urllib.request.HTTPHandler):
    def __init__(self, deadline, debuglevel=0):
        super().__init__(debuglevel=debuglevel)
        self._deadline = float(deadline)

    def http_open(self, req):
        return self.do_open(
            lambda *args, **kwargs: DeadlineHTTPConnection(*args, deadline=self._deadline, **kwargs),
            req,
        )

class DeadlineHTTPSHandler(urllib.request.HTTPSHandler):
    def __init__(self, deadline, debuglevel=0, context=None):
        super().__init__(debuglevel=debuglevel, context=context)
        self._deadline = float(deadline)

    def https_open(self, req):
        return self.do_open(
            lambda *args, **kwargs: DeadlineHTTPSConnection(*args, deadline=self._deadline, **kwargs),
            req,
            context=self._context,
        )

def _on_signal(signum, _frame):
    raise SystemExit(128 + int(signum))

signal.signal(signal.SIGTERM, _on_signal)
signal.signal(signal.SIGINT, _on_signal)

cfg = json.loads(sys.stdin.read())
out_dir = Path(cfg["remote_dir"])
succeeded = False

try:
    out_dir.mkdir(mode=0o700, parents=True, exist_ok=True)

    keys = []
    def add_keys(raw_val):
        for tok in re.split(r"[,;\s]+", str(raw_val or "")):
            t = tok.strip().strip("'\"")
            if len(t) >= 35 and t not in keys:
                keys.append(t)

    for var_name in ("GEMINI_API_KEYS", "GEMINI_API_KEY"):
        add_keys(os.environ.get(var_name, ""))

    explicit_env_file = str(cfg.get("remote_env_file") or "").strip()
    if explicit_env_file:
        p = PurePosixPath(explicit_env_file)
        if p.is_absolute() and ".." not in p.parts:
            cur = Path("/")
            safe = True
            for part in p.parts[1:]:
                cur = cur / part
                if (cur.exists() or cur.is_symlink()) and cur.is_symlink():
                    safe = False
                    break
            env_file = Path(explicit_env_file)
            if safe and env_file.is_file() and not env_file.is_symlink():
                env_vals = {}
                for line in env_file.read_text(encoding="utf8", errors="replace").splitlines():
                    m = re.match(r"\s*(?:export\s+)?(GEMINI_API_KEYS?)\s*=\s*(.*?)\s*$", line)
                    if m and m.group(1) not in env_vals:
                        env_vals[m.group(1)] = m.group(2).strip("'\"")
                add_keys(env_vals.get("GEMINI_API_KEYS", ""))
                add_keys(env_vals.get("GEMINI_API_KEY", ""))

    explicit_sqlite_db = str(os.environ.get("REELS_STUDIO_SQLITE_KEY_STORE_PATH", "")).strip()
    if (
        not keys
        and not explicit_env_file
        and explicit_sqlite_db
        and str(os.environ.get("REELS_STUDIO_ENABLE_SQLITE_KEY_STORE", "")).strip() == "1"
        and str(os.environ.get("REELS_STUDIO_DISABLE_AGS_SQLITE", "")).strip() != "1"
    ):
        for db_cand in (Path(explicit_sqlite_db),):
            try:
                if not db_cand.exists():
                    continue
                real_db = db_cand.resolve()
                if not real_db.is_file():
                    continue
                uri = "file:" + urllib.parse.quote(str(real_db)) + "?mode=ro"
                conn = sqlite3.connect(uri, uri=True, timeout=3.0)
                try:
                    rows = conn.execute(
                        "SELECT data FROM providerConnections WHERE lower(provider) IN ('gemini','google','ai-studio') "
                        "ORDER BY COALESCE(isActive, 1) DESC, COALESCE(priority, 0) DESC, id ASC"
                    ).fetchall()
                finally:
                    conn.close()
                for (raw_d,) in rows:
                    if not isinstance(raw_d, str) or not raw_d.strip():
                        continue
                    try:
                        d_obj = json.loads(raw_d)
                    except Exception:
                        continue
                    psd = d_obj.get("providerSpecificData") if isinstance(d_obj.get("providerSpecificData"), dict) else {}
                    ck = str(d_obj.get("apiKey") or d_obj.get("api_key") or psd.get("apiKey") or psd.get("api_key") or "").strip()
                    if (ck.startswith("AI" + "za") or ck.startswith("AQ." + "A")) and len(ck) >= 35:
                        add_keys(ck)
            except Exception:
                continue

    if not keys:
        print("BLOCKER: no valid Gemini AI Studio API keys configured on host", file=sys.stderr, flush=True)
        sys.exit(2)

    print(f"[gemini-tts] remote key pool loaded: {len(keys)} keys", file=sys.stderr, flush=True)

    model = cfg["model"]
    voice = cfg["voice_name"]
    style = cfg["style"]
    text = cfg["text"]
    timeout_sec = max(1.0, min(140.0, float(cfg.get("timeout_sec", 120.0))))
    worker_deadline = time.monotonic() + timeout_sec

    def extract_interactions_audio(r):
        for st in r.get("steps", []):
            for c in st.get("content", []):
                if c.get("type") == "audio" and isinstance(c.get("data"), str):
                    return c["data"], str(c.get("mimeType") or c.get("mime_type") or "")
        out_audio = r.get("output_audio") or {}
        if isinstance(out_audio.get("data"), str):
            return out_audio["data"], str(out_audio.get("mimeType") or out_audio.get("mime_type") or "")
        return None, ""

    def extract_gen_audio(r):
        for cand in r.get("candidates", []):
            for part in cand.get("content", {}).get("parts", []):
                d = part.get("inlineData") or part.get("inline_data")
                if d and isinstance(d.get("data"), str):
                    return d["data"], str(d.get("mimeType") or d.get("mime_type") or "")
        return None, ""

    def find_response_socket(resp):
        seen = set()
        cur = resp
        for _ in range(8):
            if cur is None or id(cur) in seen:
                break
            seen.add(id(cur))
            if isinstance(cur, socket.socket):
                return cur
            for attr in ("_sock", "raw", "fp"):
                nxt = getattr(cur, attr, None)
                if isinstance(nxt, socket.socket):
                    return nxt
            cur = getattr(cur, "fp", None) or getattr(cur, "raw", None)
        return None

    def read_bounded(resp, max_bytes, deadline, label, raise_on_overflow=True, chunk_size=16384):
        if isinstance(resp, urllib.error.HTTPError) and getattr(resp, "fp", None) is None:
            return b""
        reader = getattr(resp, "read1", None)
        if not callable(reader):
            fp = getattr(resp, "fp", None)
            reader = getattr(fp, "read1", None) if fp is not None else None
        if not callable(reader):
            reader = getattr(resp, "read", None)
        if not callable(reader):
            return b""

        sock = find_response_socket(resp)
        limit = int(max_bytes) + 1 if raise_on_overflow else int(max_bytes)
        buf = bytearray()

        while len(buf) < limit:
            if deadline is not None:
                rem_sec = float(deadline) - time.monotonic()
                if rem_sec <= 0:
                    raise TimeoutError(f"HTTP body read exceeded cumulative deadline during {label}")
                if sock is not None:
                    try:
                        sock.settimeout(max(0.05, rem_sec))
                    except Exception:
                        pass
            to_read = min(int(chunk_size), limit - len(buf))
            try:
                chunk = reader(to_read)
            except socket.timeout as exc:
                raise TimeoutError(f"HTTP body socket read timed out during {label}") from exc
            if not chunk:
                break
            buf.extend(chunk)
            if deadline is not None and time.monotonic() > float(deadline):
                raise TimeoutError(f"HTTP body read exceeded cumulative deadline during {label}")

        if raise_on_overflow and len(buf) > max_bytes:
            raise ValueError("Response exceeded 50MB limit")
        return bytes(buf[:max_bytes])

    def post_json(url, body, api_key, req_timeout, deadline=None):
        validate_prod_url(url)
        effective_deadline = float(deadline) if deadline is not None else (time.monotonic() + max(0.5, float(req_timeout)))
        open_rem = effective_deadline - time.monotonic()
        if open_rem <= 0:
            raise TimeoutError("HTTP request exceeded cumulative deadline before open")
        open_timeout = max(0.05, min(float(req_timeout), open_rem))
        opener = urllib.request.build_opener(
            NoRedirectHandler(),
            DeadlineHTTPHandler(effective_deadline),
            DeadlineHTTPSHandler(effective_deadline),
        )
        req = urllib.request.Request(
            url, data=json.dumps(body).encode("utf8"), method="POST",
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
        )
        try:
            with opener.open(req, timeout=open_timeout) as resp:
                raw = read_bounded(resp, MAX_RESPONSE_BYTES, effective_deadline, "HTTP response body", raise_on_overflow=True)
        except urllib.error.HTTPError:
            raise
        except (TimeoutError, socket.timeout) as exc:
            raise TimeoutError(f"HTTP request timed out against cumulative deadline: {exc}") from exc
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if (
                isinstance(reason, (TimeoutError, socket.timeout))
                or time.monotonic() >= effective_deadline
                or "timed out" in str(reason or "").lower()
            ):
                raise TimeoutError(f"HTTP request timed out against cumulative deadline: {reason}") from exc
            raise
        return json.loads(raw.decode("utf8"))

    models_to_try = [model] + [m for m in cfg.get("fallback_models", []) if m != model]
    audio_b64 = None
    mime_type = ""
    used_model = None
    used_key_idx = None

    for mname in models_to_try:
        use_interactions = "3.8" in mname
        for ki, k in enumerate(keys):
            rem = worker_deadline - time.monotonic()
            if rem < 0.5:
                print("BLOCKER: remote Gemini worker deadline exceeded", file=sys.stderr, flush=True)
                sys.exit(124)
            step_to = min(timeout_sec, rem)
            try:
                if use_interactions:
                    url = "https://generativelanguage.googleapis.com/v1beta/interactions"
                    body = {
                        "model": mname,
                        "input": [{
                            "type": "user_input",
                            "content": [{
                                "type": "text",
                                "text": text,
                                "annotations": [{"type": "speech_metadata", "style": style}],
                            }],
                        }],
                        "response_format": {"type": "audio"},
                        "generation_config": {"speech_config": [{"voice": voice}]},
                    }
                    resp = post_json(url, body, k, step_to, deadline=worker_deadline)
                    data, mime = extract_interactions_audio(resp)
                else:
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{mname}:generateContent"
                    prompt = f"[Director voice guidance - do not speak these instructions: {style}]\n\n{text}"
                    body = {
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "responseModalities": ["AUDIO"],
                            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
                        },
                    }
                    resp = post_json(url, body, k, step_to, deadline=worker_deadline)
                    data, mime = extract_gen_audio(resp)
                if data:
                    audio_b64 = data
                    mime_type = mime
                    used_model = mname
                    used_key_idx = ki + 1
                    break
            except urllib.error.HTTPError as e:
                try:
                    if e.code in (301, 302, 303, 307, 308):
                        print(f"[gemini-tts] blocked HTTP {e.code} redirect", file=sys.stderr, flush=True)
                        sys.exit(3)
                    raw_msg = ""
                    try:
                        err_raw = read_bounded(
                            e,
                            65536,
                            worker_deadline,
                            f"HTTP {e.code} error body",
                            raise_on_overflow=False,
                        ).decode("utf8", "replace")
                        try:
                            err = json.loads(err_raw).get("error", {})
                            if isinstance(err, dict):
                                raw_msg = str(err.get("message", ""))
                        except Exception:
                            raw_msg = ""
                        if not raw_msg:
                            raw_msg = err_raw
                    except TimeoutError:
                        print("BLOCKER: remote Gemini worker deadline exceeded", file=sys.stderr, flush=True)
                        sys.exit(124)
                    except Exception:
                        raw_msg = str(getattr(e, "reason", ""))
                    if not raw_msg:
                        raw_msg = str(getattr(e, "reason", ""))
                    msg = re.sub(r"\s+", " ", redact(raw_msg, keys)).strip()[:180]
                    print(redact(f"[gemini-tts] model={mname} key={ki+1}/{len(keys)} HTTP {e.code} {msg}", keys), file=sys.stderr, flush=True)
                    if (worker_deadline - time.monotonic()) < 0.5:
                        print("BLOCKER: remote Gemini worker deadline exceeded", file=sys.stderr, flush=True)
                        sys.exit(124)
                    if e.code in (429, 503):
                        continue
                    if e.code in (400, 404):
                        break
                    continue
                finally:
                    try:
                        e.close()
                    except Exception:
                        pass
            except Exception as e:
                print(redact(f"[gemini-tts] model={mname} key={ki+1}/{len(keys)} ERR {type(e).__name__}", keys), file=sys.stderr, flush=True)
                if isinstance(e, TimeoutError) or (worker_deadline - time.monotonic()) < 0.5:
                    print("BLOCKER: remote Gemini worker deadline exceeded", file=sys.stderr, flush=True)
                    sys.exit(124)
                continue
        if audio_b64:
            break

    if not audio_b64:
        print("BLOCKER: all Gemini TTS models/keys failed", file=sys.stderr, flush=True)
        sys.exit(1)

    raw = base64.b64decode(audio_b64)
    wav_path = out_dir / "voice_full.wav"
    if raw[:4] == b"RIFF":
        wav_path.write_bytes(raw)
    else:
        sr_match = re.search(r"rate=(\d+)", mime_type or "", flags=re.IGNORECASE)
        sr_in = int(sr_match.group(1)) if sr_match else 24000
        with wave.open(str(wav_path), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sr_in)
            w.writeframes(raw)

    with wave.open(str(wav_path), "rb") as w:
        dur = round(w.getnframes() / w.getframerate(), 3)
        rate = w.getframerate()
        ch = w.getnchannels()

    meta = {
        "model_used": used_model,
        "voice": voice,
        "key_slot_used": f"{used_key_idx}/{len(keys)}",
        "raw_duration_sec": dur,
        "raw_sample_rate_hz": rate,
        "raw_channels": ch,
        "single_shot": True,
        "key_source": "vps",
    }
    (out_dir / "voice_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    succeeded = True
    print(f"[gemini-tts] OK model={used_model} voice={voice} key={used_key_idx}/{len(keys)} dur={dur}s rate={rate}Hz", file=sys.stderr, flush=True)
finally:
    try:
        Path(__file__).unlink(missing_ok=True)
    except Exception:
        pass
    if not succeeded:
        shutil.rmtree(out_dir, ignore_errors=True)
'''


def synth_remote_vps(
    *,
    ssh_host: str,
    remote_env_file: str = "",
    requested_model: str,
    voice: str,
    style: str,
    text: str,
    timeout_sec: float | int,
    deadline: float | None = None,
    tmp_dir: Path,
    raw_wav_path: Path,
) -> dict:
    host = validate_ssh_host(ssh_host)
    safe_remote_env = validate_remote_env_file(remote_env_file)
    if not shutil.which("ssh") or not shutil.which("scp"):
        raise RuntimeError("ssh and scp binaries are required for --key-source vps")

    remote_id = f"{os.getpid()}_{secrets.token_hex(6)}"
    remote_dir = f"/tmp/reels_gemini_tts_{remote_id}"
    remote_script = f"{remote_dir}_worker.py"

    # Single cumulative work deadline <= 210s (+ dedicated 15s cleanup reserve <= 225s < 240s Node timeout)
    if deadline is None:
        deadline = time.monotonic() + BRIDGE_WORK_BUDGET_SEC
    http_timeout_cap = max(5.0, min(140.0, float(timeout_sec)))

    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf8") as tf:
        tf.write(REMOTE_WORKER)
        worker_local = Path(tf.name)

    cleanup_ok = False
    try:
        rem_up = _remaining_work_sec(deadline, SCP_UP_TIMEOUT_SEC, "scp worker upload")
        scp_up = subprocess.run(
            ["scp", "-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--", str(worker_local), f"{host}:{remote_script}"],
            capture_output=True,
            text=True,
            timeout=rem_up,
        )
        if scp_up.returncode != 0:
            raise RuntimeError(f"Failed to upload Gemini TTS worker to {host}: {redact_secrets(scp_up.stderr)}")

        rem_before_ssh = _remaining_work_sec(deadline, http_timeout_cap + SSH_OVERHEAD_SEC, "vps ssh synthesis", min_needed=2.0)
        worker_http_timeout = max(1.0, min(http_timeout_cap, rem_before_ssh - min(SSH_OVERHEAD_SEC, rem_before_ssh * 0.2)))
        payload = {
            "remote_dir": remote_dir,
            "remote_env_file": safe_remote_env,
            "model": requested_model,
            "fallback_models": DEFAULT_MODELS,
            "voice_name": voice,
            "style": style,
            "text": text,
            "timeout_sec": round(worker_http_timeout, 2),
        }

        ssh_timeout = _remaining_work_sec(deadline, worker_http_timeout + SSH_OVERHEAD_SEC, "vps ssh execution")
        proc = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--", host, "python3", remote_script],
            input=json.dumps(payload, ensure_ascii=False),
            text=True,
            capture_output=True,
            timeout=ssh_timeout,
        )
        if proc.stderr:
            log_err(proc.stderr.strip())
        if proc.returncode != 0:
            raise RuntimeError(f"Remote Gemini TTS failed on {host} (exit {proc.returncode})")

        rem_down = _remaining_work_sec(deadline, SCP_DOWN_TIMEOUT_SEC, "scp rendered audio download")
        scp_down = subprocess.run(
            [
                "scp", "-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--",
                f"{host}:{remote_dir}/voice_full.wav",
                f"{host}:{remote_dir}/voice_meta.json",
                str(tmp_dir) + "/",
            ],
            capture_output=True,
            text=True,
            timeout=rem_down,
        )
        if scp_down.returncode != 0:
            raise RuntimeError(f"Failed to download rendered audio from {host}: {redact_secrets(scp_down.stderr)}")

        dl_wav = tmp_dir / "voice_full.wav"
        dl_meta = tmp_dir / "voice_meta.json"
        if not dl_wav.is_file() or not dl_meta.is_file():
            raise RuntimeError(f"Remote synthesis on {host} did not produce voice_full.wav and voice_meta.json")
        shutil.copyfile(dl_wav, raw_wav_path)
        meta = json.loads(dl_meta.read_text(encoding="utf8"))
    finally:
        worker_local.unlink(missing_ok=True)
        try:
            rm_res = subprocess.run(
                ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--", host, "rm", "-rf", "--", remote_dir, remote_script],
                capture_output=True,
                text=True,
                timeout=CLEANUP_RESERVE_SEC,
            )
            if rm_res.returncode == 0:
                cleanup_ok = True
            else:
                cleanup_ok = False
                log_err(
                    f"[gemini-tts] WARN remote cleanup on {host} exited {rm_res.returncode}: {redact_secrets(rm_res.stderr)}"
                )
        except Exception as cleanup_exc:
            cleanup_ok = False
            log_err(f"[gemini-tts] WARN remote cleanup on {host} failed: {redact_secrets(str(cleanup_exc))}")

    meta["remote_cleanup_ok"] = cleanup_ok
    return meta


def detect_ffmpeg_soxr(deadline: float | None = None) -> bool:
    try:
        to = 10.0
        if deadline is not None:
            rem = float(deadline) - time.monotonic()
            if rem < 2.0:
                return False
            to = min(10.0, rem)
        res = subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", "0.02",
                "-af", "aresample=48000:resampler=soxr:precision=28",
                "-f", "null", "-",
            ],
            capture_output=True,
            text=True,
            timeout=to,
        )
        return res.returncode == 0
    except Exception:
        return False


def resample_to_48k_stereo_pcm(raw_wav_path: Path, out_wav_path: Path, deadline: float | None = None) -> str:
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg binary is required to normalize WAV to 48kHz stereo PCM_16")
    safe_out = validate_local_path(str(out_wav_path), "out", must_exist=False)
    safe_raw = validate_local_path(str(raw_wav_path), "raw-wav", must_exist=True)
    assert_distinct_source_and_dest([safe_raw], safe_out)
    safe_out.parent.mkdir(parents=True, exist_ok=True)
    candidates = (
        ["aresample=48000:resampler=soxr:precision=28", "aresample=48000"]
        if detect_ffmpeg_soxr(deadline=deadline)
        else ["aresample=48000"]
    )
    last_err = ""
    for af_filter in candidates:
        ff_timeout = _remaining_work_sec(deadline, 60.0, f"ffmpeg 48kHz resample ({af_filter})")
        res = subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(safe_raw),
                "-af", af_filter,
                "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
                str(safe_out),
            ],
            capture_output=True,
            text=True,
            timeout=ff_timeout,
        )
        if res.returncode == 0 and safe_out.is_file():
            return af_filter
        last_err = redact_secrets(res.stderr)
    raise RuntimeError(f"FFmpeg 48kHz resampling failed: {last_err}")


def inspect_wav(wav_path: Path) -> tuple[int, int, float]:
    with wave.open(str(wav_path), "rb") as w:
        sr = w.getframerate()
        ch = w.getnchannels()
        frames = w.getnframes()
        dur = round(frames / sr, 3) if sr > 0 else 0.0
    if sr != 48000 or ch != 2 or dur <= 0:
        raise RuntimeError(f"Invalid normalized WAV format: sr={sr}, ch={ch}, dur={dur}")
    return sr, ch, dur


class JsonArgumentParser(argparse.ArgumentParser):
    def error(self, message: str):
        err_msg = redact_secrets(message)
        log_err(f"[gemini-tts] ERROR: {err_msg}")
        print(json.dumps({"ok": False, "provider": "gemini", "error": err_msg}, ensure_ascii=False))
        raise SystemExit(2)


def main() -> int:
    parser = JsonArgumentParser(description="Reels Studio Gemini AI Studio TTS Bridge")
    parser.add_argument("--list-voices", action="store_true", help="List available Gemini TTS voices as JSON")
    parser.add_argument("--text", type=str, default="", help="Input text to synthesize")
    parser.add_argument("--text-file", type=str, default="", help="UTF-8 text file to synthesize")
    parser.add_argument("--out", type=str, default="", help="Output 48kHz stereo WAV path")
    parser.add_argument("--voice", type=str, default=DEFAULT_VOICE, help="Gemini prebuilt voice name")
    parser.add_argument("--model", type=str, default=DEFAULT_MODEL, help="Preferred Gemini TTS model")
    parser.add_argument("--emotion", type=str, default="storyteller", help="Emotion style key")
    parser.add_argument("--style", type=str, default="", help="Custom acting style guidance prompt")
    default_key_source = str(os.environ.get("REELS_STUDIO_GEMINI_KEY_SOURCE", "env")).strip().lower() or "env"
    if default_key_source not in ("auto", "env", "vps"):
        default_key_source = "env"
    parser.add_argument("--key-source", type=str, default=default_key_source, choices=["auto", "env", "vps"], help="API key source (default: env)")
    parser.add_argument("--ssh-host", type=str, default=os.environ.get("REELS_STUDIO_GEMINI_SSH_HOST", ""), help="Explicit SSH host alias for --key-source vps")
    parser.add_argument("--remote-env-file", type=str, default=os.environ.get("REELS_STUDIO_GEMINI_REMOTE_ENV_FILE", ""), help="Explicit POSIX env file path on VPS when --key-source vps")
    parser.add_argument("--timeout", type=int, default=REQUEST_TIMEOUT_SEC, help="HTTP timeout in seconds")
    args = parser.parse_args()

    if args.list_voices:
        payload = {
            "ok": True,
            "provider": "gemini",
            "default_voice": DEFAULT_VOICE,
            "default_model": DEFAULT_MODEL,
            "fallback_models": DEFAULT_MODELS[1:],
            "sample_rate": 48000,
            "channels": 2,
            "voices_count": len(GEMINI_VOICES),
            "voices": GEMINI_VOICES,
            "emotion_styles": list(EMOTION_STYLES.keys()),
        }
        print(json.dumps(payload, ensure_ascii=False))
        return 0

    loaded_keys: list[str] = []
    try:
        spoken = args.text
        source_paths: list[Path] = []
        if args.text_file:
            tf_path = validate_local_path(args.text_file, "text-file", must_exist=True)
            source_paths.append(tf_path)
            spoken = tf_path.read_text(encoding="utf8")
        spoken = str(spoken or "").strip()
        if not spoken:
            raise ValueError("Input text is empty")
        if not args.out:
            raise ValueError("--out <file.wav> is required")

        out_path = validate_local_path(args.out, "out", must_exist=False)
        assert_distinct_source_and_dest(source_paths, out_path)
        requested_model = validate_model(args.model)
        voice = validate_voice(args.voice)
        emotion_key = str(args.emotion or "storyteller").strip().lower()
        style = str(args.style or "").strip() or EMOTION_STYLES.get(emotion_key) or EMOTION_STYLES["storyteller"]

        loaded_keys = load_keys_from_env()
        source = args.key_source
        vps_opted_in = str(os.environ.get("REELS_STUDIO_GEMINI_VPS", "")).strip() == "1" and bool(str(args.ssh_host or "").strip())
        if source == "auto":
            source = "env" if (loaded_keys or not vps_opted_in) else "vps"
        if source == "vps" and not str(args.ssh_host or "").strip():
            raise ValueError("--ssh-host <host> (or REELS_STUDIO_GEMINI_SSH_HOST) is required when --key-source vps")

        overall_deadline = time.monotonic() + BRIDGE_WORK_BUDGET_SEC
        with tempfile.TemporaryDirectory(prefix="reels-gemini-tts-") as tmp_str:
            tmp_dir = Path(tmp_str)
            raw_wav = tmp_dir / "gemini_raw.wav"
            if source == "env":
                timeout_sec = max(5, min(180, int(args.timeout)))
                api_base, allow_mock = resolve_api_base()
                meta = synth_local_env(
                    keys=loaded_keys,
                    api_base=api_base,
                    allow_mock=allow_mock,
                    requested_model=requested_model,
                    voice=voice,
                    style=style,
                    text=spoken,
                    timeout_sec=timeout_sec,
                    deadline=overall_deadline,
                    raw_wav_path=raw_wav,
                )
            else:
                timeout_sec = max(5, min(140, int(args.timeout)))
                meta = synth_remote_vps(
                    ssh_host=args.ssh_host,
                    remote_env_file=args.remote_env_file,
                    requested_model=requested_model,
                    voice=voice,
                    style=style,
                    text=spoken,
                    timeout_sec=timeout_sec,
                    deadline=overall_deadline,
                    tmp_dir=tmp_dir,
                    raw_wav_path=raw_wav,
                )

            resampler_filter = resample_to_48k_stereo_pcm(raw_wav, out_path, deadline=overall_deadline)
            sr, ch, dur = inspect_wav(out_path)

        result = {
            "ok": True,
            "provider": "gemini",
            "model_used": meta.get("model_used"),
            "voice": meta.get("voice") or voice,
            "key_slot_used": meta.get("key_slot_used"),
            "key_source": meta.get("key_source") or source,
            "remote_cleanup_ok": meta.get("remote_cleanup_ok"),
            "single_shot": True,
            "atempo_applied": False,
            "resampler": resampler_filter,
            "sample_rate": sr,
            "channels": ch,
            "duration": dur,
            "out": str(out_path),
        }
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as exc:
        err_msg = redact_secrets(str(exc), loaded_keys)
        log_err(f"[gemini-tts] ERROR: {err_msg}", loaded_keys)
        print(json.dumps({"ok": False, "provider": "gemini", "error": err_msg}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
