"""Dual-speaker podcast vertical 9:16 split-screen renderer with lightweight OpenCV face tracking."""

from __future__ import annotations

import statistics
import tempfile
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import guard_not_overwrite_source, probe_media, require_ffmpeg, run_cmd, write_provenance
from .subtitles import build_ass_file, safe_ffmpeg_tempdir, stage_ass_for_ffmpeg
from .transcript import parse_srt_or_vtt


def _even(val: int, minimum: int = 2) -> int:
    v = max(minimum, int(val))
    return v - (v % 2)


def detect_dual_faces(video_path: Path, start: float, end: float, samples: int = 8) -> dict[str, Any]:
    """Detect median (cx, cy) of left & right speakers using lightweight OpenCV Haar cascades.

    Falls back deterministically to geometric centers (0.25W, 0.75W) if cv2 is unavailable or
    a speaker's face is not detected.
    """
    meta = probe_media(video_path)
    w, h = meta["width"], meta["height"]
    if w <= 0 or h <= 0:
        raise AgentCutError("E-agentcut-core-002", f"Invalid video dimensions {w}x{h}", exit_code=2)

    left_xs: list[float] = []
    left_ys: list[float] = []
    right_xs: list[float] = []
    right_ys: list[float] = []
    engine = "fallback"

    try:
        import cv2  # type: ignore[import-not-found]

        cascade_path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
        if cascade_path.is_file():
            detector = cv2.CascadeClassifier(str(cascade_path))
            cap = cv2.VideoCapture(str(video_path))
            if cap.isOpened():
                dur = max(end - start, 0.2)
                for idx in range(max(2, samples)):
                    ts_ms = (start + dur * (idx + 0.5) / max(2, samples)) * 1000.0
                    cap.set(cv2.CAP_PROP_POS_MSEC, ts_ms)
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        continue
                    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                    faces = detector.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(48, 48))
                    for fx, fy, fw, fh in faces:
                        cx = float(fx) + float(fw) / 2.0
                        cy = float(fy) + float(fh) / 2.0
                        if cx < w / 2.0:
                            left_xs.append(cx)
                            left_ys.append(cy)
                        else:
                            right_xs.append(cx)
                            right_ys.append(cy)
                cap.release()
                if left_xs and right_xs:
                    engine = "opencv-haar"
                elif left_xs or right_xs:
                    engine = "opencv-partial-fallback"
    except Exception:
        engine = "fallback"

    left_cx = statistics.median(left_xs) if left_xs else w * 0.25
    left_cy = statistics.median(left_ys) if left_ys else h * 0.45
    right_cx = statistics.median(right_xs) if right_xs else w * 0.75
    right_cy = statistics.median(right_ys) if right_ys else h * 0.45

    return {
        "engine": engine,
        "source_width": w,
        "source_height": h,
        "left": {
            "cx": round(left_cx, 1),
            "cy": round(left_cy, 1),
            "detections": len(left_xs),
            "mode": "opencv-haar" if left_xs else "fallback",
        },
        "right": {
            "cx": round(right_cx, 1),
            "cy": round(right_cy, 1),
            "detections": len(right_xs),
            "mode": "opencv-haar" if right_xs else "fallback",
        },
    }


def _compute_crop_box(cx: float, cy: float, src_w: int, src_h: int, target_w: int, target_h: int, half_bounds: tuple[int, int] | None = None) -> tuple[int, int, int, int]:
    """Compute an even crop box matching target aspect ratio centered on (cx, cy) clamped inside bounds."""
    target_ar = target_w / target_h
    bound_min_x, bound_max_x = half_bounds if half_bounds else (0, src_w)
    avail_w = max(64, bound_max_x - bound_min_x)
    crop_w = avail_w
    crop_h = int(round(crop_w / target_ar))
    if crop_h > src_h:
        crop_h = src_h
        crop_w = int(round(crop_h * target_ar))
    crop_w = _even(min(crop_w, avail_w))
    crop_h = _even(min(crop_h, src_h))

    x = int(round(cx - crop_w / 2.0))
    y = int(round(cy - crop_h / 2.0))
    x = max(bound_min_x, min(x, bound_max_x - crop_w))
    y = max(0, min(y, src_h - crop_h))
    return crop_w, crop_h, x - (x % 2), y - (y % 2)


def render_split_podcast(
    video_path: Path,
    out_path: Path,
    start: float = 0.0,
    end: float | None = None,
    layout: str = "split-2face",
    subs_path: Path | None = None,
    sub_style: str = "hormozi",
    highlight_words: list[str] | None = None,
    title: str | None = None,
    loudnorm: bool = True,
) -> dict[str, Any]:
    """Render a 1080x1920 viral podcast Short with 2-face top/bottom split or single-speaker tracking."""
    ffmpeg, _ = require_ffmpeg()
    meta = probe_media(video_path)
    if not meta["has_video"]:
        raise AgentCutError("E-agentcut-core-002", f"Source has no video stream: {video_path}", exit_code=2)

    dur_total = meta["duration_sec"]
    clip_end = dur_total if end is None else float(end)
    clip_start = float(start)
    if clip_start < 0 or clip_end <= clip_start or clip_start >= dur_total:
        raise AgentCutError(
            "E-agentcut-core-003",
            f"Invalid clip range start={clip_start}, end={clip_end} for duration={dur_total}s.",
            exit_code=2,
        )
    clip_end = min(clip_end, dur_total)
    clip_dur = round(clip_end - clip_start, 3)

    if layout not in ("split-2face", "active-speaker", "single-center"):
        raise AgentCutError("E-agentcut-core-003", f"Unsupported layout: {layout}", exit_code=2)

    resolved_out = guard_not_overwrite_source(out_path, video_path, subs_path)
    faces = detect_dual_faces(video_path, clip_start, clip_end)
    w, h = faces["source_width"], faces["source_height"]

    # Build optional ASS overlay (subtitles + optional top hook title banner)
    ass_path: Path | None = None
    if subs_path is not None or title:
        segments = parse_srt_or_vtt(subs_path) if subs_path is not None else []
        ass_path = resolved_out.with_suffix(".ass")
        build_ass_file(
            segments=segments,
            out_ass=ass_path,
            style=sub_style,
            width=1080,
            height=1920,
            position="center_seam" if layout == "split-2face" else "bottom_safe",
            highlight_words=highlight_words,
            title_banner=title,
            duration_sec=clip_dur,
            time_offset=clip_start,
            protected_sources=[video_path, subs_path],
        )

    if layout == "split-2face":
        half_w = _even(w // 2)
        cw1, ch1, x1, y1 = _compute_crop_box(
            faces["left"]["cx"], faces["left"]["cy"], w, h, 1080, 960, half_bounds=(0, half_w)
        )
        cw2, ch2, x2, y2 = _compute_crop_box(
            faces["right"]["cx"], faces["right"]["cy"], w, h, 1080, 960, half_bounds=(half_w, w)
        )
        fc = (
            f"[0:v]split=2[vtop][vbot];"
            f"[vtop]crop={cw1}:{ch1}:{x1}:{y1},scale=1080:960:flags=lanczos,setsar=1[top];"
            f"[vbot]crop={cw2}:{ch2}:{x2}:{y2},scale=1080:960:flags=lanczos,setsar=1[bot];"
            f"[top][bot]vstack=inputs=2,drawbox=x=0:y=957:w=1080:h=6:color=#0F172A@0.95:t=fill"
        )
        crop_info = {"top": [cw1, ch1, x1, y1], "bottom": [cw2, ch2, x2, y2]}
    else:
        chosen = faces["left"] if faces["left"]["detections"] >= faces["right"]["detections"] else faces["right"]
        cx = chosen["cx"] if layout == "active-speaker" else w / 2.0
        cy = chosen["cy"] if layout == "active-speaker" else h / 2.0
        cw, ch, cx0, cy0 = _compute_crop_box(cx, cy, w, h, 1080, 1920)
        fc = f"[0:v]crop={cw}:{ch}:{cx0}:{cy0},scale=1080:1920:flags=lanczos,setsar=1"
        crop_info = {"single": [cw, ch, cx0, cy0]}

    with safe_ffmpeg_tempdir(prefix="agentcut_pod_") as td:
        if ass_path is not None:
            staged_ass = stage_ass_for_ffmpeg(ass_path, Path(td))
            fc += f",ass='{staged_ass}'"
        fc += "[vout]"

        cmd = [
            ffmpeg,
            "-y",
            "-ss",
            str(clip_start),
            "-t",
            str(clip_dur),
            "-i",
            str(video_path),
            "-filter_complex",
            fc,
            "-map",
            "[vout]",
        ]
        if meta["has_audio"]:
            cmd.extend(["-map", "0:a?"])
            if loudnorm:
                cmd.extend(["-af", "loudnorm=I=-14:TP=-1.5:LRA=11"])
            cmd.extend(["-c:a", "aac", "-b:a", "192k", "-ar", "48000"])
        else:
            cmd.append("-an")

        cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "20",
                "-r",
                "30",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(resolved_out),
            ]
        )

        proc = run_cmd(cmd, timeout=300)
        if proc.returncode != 0 or not resolved_out.is_file():
            raise AgentCutError("E-agentcut-core-004", "Podcast split-screen render failed.", exit_code=1, detail=proc.stderr)

    prov = write_provenance(
        resolved_out,
        command="split-podcast",
        inputs=[str(video_path)] + ([str(subs_path)] if subs_path else []),
        params={
            "start": clip_start,
            "end": clip_end,
            "layout": layout,
            "sub_style": sub_style,
            "title": title,
            "loudnorm": loudnorm,
            "face_tracking": faces["engine"],
            "crops": crop_info,
        },
    )
    return {
        "ok": True,
        "command": "split-podcast",
        "output": str(resolved_out),
        "ass_path": str(ass_path) if ass_path else None,
        "provenance": str(prov),
        "layout": layout,
        "face_tracking": faces["engine"],
        "face_tracking_detail": faces,
        "crops": crop_info,
        "video": probe_media(resolved_out),
    }
