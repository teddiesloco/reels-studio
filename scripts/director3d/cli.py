#!/usr/bin/env python3
"""Command-line entrypoint for Director 3D for Agent v2.0.0.

Subcommands:
  director3d init <project_dir> [--ratio 9:16] [--media photoreal|anime2d|cg3d] [--episodes 5] [--duration 60]
  director3d timing <shots/E01.md | story/E01.md | "Speaker: Line" ...> [--duration N] [--max-duration N] [--seconds N] [--json]
  director3d compile <storyboard.json> [--segment S01] [-o scene.json]
  director3d render <scene.json> [--report] [--stills DIR] [--sheet FILE] [--html FILE] [-o out.mp4]
  director3d <scene.json> --report --stills out/   (shorthand for `render`)
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from .math_eval import generate_continuity_report
from .renderer import build_standalone_html, render_outputs
from .series_tools import init_series_project
from .storyboard_compiler import compile_storyboard
from .timing import run_timing_check
from .validator import audit_spec_structured, validate_spec


def _cmd_init(args: argparse.Namespace) -> int:
    target = Path(args.project_dir)
    created = init_series_project(
        target_dir=target,
        title=args.title,
        ratio=args.ratio,
        media=args.media,
        episodes=args.episodes,
        episode_seconds=args.duration,
        force=args.force,
    )
    print(f"[director3d] Initialized series workspace -> {target} ({len(created)} files created)")
    for p in created:
        print(f"  + {p}")
    return 0


def _cmd_timing(args: argparse.Namespace) -> int:
    code, output = run_timing_check(
        inputs=args.inputs,
        duration=args.duration,
        min_duration=args.min_duration,
        max_duration=args.max_duration,
        target_seconds=args.seconds,
        mode=args.mode,
        as_json=args.json,
    )
    print(output)
    return code


def _cmd_compile(args: argparse.Namespace) -> int:
    sb_path = Path(args.storyboard_json)
    if not sb_path.is_file():
        print(f"[error] Storyboard JSON not found: {sb_path}", file=sys.stderr)
        return 2

    sb = json.loads(sb_path.read_text(encoding="utf-8"))
    chars_meta = None
    if args.characters:
        cp = Path(args.characters)
        if cp.is_file():
            chars_meta = json.loads(cp.read_text(encoding="utf-8"))

    existing_scene = None
    if getattr(args, "existing_scene", None):
        ep = Path(args.existing_scene)
        if ep.is_file():
            existing_scene = json.loads(ep.read_text(encoding="utf-8"))

    scene_spec = compile_storyboard(
        storyboard=sb,
        segment_id=args.segment,
        characters_meta=chars_meta,
        fps=args.fps,
        short_side=args.short_side,
        existing_scene=existing_scene,
    )
    out_text = json.dumps(scene_spec, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        out_p = Path(args.out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(out_text, encoding="utf-8")
        print(
            f"[director3d] Compiled storyboard -> {out_p} "
            f"({len(scene_spec['shots'])} shots, {len(scene_spec['characters'])} characters)"
        )
    else:
        print(out_text)
    return 0


def _cmd_render(args: argparse.Namespace) -> int:
    scene_path = Path(args.scene_json)
    if not scene_path.is_file():
        print(f"[error] Scene JSON not found: {scene_path}", file=sys.stderr)
        return 2

    spec = json.loads(scene_path.read_text(encoding="utf-8"))
    errors, warnings = validate_spec(spec)
    for w in warnings:
        print(f"[warn] {w}", file=sys.stderr)
    if errors:
        for e in errors:
            print(f"[error] {e}", file=sys.stderr)
        return 2

    if not any([args.report, args.stills, args.sheet, args.html, args.out]):
        print("[error] Specify at least one of --report, --stills, --sheet, --html, or -o/--out.", file=sys.stderr)
        return 1

    if args.report:
        if getattr(args, "json", False):
            print(json.dumps(audit_spec_structured(spec), ensure_ascii=False))
        else:
            print(generate_continuity_report(spec))

    if args.backend == "blender":
        if not args.out:
            print("[error] --backend blender requires -o/--out <file.mp4>.", file=sys.stderr)
            return 1
        bl_exe = shutil.which("blender")
        if not bl_exe:
            print("[error] Blender executable not found on PATH.", file=sys.stderr)
            return 3
        script = str(Path(__file__).resolve().parent / "blender_backend.py")
        cmd = [bl_exe, "-b", "-P", script, "--", str(scene_path), str(args.out)]
        if args.clean:
            cmd.append("--clean")
        if args.fps:
            cmd.extend(["--fps", str(args.fps)])
        subprocess.run(cmd, check=True)
        return 0

    html_str = None
    if args.html or args.stills or args.sheet or args.out:
        html_str = build_standalone_html(spec)

    if args.html and html_str is not None:
        hp = Path(args.html)
        hp.parent.mkdir(parents=True, exist_ok=True)
        hp.write_text(html_str, encoding="utf-8")
        print(f"[director3d] Wrote offline interactive HTML viewer -> {hp}")

    if (args.stills or args.sheet or args.out) and html_str is not None:
        used_gl = render_outputs(
            spec=spec,
            html_str=html_str,
            stills_dir=Path(args.stills) if args.stills else None,
            video_out=Path(args.out) if args.out else None,
            sheet_out=Path(args.sheet) if args.sheet else None,
            empty_plates=args.empty_plates,
            depth_stills=getattr(args, "depth_stills", False),
            pass_mode=getattr(args, "pass_mode", "beauty"),
            clean=args.clean,
            fps_override=args.fps,
            crf=args.crf,
            chrome_path=args.chrome,
            gl_backend=getattr(args, "gl_backend", "auto"),
        )
        print(f"[director3d] WebGL backend: {used_gl}", file=sys.stderr)
        if args.stills:
            print(f"[director3d] Rendered 3D stills -> {args.stills}")
        if args.sheet:
            print(f"[director3d] Rendered 3D contact sheet -> {args.sheet}")
        if args.out:
            print(f"[director3d] Rendered 3D previs MP4 -> {args.out}")

    return 0


def _add_render_args(p: argparse.ArgumentParser) -> None:
    p.add_argument("scene_json", help="Path to 3D scene/storyboard JSON specification")
    p.add_argument("--report", action="store_true", help="Run zero-dependency pure-math 180° axis & NDC framing audit")
    p.add_argument("--stills", help="Render clean & director-annotated PNG stills into this directory")
    p.add_argument("--sheet", help="Render a single director contact sheet PNG stitching all shots")
    p.add_argument("--empty-plates", action="store_true", help="Also render empty architectural plates for each static shot")
    p.add_argument("--depth-stills", action="store_true", help="Also export ControlNet Z-buffer depth & normal PNG passes alongside stills")
    p.add_argument("--pass", dest="pass_mode", choices=["beauty", "depth", "normal"], default="beauty", help="Render pass mode (beauty|depth|normal)")
    p.add_argument("--html", help="Export a self-contained offline interactive HTML viewer (includes WebM recorder)")
    p.add_argument("-o", "--out", help="Render an animated MP4 previs video")
    p.add_argument("--clean", action="store_true", help="Strip HUD/grid/name overlay from MP4 output (for AI video model ref)")
    p.add_argument("--fps", type=int, help="Override frames-per-second for animated MP4 output")
    p.add_argument("--crf", type=int, default=24, help="x264 CRF quality (default 24; lower = sharper)")
    p.add_argument("--backend", choices=["threejs", "blender"], default="threejs", help="Rendering engine (default: threejs)")
    p.add_argument("--gl-backend", choices=["auto", "metal", "llvmpipe", "swiftshader"], default="auto", help="Headless WebGL backend (auto selects Metal on macOS, Mesa llvmpipe on Linux)")
    p.add_argument("--chrome", help="Explicit Chrome/Edge/Chromium executable path (or set DIRECTOR3D_CHROME)")
    p.add_argument("--json", action="store_true", help="Emit structured JSON report when --report is set")


def main(argv=None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)

    # Backward-compatible shorthand: if first non-flag token is not a subcommand, treat as `render`
    if raw_argv and raw_argv[0] not in ("init", "timing", "compile", "render", "-h", "--help"):
        raw_argv = ["render"] + raw_argv

    ap = argparse.ArgumentParser(
        prog="director3d",
        description="Director 3D for Agent v2.0 — Complete AI Series Filmmaking Skill Suite & Offline 3D Previs Engine",
    )
    sub = ap.add_subparsers(dest="command")

    p_init = sub.add_parser("init", help="Scaffold a multi-episode AI series production workspace (story/cast/shots/previs/out)")
    p_init.add_argument("project_dir", help="Target project directory to scaffold")
    p_init.add_argument("--title", help="Series title (defaults to folder name)")
    p_init.add_argument("--ratio", default="9:16", help="Target aspect ratio (default: 9:16)")
    p_init.add_argument("--media", choices=["photoreal", "anime2d", "cg3d"], default="photoreal", help="Visual medium style preset")
    p_init.add_argument("--episodes", type=int, default=5, help="Planned episode count (default: 5)")
    p_init.add_argument("--duration", type=int, default=60, help="Target seconds per episode (default: 60)")
    p_init.add_argument("--force", action="store_true", help="Overwrite existing starter files")
    p_init.set_defaults(func=_cmd_init)

    p_tim = sub.add_parser("timing", help="Audit multilingual dialogue duration, storyboard shot sums, ref bindings & hazards")
    p_tim.add_argument("inputs", nargs="+", help="Path to shots/E01.md or story/E01.md, OR inline quoted lines ('LeadA: ...')")
    p_tim.add_argument("--duration", type=int, help="Target clip duration in seconds (for inline dialogue check)")
    p_tim.add_argument("--min-duration", type=int, help="Video model minimum clip duration in seconds")
    p_tim.add_argument("--max-duration", type=int, help="Video model maximum clip duration in seconds")
    p_tim.add_argument("--seconds", type=float, help="Target episode runtime in seconds (for story/E01.md pacing check)")
    p_tim.add_argument("--mode", choices=["normal", "slow"], default="normal", help="Speech rate mode (default: normal)")
    p_tim.add_argument("--json", action="store_true", help="Emit machine-readable JSON output")
    p_tim.set_defaults(func=_cmd_timing)

    p_comp = sub.add_parser("compile", help="Compile a text shot-list JSON (EN/VI film terms) into a 3D scene JSON")
    p_comp.add_argument("storyboard_json", help="High-level storyboard shot-list JSON")
    p_comp.add_argument("--segment", help="Segment id to compile (defaults to first segment)")
    p_comp.add_argument("--characters", help="Optional character metadata JSON mapping id -> display name")
    p_comp.add_argument("--fps", type=int, default=24, help="Output timeline fps (default 24)")
    p_comp.add_argument("--short-side", type=int, default=480, help="Short side pixel size (default 480)")
    p_comp.add_argument("--existing-scene", help="Existing scene.json whose locked:true shots/characters must be preserved")
    p_comp.add_argument("-o", "--out", help="Write compiled 3D scene JSON to this path (prints to stdout if omitted)")
    p_comp.set_defaults(func=_cmd_compile)

    p_ren = sub.add_parser("render", help="Validate, audit, and render a 3D scene JSON to stills, contact sheet, HTML, or MP4")
    _add_render_args(p_ren)
    p_ren.set_defaults(func=_cmd_render)

    args = ap.parse_args(raw_argv)
    if not hasattr(args, "func"):
        ap.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
