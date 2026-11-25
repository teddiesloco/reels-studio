"""Multi-clip edit-plan composer and Remotion / HyperFrames motion starter scaffolding."""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import IMAGE_EXTS, guard_not_overwrite_source, probe_media, require_ffmpeg, run_cmd, write_provenance
from .subtitles import build_ass_file, safe_ffmpeg_tempdir, stage_ass_for_ffmpeg
from .transcript import parse_srt_or_vtt

ASPECT_SIZES: dict[str, tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}

CONCEPTS = ("podcast-split", "broll-story", "fast-social", "cinematic", "explainer")


def compose_from_plan(
    plan_path: Path,
    out_path: Path,
    aspect: str = "9:16",
    concept: str = "broll-story",
    loudnorm: bool = True,
) -> dict[str, Any]:
    """Render a multi-scene edit-plan.json (clips/images + voiceover + ducked music + ASS subtitles)."""
    ffmpeg, _ = require_ffmpeg()
    if aspect not in ASPECT_SIZES:
        raise AgentCutError("E-agentcut-core-003", f"Unsupported aspect ratio: {aspect}", exit_code=2)
    if concept not in CONCEPTS:
        raise AgentCutError("E-agentcut-core-003", f"Unsupported concept: {concept}", exit_code=2)

    pfile = plan_path.expanduser().resolve()
    if not pfile.is_file():
        raise AgentCutError("E-agentcut-core-002", f"Edit plan not found: {pfile}", exit_code=2)

    try:
        plan = json.loads(pfile.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise AgentCutError("E-agentcut-core-003", f"Invalid JSON in {pfile}: {exc}", exit_code=2) from exc

    if not isinstance(plan, dict):
        raise AgentCutError("E-agentcut-core-003", "edit-plan.json root must be a JSON object.", exit_code=2)

    if plan.get("watermark") is True:
        raise AgentCutError("E-agentcut-core-003", "watermark=true is disallowed by AgentCut open-source contract.", exit_code=2)

    clips = plan.get("clips") or []
    if not isinstance(clips, list) or not clips:
        raise AgentCutError("E-agentcut-core-003", "edit-plan.json must contain a non-empty 'clips' array.", exit_code=2)

    def _opt_path(key: str) -> Path | None:
        raw = plan.get(key)
        if raw is None:
            return None
        if not isinstance(raw, str) or not raw.strip():
            raise AgentCutError("E-agentcut-core-003", f"Plan field '{key}' must be a non-empty file path string.", exit_code=2)
        return Path(raw).expanduser().resolve()

    width, height = ASPECT_SIZES[aspect]
    voice_path = _opt_path("voiceover")
    music_path = _opt_path("music")
    subs_path = _opt_path("subtitles")
    overlay_path = _opt_path("overlay")
    sub_style = plan.get("subtitle_style", "karaoke")
    if not isinstance(sub_style, str):
        raise AgentCutError("E-agentcut-core-003", "Plan field 'subtitle_style' must be a string.", exit_code=2)
    raw_hl = plan.get("highlight_words")
    if raw_hl is None:
        highlight_words: list[str] = []
    elif isinstance(raw_hl, list) and all(isinstance(w, str) for w in raw_hl):
        highlight_words = raw_hl
    else:
        raise AgentCutError("E-agentcut-core-003", "Plan field 'highlight_words' must be an array of strings.", exit_code=2)
    title_banner = plan.get("title")
    if title_banner is not None and not isinstance(title_banner, str):
        raise AgentCutError("E-agentcut-core-003", "Plan field 'title' must be a string.", exit_code=2)

    source_paths: list[Path] = []
    for c in clips:
        if not isinstance(c, dict):
            raise AgentCutError("E-agentcut-core-003", "Each clip entry must be a JSON object.", exit_code=2)
        src = c.get("source")
        if not isinstance(src, str) or not src.strip():
            raise AgentCutError("E-agentcut-core-003", "Each clip entry must specify a non-empty string 'source'.", exit_code=2)
        sp = Path(src).expanduser().resolve()
        if not sp.is_file():
            raise AgentCutError("E-agentcut-core-002", f"Clip source not found: {sp}", exit_code=2)
        source_paths.append(sp)
    for opt_p in (voice_path, music_path, subs_path, overlay_path):
        if opt_p is not None and not opt_p.is_file():
            raise AgentCutError("E-agentcut-core-002", f"Referenced asset not found: {opt_p}", exit_code=2)

    all_protected: list[Path | None] = [pfile, *source_paths, voice_path, music_path, subs_path, overlay_path]
    resolved_out = guard_not_overwrite_source(out_path, *all_protected)

    # Normalize each clip segment to uniform 30fps h264 yuv420p (images get smooth Ken Burns zoom)
    with safe_ffmpeg_tempdir(prefix="agentcut_comp_") as td:
        tmp = Path(td)
        seg_files: list[Path] = []
        total_dur = 0.0

        for idx, (clip, sp) in enumerate(zip(clips, source_paths)):
            seg_out = tmp / f"seg_{idx:03d}.mp4"
            is_img = sp.suffix.lower() in IMAGE_EXTS
            try:
                start_s = float(clip.get("in", 0.0))
                end_s = float(clip["out"]) if clip.get("out") is not None else None
                dur_s = float(clip.get("duration", 4.0 if is_img else 0.0))
            except (TypeError, ValueError) as exc:
                raise AgentCutError("E-agentcut-core-003", f"Clip #{idx + 1} has non-numeric timing: {exc}", exit_code=2) from exc
            if start_s < 0:
                raise AgentCutError("E-agentcut-core-003", f"Clip #{idx + 1} has negative in-point.", exit_code=2)
            if not is_img:
                cmeta = probe_media(sp)
                if cmeta["duration_sec"] > 0 and start_s >= cmeta["duration_sec"]:
                    raise AgentCutError(
                        "E-agentcut-core-003",
                        f"Clip #{idx + 1} in-point {start_s}s exceeds source duration {cmeta['duration_sec']}s.",
                        exit_code=2,
                    )
                if end_s is not None:
                    dur_s = end_s - start_s
                elif dur_s <= 0:
                    dur_s = max(0.5, cmeta["duration_sec"] - start_s)
            if dur_s <= 0.05:
                raise AgentCutError("E-agentcut-core-003", f"Clip #{idx + 1} has non-positive duration: {dur_s}", exit_code=2)

            if is_img:
                frames_n = max(15, int(round(dur_s * 30)))
                zoom_step = 0.0012 if concept != "fast-social" else 0.0022
                vf = (
                    f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
                    f"crop={width * 2}:{height * 2},"
                    f"zoompan=z='min(zoom+{zoom_step},1.18)':d={frames_n}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={width}x{height}:fps=30,"
                    f"setsar=1,format=yuv420p"
                )
                scmd = [
                    ffmpeg,
                    "-y",
                    "-loop",
                    "1",
                    "-i",
                    str(sp),
                    "-t",
                    f"{dur_s:.3f}",
                    "-vf",
                    vf,
                    "-an",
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
                    str(seg_out),
                ]
            else:
                vf = (
                    f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                    f"crop={width}:{height},fps=30,setsar=1,format=yuv420p"
                )
                scmd = [
                    ffmpeg,
                    "-y",
                    "-ss",
                    f"{start_s:.3f}",
                    "-t",
                    f"{dur_s:.3f}",
                    "-i",
                    str(sp),
                    "-vf",
                    vf,
                    "-an",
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
                    str(seg_out),
                ]
            sproc = run_cmd(scmd, timeout=180)
            if sproc.returncode != 0 or not seg_out.is_file():
                raise AgentCutError("E-agentcut-core-004", f"Failed rendering clip #{idx + 1}", exit_code=1, detail=sproc.stderr)
            seg_files.append(seg_out)
            total_dur += dur_s

        # Concatenate video track using relative segment names (immune to apostrophes in temp dir path)
        concat_list = tmp / "concat.txt"
        concat_list.write_text("\n".join(f"file '{sf.name}'" for sf in seg_files) + "\n", encoding="utf-8")
        vtrack = tmp / "video_track.mp4"
        cproc = run_cmd(
            [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(vtrack)],
            timeout=120,
        )
        if cproc.returncode != 0:
            raise AgentCutError("E-agentcut-core-004", "Failed concatenating clips.", exit_code=1, detail=cproc.stderr)

        # Anchor audio/subtitle duration to the actual concatenated video track duration
        vtrack_meta = probe_media(vtrack)
        if vtrack_meta["duration_sec"] > 0:
            total_dur = round(float(vtrack_meta["duration_sec"]), 3)

        # Build final assembly: optional transparent Remotion/HyperFrames overlay + ASS subtitles + audio mix
        inputs: list[str] = ["-i", str(vtrack)]
        idx_map: dict[str, int] = {"video": 0}
        next_idx = 1

        if overlay_path is not None:
            inputs.extend(["-i", str(overlay_path)])
            idx_map["overlay"] = next_idx
            next_idx += 1
        if voice_path is not None:
            inputs.extend(["-i", str(voice_path)])
            idx_map["voice"] = next_idx
            next_idx += 1
        if music_path is not None:
            inputs.extend(["-stream_loop", "-1", "-i", str(music_path)])
            idx_map["music"] = next_idx
            next_idx += 1

        ass_path: Path | None = None
        if subs_path is not None or title_banner:
            segments = parse_srt_or_vtt(subs_path) if subs_path is not None else []
            ass_path = resolved_out.with_suffix(".ass")
            build_ass_file(
                segments=segments,
                out_ass=ass_path,
                style=sub_style,
                width=width,
                height=height,
                position="bottom_safe",
                highlight_words=highlight_words,
                title_banner=title_banner,
                duration_sec=total_dur,
                protected_sources=all_protected,
            )

        fc_parts: list[str] = []
        v_cur = "[0:v]"
        if "overlay" in idx_map:
            ov = idx_map["overlay"]
            fc_parts.append(f"[{ov}:v]scale={width}:{height}[ov_scaled];{v_cur}[ov_scaled]overlay=0:0:eof_action=pass[v_ov]")
            v_cur = "[v_ov]"
        if ass_path is not None:
            staged_ass = stage_ass_for_ffmpeg(ass_path, tmp)
            fc_parts.append(f"{v_cur}ass='{staged_ass}'[v_sub]")
            v_cur = "[v_sub]"
        else:
            fc_parts.append(f"{v_cur}copy[v_sub]")
            v_cur = "[v_sub]"

        a_map: list[str] = []
        try:
            music_vol = float(plan.get("music_volume", 0.22))
        except (TypeError, ValueError) as exc:
            raise AgentCutError("E-agentcut-core-003", f"Invalid music_volume: {exc}", exit_code=2) from exc
        if "voice" in idx_map and "music" in idx_map:
            vi, mi = idx_map["voice"], idx_map["music"]
            fc_parts.append(
                f"[{vi}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur={total_dur:.3f},asplit=2[va_mix][va_sc];"
                f"[{mi}:a]volume={music_vol},aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:{total_dur:.3f}[ma_base];"
                f"[ma_base][va_sc]sidechaincompress=threshold=0.03:ratio=6:attack=40:release=300[ma_duck];"
                f"[va_mix][ma_duck]amix=inputs=2:duration=longest:dropout_transition=2,atrim=0:{total_dur:.3f}"
                + (",loudnorm=I=-14:TP=-1.5:LRA=11" if loudnorm else "")
                + "[aout]"
            )
            a_map = ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
        elif "voice" in idx_map:
            vi = idx_map["voice"]
            fc_parts.append(
                f"[{vi}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:{total_dur:.3f}"
                + (",loudnorm=I=-14:TP=-1.5:LRA=11" if loudnorm else "")
                + "[aout]"
            )
            a_map = ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
        elif "music" in idx_map:
            mi = idx_map["music"]
            fc_parts.append(
                f"[{mi}:a]volume={music_vol},atrim=0:{total_dur:.3f},aformat=sample_rates=48000:channel_layouts=stereo"
                + (",loudnorm=I=-14:TP=-1.5:LRA=11" if loudnorm else "")
                + "[aout]"
            )
            a_map = ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
        else:
            a_map = ["-an"]

        final_cmd = [
            ffmpeg,
            "-y",
            *inputs,
            "-filter_complex",
            ";".join(fc_parts),
            "-map",
            v_cur,
            *a_map,
            "-t",
            f"{total_dur:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(resolved_out),
        ]
        fproc = run_cmd(final_cmd, timeout=300)
        if fproc.returncode != 0 or not resolved_out.is_file():
            raise AgentCutError("E-agentcut-core-004", "Final compose render failed.", exit_code=1, detail=fproc.stderr)

    prov = write_provenance(
        resolved_out,
        command="compose",
        inputs=[str(p) for p in all_protected if p is not None],
        params={"aspect": aspect, "concept": concept, "loudnorm": loudnorm, "clip_count": len(clips)},
    )
    return {
        "ok": True,
        "command": "compose",
        "output": str(resolved_out),
        "ass_path": str(ass_path) if ass_path else None,
        "provenance": str(prov),
        "video": probe_media(resolved_out),
    }


def init_remotion_project(target_dir: Path, template: str = "hook-intro") -> dict[str, Any]:
    """Scaffold a lightweight Remotion + HyperFrames motion-graphics starter ready for Gemini/Claude/Codex."""
    valid_templates = ("hook-intro", "podcast-caption", "stat-card")
    if template not in valid_templates:
        raise AgentCutError("E-agentcut-core-003", f"Unknown template '{template}'. Choose: {valid_templates}", exit_code=2)

    root = target_dir.expanduser().resolve()
    try:
        (root / "src").mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Cannot create motion directory: {exc}", exit_code=2) from exc

    pkg = {
        "name": f"agentcut-motion-{template}",
        "version": "0.1.0",
        "private": True,
        "scripts": {
            "studio": "remotion studio",
            "render": "remotion render src/index.ts MainOverlay out/overlay.webm --codec=vp8 --pixel-format=yuva420p",
        },
        "dependencies": {
            "react": "^19.0.0",
            "react-dom": "^19.0.0",
            "remotion": "^4.0.0",
            "@remotion/cli": "^4.0.0",
        },
    }
    (root / "package.json").write_text(json.dumps(pkg, indent=2) + "\n", encoding="utf-8")

    (root / "src" / "index.ts").write_text(
        "import { registerRoot } from 'remotion';\nimport { RemotionRoot } from './Root';\nregisterRoot(RemotionRoot);\n",
        encoding="utf-8",
    )
    (root / "src" / "Root.tsx").write_text(
        """import React from 'react';
import { Composition } from 'remotion';
import { MainOverlay } from './MainOverlay';

export const RemotionRoot: React.FC = () => (
  <Composition
    id="MainOverlay"
    component={MainOverlay}
    durationInFrames={150}
    fps={30}
    width={1080}
    height={1920}
    defaultProps={{ headline: '2-SECOND HOOK', badge: 'LIVE INSIGHT' }}
  />
);
""",
        encoding="utf-8",
    )
    (root / "src" / "MainOverlay.tsx").write_text(
        f"""import React from 'react';
import {{ AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig }} from 'remotion';

export const MainOverlay: React.FC<{{ headline: string; badge: string }}> = ({{ headline, badge }}) => {{
  const frame = useCurrentFrame();
  const {{ fps }} = useVideoConfig();
  const pop = spring({{ frame, fps, config: {{ damping: 14, stiffness: 180 }} }});
  const opacity = interpolate(frame, [0, 8, 130, 150], [0, 1, 1, 0], {{ extrapolateRight: 'clamp' }});

  return (
    <AbsoluteFill style={{{{ justifyContent: 'flex-start', alignItems: 'center', paddingTop: 120, opacity }}}}>
      <div style={{{{
        transform: `scale(${{0.85 + 0.15 * pop}})`,
        background: 'rgba(15, 23, 42, 0.92)',
        border: '3px solid #FFD60A',
        borderRadius: 28,
        padding: '22px 42px',
        color: '#FFFFFF',
        fontFamily: 'system-ui, sans-serif',
        textAlign: 'center',
      }}}}>
        <div style={{{{ fontSize: 28, fontWeight: 700, color: '#FFD60A', letterSpacing: 2 }}}}>{{badge}}</div>
        <div style={{{{ fontSize: 64, fontWeight: 900, marginTop: 8 }}}}>{{headline}}</div>
      </div>
    </AbsoluteFill>
  );
}};
// Template: {template}
""",
        encoding="utf-8",
    )

    manifest_path = root / "remotion-manifest.json"
    manifest = {
        "schema": "agentcut.motion/1",
        "template": template,
        "engine": "remotion",
        "root": str(root),
        "files": ["package.json", "src/index.ts", "src/Root.tsx", "src/MainOverlay.tsx"],
        "next_steps": [
            f"cd {root} && npm install",
            "npm run render  # outputs transparent WebM overlay to composite via agentcut compose",
        ],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return {"ok": True, "command": "remotion-init", "manifest": str(manifest_path), **manifest}
