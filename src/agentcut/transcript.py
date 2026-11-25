"""Transcription (whisper-cli / SRT-VTT import) and heuristic viral clip scoring."""

from __future__ import annotations

import json
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import guard_not_overwrite_source, probe_media, require_ffmpeg, run_cmd, safe_write_text

HOOK_SIGNALS = (
    "?",
    "!",
    "bí mật",
    "sai lầm",
    "đừng",
    "tại sao",
    "sự thật",
    "cách",
    "secret",
    "mistake",
    "never",
    "stop",
    "why",
    "truth",
    "how to",
    "million",
    "tỷ",
    "triệu",
    "%",
    "10x",
    "ai ",
    "viral",
)


def parse_timestamp(raw: str) -> float:
    cleaned = raw.strip().replace(",", ".")
    parts = cleaned.split(":")
    if len(parts) == 3:
        return round(int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2]), 3)
    if len(parts) == 2:
        return round(int(parts[0]) * 60 + float(parts[1]), 3)
    return round(float(cleaned), 3)


def format_srt_ts(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hrs, rem = divmod(ms_total, 3_600_000)
    mins, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def parse_srt_or_vtt(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        raise AgentCutError("E-agentcut-core-002", f"Subtitle file not found: {path}", exit_code=2)
    text = path.read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    blocks = re.split(r"\r?\n\r?\n+", text.strip())
    segments: list[dict[str, Any]] = []
    for block in blocks:
        lines = [l.strip() for l in block.splitlines() if l.strip()]
        if not lines or lines[0].upper().startswith("WEBVTT"):
            continue
        ts_idx = next((i for i, l in enumerate(lines) if "-->" in l), None)
        if ts_idx is None:
            continue
        ts_line = lines[ts_idx]
        m = re.match(r"([0-9:.,]+)\s*-->\s*([0-9:.,]+)", ts_line)
        if not m:
            continue
        start = parse_timestamp(m.group(1))
        end = parse_timestamp(m.group(2))
        body = " ".join(lines[ts_idx + 1 :]).strip()
        body = re.sub(r"<[^>]+>", "", body).strip()
        if body and end > start:
            segments.append({"start": start, "end": end, "text": body})
    return segments


def write_srt(segments: list[dict[str, Any]], out_path: Path, *protected: Path | None) -> Path:
    chunks: list[str] = []
    for idx, seg in enumerate(segments, 1):
        chunks.append(
            f"{idx}\n{format_srt_ts(float(seg['start']))} --> {format_srt_ts(float(seg['end']))}\n{seg['text']}\n"
        )
    return safe_write_text(out_path, "\n".join(chunks), *protected)


def transcribe_media(
    media_path: Path,
    out_dir: Path,
    lang: str = "auto",
    model_path: Path | None = None,
    srt_in: Path | None = None,
) -> dict[str, Any]:
    """Transcribe media via whisper-cli or import existing SRT/VTT into normalized transcript.json."""
    out_dir = out_dir.expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    segments: list[dict[str, Any]]
    engine: str
    if srt_in is not None:
        segments = parse_srt_or_vtt(srt_in.expanduser().resolve())
        engine = "srt-import"
    else:
        meta = probe_media(media_path)
        if not meta["has_audio"]:
            raise AgentCutError("E-agentcut-core-002", f"Media has no audio stream: {media_path}", exit_code=2)
        whisper_bin = shutil.which("whisper-cli")
        if not whisper_bin:
            raise AgentCutError(
                "E-agentcut-core-004",
                "whisper-cli not found in PATH; install whisper-cpp or pass --srt-in.",
                exit_code=1,
            )
        if model_path is None or not model_path.expanduser().is_file():
            raise AgentCutError(
                "E-agentcut-core-004",
                "Whisper GGML model file (.bin) is required via --model when running whisper-cli, or pass --srt-in.",
                exit_code=1,
            )
        ffmpeg, _ = require_ffmpeg()
        with tempfile.TemporaryDirectory(prefix="agentcut_asr_") as td:
            wav = Path(td) / "audio16k.wav"
            aproc = run_cmd(
                [ffmpeg, "-y", "-i", str(media_path), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(wav)],
                timeout=120,
            )
            if aproc.returncode != 0:
                raise AgentCutError("E-agentcut-core-004", "Audio extraction for whisper failed.", exit_code=1, detail=aproc.stderr)
            out_prefix = Path(td) / "out"
            wcmd = [whisper_bin, "-m", str(model_path.expanduser().resolve()), "-f", str(wav), "-osrt", "-of", str(out_prefix)]
            if lang and lang != "auto":
                wcmd.extend(["-l", lang])
            wproc = run_cmd(wcmd, timeout=600)
            srt_file = Path(f"{out_prefix}.srt")
            if wproc.returncode != 0 or not srt_file.is_file():
                raise AgentCutError("E-agentcut-core-004", "whisper-cli transcription failed.", exit_code=1, detail=wproc.stderr)
            segments = parse_srt_or_vtt(srt_file)
            engine = "whisper-cli"

    if not segments:
        raise AgentCutError("E-agentcut-core-003", "Transcription produced 0 valid segments.", exit_code=2)

    protected = [media_path, srt_in]
    srt_out = write_srt(segments, out_dir / "transcript.srt", *protected)
    json_out = out_dir / "transcript.json"
    payload = {
        "ok": True,
        "command": "transcribe",
        "engine": engine,
        "source": str(media_path.expanduser().resolve()) if media_path else None,
        "segment_count": len(segments),
        "srt_path": str(srt_out),
        "transcript_path": str(json_out),
        "segments": segments,
    }
    safe_write_text(json_out, json.dumps(payload, indent=2, ensure_ascii=False) + "\n", *protected)
    return payload


def score_viral_clips(
    transcript_json: Path,
    out_path: Path | None = None,
    top_k: int = 3,
    min_sec: float = 15.0,
    max_sec: float = 60.0,
) -> dict[str, Any]:
    """Deterministically rank viral short-clip candidate windows from transcript.json."""
    if min_sec < 5.0 or max_sec > 180.0 or min_sec > max_sec:
        raise AgentCutError(
            "E-agentcut-core-003",
            f"Invalid window bounds: min_sec={min_sec}, max_sec={max_sec} (expected 5 <= min <= max <= 180).",
            exit_code=2,
        )
    tpath = transcript_json.expanduser().resolve()
    if not tpath.is_file():
        raise AgentCutError("E-agentcut-core-002", f"Transcript JSON not found: {tpath}", exit_code=2)

    data = json.loads(tpath.read_text(encoding="utf-8"))
    segments: list[dict[str, Any]] = data.get("segments", []) if isinstance(data, dict) else data
    if not segments:
        raise AgentCutError("E-agentcut-core-003", "Transcript contains no segments.", exit_code=2)

    raw_windows: list[dict[str, Any]] = []
    n = len(segments)
    for i in range(n):
        start = float(segments[i]["start"])
        texts: list[str] = []
        for j in range(i, n):
            end = float(segments[j]["end"])
            dur = round(end - start, 3)
            texts.append(str(segments[j]["text"]).strip())
            if dur < min_sec:
                continue
            if dur > max_sec:
                break
            joined = " ".join(texts)
            lower = joined.lower()
            first_hook = texts[0].lower()
            words = re.findall(r"\w+", joined)
            wps = len(words) / max(dur, 1.0)
            hook_hits = sum(1 for kw in HOOK_SIGNALS if kw in first_hook)
            body_hits = sum(1 for kw in HOOK_SIGNALS if kw in lower)
            num_bonus = 1.5 if re.search(r"\b\d+([.,]\d+)?%?\b", joined) else 0.0
            punct_bonus = 1.5 if ("?" in texts[0] or "!" in texts[0]) else 0.0
            pacing_score = min(3.0, wps)
            ideal_dur_bonus = 2.0 if 25.0 <= dur <= 50.0 else 1.0
            score = round(hook_hits * 3.0 + body_hits * 1.2 + num_bonus + punct_bonus + pacing_score + ideal_dur_bonus, 2)
            raw_windows.append(
                {
                    "start": round(start, 3),
                    "end": round(end, 3),
                    "duration_sec": dur,
                    "score": score,
                    "hook_preview": texts[0][:100],
                    "text": joined,
                    "reasons": [
                        f"hook_signals={hook_hits}",
                        f"body_signals={body_hits}",
                        f"pacing_wps={wps:.2f}",
                    ],
                }
            )

    # Fallback: if total transcript is shorter than min_sec, emit full span
    if not raw_windows:
        start = float(segments[0]["start"])
        end = float(segments[-1]["end"])
        joined = " ".join(str(s["text"]).strip() for s in segments)
        raw_windows.append(
            {
                "start": round(start, 3),
                "end": round(end, 3),
                "duration_sec": round(max(0.1, end - start), 3),
                "score": 1.0,
                "hook_preview": str(segments[0]["text"])[:100],
                "text": joined,
                "reasons": ["full_transcript_fallback"],
            }
        )

    raw_windows.sort(key=lambda w: (-w["score"], w["start"]))

    # Non-overlapping greedy selection (allow <= 25% overlap)
    selected: list[dict[str, Any]] = []
    for cand in raw_windows:
        overlap = False
        for chosen in selected:
            inter = max(0.0, min(cand["end"], chosen["end"]) - max(cand["start"], chosen["start"]))
            if inter / max(min(cand["duration_sec"], chosen["duration_sec"]), 0.1) > 0.25:
                overlap = True
                break
        if not overlap:
            selected.append({"rank": len(selected) + 1, **cand})
        if len(selected) >= max(1, top_k):
            break

    payload = {
        "ok": True,
        "command": "viral-score",
        "source_transcript": str(tpath),
        "count": len(selected),
        "candidates": selected,
    }
    if out_path is not None:
        resolved = guard_not_overwrite_source(out_path, tpath)
        safe_write_text(resolved, json.dumps(payload, indent=2, ensure_ascii=False) + "\n", tpath)
        payload["output"] = str(resolved)
    return payload
