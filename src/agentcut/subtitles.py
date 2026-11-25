"""ASS subtitle styling (karaoke, hormozi, editorial, clean) and FFmpeg subtitle burning."""

from __future__ import annotations

import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import guard_not_overwrite_source, probe_media, require_ffmpeg, run_cmd, safe_write_text, write_provenance
from .transcript import parse_srt_or_vtt

STYLES: dict[str, dict[str, Any]] = {
    "karaoke": {
        "font": "Arial",
        "fontsize": 64,
        "primary": "&H000AD6FF",  # Highlight gold (#FFD60A in BGR)
        "secondary": "&H00FFFFFF",
        "outline_color": "&H00000000",
        "back_color": "&H90000000",
        "bold": -1,
        "outline": 5,
        "shadow": 2,
        "border_style": 1,
    },
    "hormozi": {
        "font": "Arial",
        "fontsize": 72,
        "primary": "&H0000E5FF",  # Vivid yellow-gold
        "secondary": "&H00FFFFFF",
        "outline_color": "&H00000000",
        "back_color": "&H80000000",
        "bold": -1,
        "outline": 6,
        "shadow": 3,
        "border_style": 1,
    },
    "editorial": {
        "font": "Helvetica Neue",
        "fontsize": 54,
        "primary": "&H00FFFFFF",
        "secondary": "&H00E0E0E0",
        "outline_color": "&H00111827",
        "back_color": "&HC0111827",
        "bold": -1,
        "outline": 2,
        "shadow": 0,
        "border_style": 3,
    },
    "clean": {
        "font": "Helvetica Neue",
        "fontsize": 52,
        "primary": "&H00FFFFFF",
        "secondary": "&H00FFFFFF",
        "outline_color": "&H00000000",
        "back_color": "&H66000000",
        "bold": 0,
        "outline": 3,
        "shadow": 1,
        "border_style": 1,
    },
}


def _fmt_ass_time(sec: float) -> str:
    cs_total = max(0, int(round(sec * 100)))
    hrs, rem = divmod(cs_total, 360_000)
    mins, rem = divmod(rem, 6_000)
    secs, cs = divmod(rem, 100)
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def _escape_ass_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


def safe_ffmpeg_tempdir(prefix: str = "agentcut_") -> tempfile.TemporaryDirectory[str]:
    """Create a temp directory whose path has no FFmpeg filtergraph metacharacters even if TMPDIR has apostrophes."""
    base = os.environ.get("TMPDIR") or tempfile.gettempdir()
    unsafe_chars = "':;,[]\\"
    if any(ch in base for ch in unsafe_chars):
        posix_tmp = Path("/tmp")
        if posix_tmp.is_dir() and os.access(posix_tmp, os.W_OK):
            return tempfile.TemporaryDirectory(prefix=prefix, dir=str(posix_tmp))
    return tempfile.TemporaryDirectory(prefix=prefix)


def stage_ass_for_ffmpeg(ass_path: Path, tmp_dir: Path) -> str:
    """Copy ASS file to a punctuation-free temp path so apostrophes/colons in user paths or TMPDIR never break FFmpeg."""
    staged = tmp_dir / "subs.ass"
    shutil.copy2(ass_path, staged)
    return str(staged).replace("\\", "/").replace(":", "\\:").replace("'", "'\\\\\\''")


def _normalize_kw(token: str) -> str:
    return re.sub(r"[^\w%]+", "", token.strip().lower())


def build_ass_file(
    segments: list[dict[str, Any]],
    out_ass: Path,
    style: str = "karaoke",
    width: int = 1080,
    height: int = 1920,
    position: str = "bottom_safe",
    highlight_words: list[str] | None = None,
    title_banner: str | None = None,
    duration_sec: float | None = None,
    time_offset: float = 0.0,
    protected_sources: list[Path | None] | None = None,
) -> Path:
    """Create an ASS file supporting karaoke word sweep, keyword accents, and center-seam podcast layout."""
    if style not in STYLES:
        raise AgentCutError("E-agentcut-core-003", f"Unknown subtitle style: {style}", exit_code=2)
    st = STYLES[style]
    if position == "center_seam":
        alignment = 5
        margin_v = 0
    else:
        alignment = 2
        margin_v = int(height * 0.16)

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{st['font']},{st['fontsize']},{st['primary']},{st['secondary']},{st['outline_color']},{st['back_color']},{st['bold']},0,0,0,100,100,0,0,{st['border_style']},{st['outline']},{st['shadow']},{alignment},72,72,{margin_v},1
Style: HookTitle,Arial,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&HCC0F172A,-1,0,0,0,100,100,0,0,3,10,0,8,56,56,74,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    hl_raw = {w.strip().lower() for w in (highlight_words or []) if w.strip()}
    hl_norm = {_normalize_kw(w) for w in hl_raw if _normalize_kw(w)}
    events: list[str] = []

    if title_banner:
        end_title = duration_sec if duration_sec and duration_sec > 0 else 60.0
        events.append(
            f"Dialogue: 2,0:00:00.00,{_fmt_ass_time(end_title)},HookTitle,,0,0,0,,{_escape_ass_text(title_banner.strip())}"
        )

    for seg in segments:
        s_t = float(seg["start"]) - time_offset
        e_t = float(seg["end"]) - time_offset
        if e_t <= 0.0:
            continue
        s_t = max(0.0, s_t)
        if duration_sec is not None and s_t >= duration_sec:
            continue
        if duration_sec is not None:
            e_t = min(duration_sec, e_t)
        if e_t - s_t < 0.05:
            continue

        raw_text = str(seg["text"]).strip()
        words = raw_text.split()
        if not words:
            continue
        dur_cs = max(10, int(round((e_t - s_t) * 100)))
        per_word_cs = max(5, dur_cs // len(words))

        rendered_tokens: list[str] = []
        for w in words:
            esc = _escape_ass_text(w)
            w_lower = w.strip().lower()
            w_norm = _normalize_kw(w)
            is_hl = (w_lower in hl_raw) or (bool(w_norm) and w_norm in hl_norm)
            if style in ("karaoke", "hormozi"):
                if is_hl:
                    rendered_tokens.append(f"{{\\kf{per_word_cs}\\c&H0022EEFF&}}{esc}{{\\r}}")
                else:
                    rendered_tokens.append(f"{{\\kf{per_word_cs}}}{esc}")
            else:
                if is_hl:
                    rendered_tokens.append(f"{{\\c&H000AD6FF&}}{esc}{{\\r}}")
                else:
                    rendered_tokens.append(esc)

        line_text = " ".join(rendered_tokens)
        events.append(f"Dialogue: 1,{_fmt_ass_time(s_t)},{_fmt_ass_time(e_t)},Default,,0,0,0,,{line_text}")

    return safe_write_text(out_ass, header + "\n".join(events) + "\n", *(protected_sources or []))


def burn_subtitles(
    video_path: Path,
    srt_path: Path,
    out_path: Path,
    style: str = "karaoke",
    highlight_words: list[str] | None = None,
    position: str = "bottom_safe",
) -> dict[str, Any]:
    """Burn styled ASS subtitles onto a video without touching source media."""
    ffmpeg, _ = require_ffmpeg()
    meta = probe_media(video_path)
    if not meta["has_video"]:
        raise AgentCutError("E-agentcut-core-002", f"Input has no video stream: {video_path}", exit_code=2)
    resolved_out = guard_not_overwrite_source(out_path, video_path, srt_path)
    segments = parse_srt_or_vtt(srt_path)
    if not segments:
        raise AgentCutError("E-agentcut-core-003", f"No subtitle segments parsed from {srt_path}", exit_code=2)

    ass_path = resolved_out.with_suffix(".ass")
    build_ass_file(
        segments=segments,
        out_ass=ass_path,
        style=style,
        width=meta["width"] or 1080,
        height=meta["height"] or 1920,
        position=position,
        highlight_words=highlight_words,
        duration_sec=meta["duration_sec"],
        protected_sources=[video_path, srt_path],
    )
    with safe_ffmpeg_tempdir(prefix="agentcut_sub_") as td:
        staged_ass = stage_ass_for_ffmpeg(ass_path, Path(td))
        vf = f"ass='{staged_ass}'"
        cmd = [
            ffmpeg,
            "-y",
            "-i",
            str(video_path),
            "-vf",
            vf,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
        ]
        if meta["has_audio"]:
            cmd.extend(["-c:a", "copy"])
        cmd.extend(["-movflags", "+faststart", str(resolved_out)])

        proc = run_cmd(cmd, timeout=300)
        if proc.returncode != 0:
            raise AgentCutError("E-agentcut-core-004", "Subtitle burn render failed.", exit_code=1, detail=proc.stderr)

    prov = write_provenance(
        resolved_out,
        command="sub",
        inputs=[str(video_path), str(srt_path)],
        params={"style": style, "position": position, "highlight": highlight_words or []},
    )
    return {
        "ok": True,
        "command": "sub",
        "output": str(resolved_out),
        "ass_path": str(ass_path),
        "provenance": str(prov),
        "video": probe_media(resolved_out),
    }
