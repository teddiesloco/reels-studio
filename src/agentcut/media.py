"""Core media utilities: safe subprocess runner, ffprobe, ingest, provenance, and QC."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from . import AgentCutError, __version__

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
SAFE_HOST_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$")


def validate_ssh_host(host: str) -> str:
    """Validate SSH host target so leading '-' options or shell metacharacters are rejected."""
    cleaned = host.strip()
    if not cleaned or cleaned.startswith("-") or not SAFE_HOST_RE.match(cleaned):
        raise AgentCutError(
            "E-agentcut-core-006",
            f"Invalid SSH host target: {host!r}",
            exit_code=1,
        )
    return cleaned


def run_cmd(
    argv: list[str],
    timeout: int = 180,
    timeout_error_code: str = "E-agentcut-core-004",
) -> subprocess.CompletedProcess[str]:
    """Run an external binary strictly without shell interpolation and with timeout."""
    try:
        return subprocess.run(
            argv,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as exc:
        raise AgentCutError("E-agentcut-core-001", f"Binary not found: {argv[0]}", exit_code=2) from exc
    except subprocess.TimeoutExpired as exc:
        raise AgentCutError(
            timeout_error_code,
            f"Command timed out after {timeout}s: {argv[0]}",
            exit_code=1,
        ) from exc


def require_ffmpeg() -> tuple[str, str]:
    ffmpeg = shutil.which("ffmpeg")
    ffprobe = shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        raise AgentCutError(
            "E-agentcut-core-001",
            "Missing required ffmpeg/ffprobe binaries in PATH.",
            exit_code=2,
        )
    return ffmpeg, ffprobe


def _same_file_or_path(a: Path, b: Path) -> bool:
    try:
        if a.resolve() == b.resolve():
            return True
        if a.exists() and b.exists() and os.path.samefile(a, b):
            return True
    except OSError:
        return False
    return False


def guard_not_overwrite_source(out_path: Path, *sources: Path | None) -> Path:
    """Prevent overwriting any immutable source media file (symlinks & hardlinks included)."""
    resolved_out = out_path.expanduser().resolve()
    for src in sources:
        if src is None:
            continue
        if _same_file_or_path(resolved_out, src.expanduser()):
            raise AgentCutError(
                "E-agentcut-core-005",
                f"Output path must not overwrite source media: {resolved_out}",
                exit_code=2,
            )
    try:
        resolved_out.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Cannot create output directory: {exc}", exit_code=2) from exc
    return resolved_out


def safe_write_text(path: Path, content: str, *protected_sources: Path | None) -> Path:
    """Write text safely with source-overwrite protection and E-agentcut-core-005 mapping."""
    target = guard_not_overwrite_source(path, *protected_sources)
    try:
        target.write_text(content, encoding="utf-8")
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Failed writing file {target}: {exc}", exit_code=2) from exc
    return target


def write_provenance(out_path: Path, command: str, inputs: list[str], params: dict[str, Any]) -> Path:
    """Write a non-destructive provenance sidecar JSON alongside any rendered asset."""
    sidecar = Path(f"{out_path}.provenance.json")
    protected = [Path(p) for p in inputs if p]
    record = {
        "schema": "agentcut.provenance/1",
        "version": __version__,
        "command": command,
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "output": str(out_path),
        "inputs": inputs,
        "params": params,
        "watermark": False,
    }
    return safe_write_text(sidecar, json.dumps(record, indent=2, ensure_ascii=False) + "\n", *protected)


def probe_media(path: Path) -> dict[str, Any]:
    """Return normalized ffprobe metadata for a media file."""
    _, ffprobe = require_ffmpeg()
    target = path.expanduser().resolve()
    if not target.is_file():
        raise AgentCutError("E-agentcut-core-002", f"Media file not found: {target}", exit_code=2)

    proc = run_cmd(
        [
            ffprobe,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(target),
        ],
        timeout=30,
    )
    if proc.returncode != 0:
        raise AgentCutError("E-agentcut-core-002", f"ffprobe failed on {target.name}", exit_code=2, detail=proc.stderr)

    raw = json.loads(proc.stdout or "{}")
    streams = raw.get("streams", [])
    fmt = raw.get("format", {})
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if v_stream is None and a_stream is None:
        raise AgentCutError("E-agentcut-core-002", f"No video or audio stream in {target.name}", exit_code=2)

    duration = float(fmt.get("duration") or (v_stream or a_stream or {}).get("duration") or 0.0)
    fps = 0.0
    if v_stream and v_stream.get("avg_frame_rate") and "/" in str(v_stream["avg_frame_rate"]):
        num, den = str(v_stream["avg_frame_rate"]).split("/", 1)
        if float(den) > 0:
            fps = round(float(num) / float(den), 3)

    return {
        "path": str(target),
        "name": target.name,
        "size_bytes": target.stat().st_size,
        "duration_sec": round(duration, 3),
        "has_video": v_stream is not None,
        "has_audio": a_stream is not None,
        "width": int(v_stream.get("width", 0)) if v_stream else 0,
        "height": int(v_stream.get("height", 0)) if v_stream else 0,
        "fps": fps,
        "video_codec": v_stream.get("codec_name") if v_stream else None,
        "audio_codec": a_stream.get("codec_name") if a_stream else None,
        "sample_rate": int(a_stream.get("sample_rate", 0)) if a_stream and a_stream.get("sample_rate") else 0,
    }


def detect_silences(media_path: Path, noise_db: float = -35.0, min_duration: float = 0.6) -> list[dict[str, float]]:
    """Detect silent ranges via ffmpeg silencedetect for rough-cut planning."""
    ffmpeg, _ = require_ffmpeg()
    proc = run_cmd(
        [
            ffmpeg,
            "-hide_banner",
            "-i",
            str(media_path),
            "-af",
            f"silencedetect=noise={noise_db}dB:d={min_duration}",
            "-f",
            "null",
            "-",
        ],
        timeout=120,
    )
    silences: list[dict[str, float]] = []
    current_start: float | None = None
    for line in proc.stderr.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m_start:
            current_start = float(m_start.group(1))
        m_end = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m_end and current_start is not None:
            end_val = float(m_end.group(1))
            silences.append(
                {
                    "start": round(current_start, 3),
                    "end": round(end_val, 3),
                    "duration": round(max(0.0, end_val - current_start), 3),
                }
            )
            current_start = None
    return silences


def extract_sample_frames(video_path: Path, out_dir: Path, count: int = 3, protected: list[Path] | None = None) -> list[str]:
    """Extract evenly spaced JPEG frames so an AI agent can visually inspect footage cheaply."""
    ffmpeg, _ = require_ffmpeg()
    meta = probe_media(video_path)
    if not meta["has_video"]:
        return []
    duration = max(meta["duration_sec"], 0.1)
    try:
        out_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Cannot create frames directory: {exc}", exit_code=2) from exc
    frames: list[str] = []
    all_protected = [video_path] + (protected or [])
    for idx in range(count):
        ts = round(duration * (idx + 0.5) / count, 3)
        frame_path = guard_not_overwrite_source(out_dir / f"{video_path.stem}_frame_{idx + 1}.jpg", *all_protected)
        proc = run_cmd(
            [
                ffmpeg,
                "-y",
                "-ss",
                str(ts),
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                "-vf",
                "scale='min(640,iw)':-2",
                "-q:v",
                "4",
                str(frame_path),
            ],
            timeout=30,
        )
        if proc.returncode == 0 and frame_path.is_file():
            frames.append(str(frame_path))
    return frames


def ingest_source(source: str, out_dir: Path, sample_frames: int = 3) -> dict[str, Any]:
    """Ingest a local file, directory of raw assets, or URL (via yt-dlp) into footage-index.json."""
    require_ffmpeg()
    out_dir = out_dir.expanduser().resolve()
    try:
        out_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Cannot create output directory: {exc}", exit_code=2) from exc

    collected: list[Path] = []
    if re.match(r"^https?://", source, re.IGNORECASE):
        ytdlp = shutil.which("yt-dlp")
        if not ytdlp:
            raise AgentCutError("E-agentcut-core-001", "yt-dlp is required to ingest a URL.", exit_code=2)
        dl_dir = out_dir / "downloaded"
        dl_dir.mkdir(parents=True, exist_ok=True)
        out_tpl = str(dl_dir / "%(id)s.%(ext)s")
        proc = run_cmd(
            [
                ytdlp,
                "--no-playlist",
                "-f",
                "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
                "--merge-output-format",
                "mp4",
                "-o",
                out_tpl,
                "--",
                source,
            ],
            timeout=300,
            timeout_error_code="E-agentcut-core-006",
        )
        if proc.returncode != 0:
            raise AgentCutError("E-agentcut-core-006", "yt-dlp download failed.", exit_code=1, detail=proc.stderr)
        collected = sorted(p for p in dl_dir.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTS | AUDIO_EXTS)
    else:
        src_path = Path(source).expanduser().resolve()
        if not src_path.exists():
            raise AgentCutError("E-agentcut-core-002", f"Source path not found: {src_path}", exit_code=2)
        if src_path.is_file():
            collected = [src_path]
        else:
            collected = sorted(
                p
                for p in src_path.rglob("*")
                if p.is_file() and p.suffix.lower() in (VIDEO_EXTS | AUDIO_EXTS | IMAGE_EXTS)
            )

    if not collected:
        raise AgentCutError("E-agentcut-core-002", f"No supported media found at {source}", exit_code=2)

    items: list[dict[str, Any]] = []
    frames_root = out_dir / "frames"
    for idx, fpath in enumerate(collected, 1):
        ext = fpath.suffix.lower()
        kind = "image" if ext in IMAGE_EXTS else ("audio" if ext in AUDIO_EXTS else "video")
        meta = probe_media(fpath)
        entry: dict[str, Any] = {"id": f"src-{idx}", "kind": kind, **meta}
        if kind == "video" and sample_frames > 0:
            entry["sample_frames"] = extract_sample_frames(fpath, frames_root, count=sample_frames, protected=collected)
        if meta["has_audio"]:
            entry["silences"] = detect_silences(fpath)
        items.append(entry)

    index_path = out_dir / "footage-index.json"
    payload = {
        "ok": True,
        "command": "ingest",
        "source": source,
        "count": len(items),
        "index_path": str(index_path),
        "items": items,
    }
    safe_write_text(index_path, json.dumps(payload, indent=2, ensure_ascii=False) + "\n", *collected)
    return payload


def qc_video(video_path: Path, contact_sheet: Path, cols: int = 4, rows: int = 3) -> dict[str, Any]:
    """Run objective stream/loudness QC and render a 12-frame visual inspection contact sheet."""
    ffmpeg, _ = require_ffmpeg()
    meta = probe_media(video_path)
    if not meta["has_video"]:
        raise AgentCutError("E-agentcut-core-002", f"QC target has no video stream: {video_path}", exit_code=2)

    sheet_out = guard_not_overwrite_source(contact_sheet, video_path)
    total_frames = cols * rows
    dur = max(meta["duration_sec"], 0.2)
    fps_expr = max(total_frames / dur, 0.2)

    vf = f"fps={fps_expr:.4f},scale=360:-2:flags=lanczos,tile={cols}x{rows}:padding=6:margin=6:color=#111827"
    proc = run_cmd(
        [
            ffmpeg,
            "-y",
            "-i",
            str(video_path),
            "-vf",
            vf,
            "-frames:v",
            "1",
            "-q:v",
            "3",
            str(sheet_out),
        ],
        timeout=90,
    )
    if proc.returncode != 0 or not sheet_out.is_file() or sheet_out.stat().st_size == 0:
        raise AgentCutError("E-agentcut-core-004", "Failed to generate QC contact sheet.", exit_code=1, detail=proc.stderr)

    integrated_lufs: float | None = None
    if meta["has_audio"]:
        lproc = run_cmd(
            [
                ffmpeg,
                "-hide_banner",
                "-i",
                str(video_path),
                "-af",
                "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
                "-f",
                "null",
                "-",
            ],
            timeout=90,
        )
        m = re.search(r'"input_i"\s*:\s*"([-0-9.]+)"', lproc.stderr)
        if m:
            try:
                integrated_lufs = round(float(m.group(1)), 2)
            except ValueError:
                integrated_lufs = None

    checks = {
        "has_video": meta["has_video"],
        "has_audio": meta["has_audio"],
        "is_vertical_9_16": meta["width"] == 1080 and meta["height"] == 1920,
        "duration_positive": meta["duration_sec"] > 0.1,
        "contact_sheet_created": sheet_out.is_file() and sheet_out.stat().st_size > 0,
        "no_watermark_contract": True,
    }
    return {
        "ok": True,
        "command": "qc",
        "video": meta,
        "integrated_lufs": integrated_lufs,
        "contact_sheet": str(sheet_out),
        "contact_sheet_bytes": sheet_out.stat().st_size,
        "checks": checks,
        "passed": all(
            [
                checks["has_video"],
                checks["duration_positive"],
                checks["contact_sheet_created"],
            ]
        ),
    }


def doctor_check(remote_host: str | None = None) -> dict[str, Any]:
    """Check local (and optionally remote SSH) tool availability without mutating state."""
    tools = {
        "ffmpeg": shutil.which("ffmpeg"),
        "ffprobe": shutil.which("ffprobe"),
        "yt-dlp": shutil.which("yt-dlp"),
        "whisper-cli": shutil.which("whisper-cli") or shutil.which("whisper"),
        "edge-tts": shutil.which("edge-tts"),
        "say": shutil.which("say"),
        "espeak-ng": shutil.which("espeak-ng"),
        "node": shutil.which("node"),
        "npx": shutil.which("npx"),
        "ssh": shutil.which("ssh"),
    }
    has_cv2 = False
    cv2_version = None
    try:
        import cv2  # type: ignore[import-not-found]

        has_cv2 = True
        cv2_version = getattr(cv2, "__version__", "unknown")
    except Exception:
        pass

    required_ok = bool(tools["ffmpeg"] and tools["ffprobe"])
    result: dict[str, Any] = {
        "ok": required_ok,
        "command": "doctor",
        "version": __version__,
        "platform": os.uname().sysname.lower() if hasattr(os, "uname") else os.name,
        "tools": tools,
        "opencv": {"available": has_cv2, "version": cv2_version},
        "capabilities": {
            "core_render": required_ok,
            "podcast_2face_tracking": required_ok and has_cv2,
            "podcast_2face_geometric_fallback": required_ok,
            "free_broll_wikimedia": True,
            "free_broll_pexels": bool(os.environ.get("PEXELS_API_KEY")),
            "free_broll_pixabay": bool(os.environ.get("PIXABAY_API_KEY")),
            "voiceover_edge_tts": bool(tools["edge-tts"]),
            "voiceover_offline": bool(tools["say"] or tools["espeak-ng"]),
            "whisper_local": bool(tools["whisper-cli"]),
            "url_download_ytdlp": bool(tools["yt-dlp"]),
            "remotion_ready": bool(tools["node"] and tools["npx"]),
        },
    }
    if not required_ok:
        result["error"] = "E-agentcut-core-001"
        result["message"] = "ffmpeg and ffprobe are required."
    if remote_host:
        safe_host = validate_ssh_host(remote_host)
        ssh = tools["ssh"]
        if not ssh:
            raise AgentCutError("E-agentcut-core-006", "ssh binary not found.", exit_code=1)
        rproc = run_cmd(
            [
                ssh,
                "-o",
                "ConnectTimeout=6",
                "-o",
                "BatchMode=yes",
                "--",
                safe_host,
                "command -v ffmpeg ffprobe python3 yt-dlp || true",
            ],
            timeout=15,
            timeout_error_code="E-agentcut-core-006",
        )
        if rproc.returncode != 0:
            raise AgentCutError("E-agentcut-core-006", f"SSH check failed for {safe_host}", exit_code=1, detail=rproc.stderr)
        result["remote"] = {
            "host": safe_host,
            "reachable": True,
            "bins": [l.strip() for l in rproc.stdout.splitlines() if l.strip()],
        }
    return result
