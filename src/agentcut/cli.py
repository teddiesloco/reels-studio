"""AgentCut CLI entrypoint — JSON-first video production toolkit for AI coding agents."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from . import AgentCutError, __version__
from .agents import install_skills, run_remote
from .assets import generate_voiceover, search_and_download_broll
from .compose import compose_from_plan, init_remotion_project
from .media import doctor_check, ingest_source, probe_media, qc_video
from .podcast import render_split_podcast
from .subtitles import burn_subtitles
from .transcript import score_viral_clips, transcribe_media


def _emit(payload: dict[str, Any]) -> None:
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


class _JsonArgumentParser(argparse.ArgumentParser):
    """Emit structured E-agentcut-core-003 JSON on CLI parse errors instead of raw text."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise AgentCutError("E-agentcut-core-003", message, exit_code=2)


def build_parser() -> argparse.ArgumentParser:
    p = _JsonArgumentParser(
        prog="agentcut",
        description="AgentCut (MIT) — JSON-first CLI for AI agents (Claude Code, Codex, Antigravity, DSH) to edit viral Shorts, 2-face podcast splits, B-roll stories, voiceovers, subtitles, and Remotion motion overlays.",
    )
    p.add_argument("--version", action="version", version=f"agentcut {__version__}")
    sub = p.add_subparsers(dest="command", required=True)

    # 1. doctor
    p_doc = sub.add_parser("doctor", help="Check ffmpeg, opencv, whisper, edge-tts, node, and optional remote host.")
    p_doc.add_argument("--remote", default=None, help="Optional SSH host alias (e.g. vps-cloud) to probe.")

    # 2. probe
    p_probe = sub.add_parser("probe", help="Inspect video/audio metadata via ffprobe.")
    p_probe.add_argument("media", type=Path)

    # 3. ingest
    p_ing = sub.add_parser("ingest", help="Scan raw footage folder/file or download URL into footage-index.json.")
    p_ing.add_argument("source", help="Local file, folder, or HTTP(S) URL (via yt-dlp).")
    p_ing.add_argument("--out", type=Path, required=True, help="Output workspace directory.")
    p_ing.add_argument("--frames", type=int, default=3, help="Sample frames per video for visual brainstorming.")

    # 4. transcribe
    p_tr = sub.add_parser("transcribe", help="Transcribe media via whisper-cli or import existing SRT/VTT.")
    p_tr.add_argument("media", type=Path, help="Input video/audio file.")
    p_tr.add_argument("--out", type=Path, required=True, help="Output directory for transcript.json and .srt.")
    p_tr.add_argument("--lang", default="auto", help="Language code (auto, vi, en...).")
    p_tr.add_argument("--model", type=Path, default=None, help="Path to Whisper GGML .bin model.")
    p_tr.add_argument("--srt-in", type=Path, default=None, help="Import existing SRT/VTT instead of running Whisper.")

    # 5. viral-score
    p_vs = sub.add_parser("viral-score", help="Rank candidate viral short-clip windows from transcript.json.")
    p_vs.add_argument("transcript", type=Path, help="Path to transcript.json.")
    p_vs.add_argument("--out", type=Path, default=None, help="Optional path to save candidates.json.")
    p_vs.add_argument("--top", type=int, default=3, help="Number of top non-overlapping candidates.")
    p_vs.add_argument("--min-sec", type=float, default=15.0)
    p_vs.add_argument("--max-sec", type=float, default=60.0)

    # 6. split-podcast
    p_pod = sub.add_parser("split-podcast", help="Render 9:16 vertical Short with 2-face top/bottom split-screen.")
    p_pod.add_argument("video", type=Path, help="Source horizontal podcast video.")
    p_pod.add_argument("--out", type=Path, required=True, help="Output MP4 path.")
    p_pod.add_argument("--start", type=float, default=0.0, help="Clip start time in seconds.")
    p_pod.add_argument("--end", type=float, default=None, help="Clip end time in seconds.")
    p_pod.add_argument("--layout", default="split-2face", choices=["split-2face", "active-speaker", "single-center"])
    p_pod.add_argument("--subs", type=Path, default=None, help="Optional SRT/VTT subtitle file.")
    p_pod.add_argument("--style", default="hormozi", choices=["karaoke", "hormozi", "editorial", "clean"])
    p_pod.add_argument("--highlight", default="", help="Comma-separated keywords to accent in subtitles.")
    p_pod.add_argument("--title", default=None, help="Optional top hook title banner.")
    p_pod.add_argument("--no-loudnorm", action="store_true", help="Disable -14 LUFS audio normalization.")

    # 7. broll
    p_br = sub.add_parser("broll", help="Search & download free royalty-free B-roll (Wikimedia/Pexels/Pixabay).")
    p_br.add_argument("query", help="Search keywords.")
    p_br.add_argument("--source", default="all", choices=["all", "wikimedia", "pexels", "pixabay"])
    p_br.add_argument("--orientation", default="portrait", choices=["portrait", "landscape", "square"])
    p_br.add_argument("--limit", type=int, default=5)
    p_br.add_argument("--download", type=Path, default=None, help="Download results into this directory.")

    # 8. voice
    p_vo = sub.add_parser("voice", help="Generate Vietnamese/English voiceover + SRT (edge-tts / say / espeak).")
    p_vo.add_argument("--text", required=True, help="Script text to narrate (or @path/to/script.txt).")
    p_vo.add_argument("--out", type=Path, required=True, help="Output MP3 path.")
    p_vo.add_argument("--provider", default="auto", choices=["auto", "edge", "say", "espeak"])
    p_vo.add_argument("--voice", default="vi-VN-HoaiMyNeural", help="Voice name (e.g. vi-VN-HoaiMyNeural, vi-VN-NamMinhNeural, en-US-AndrewMultilingualNeural).")
    p_vo.add_argument("--rate", default="+0%", help="Speech rate adjustment for edge-tts (e.g. +8%).")

    # 9. sub
    p_sub = sub.add_parser("sub", help="Burn styled ASS subtitles onto a video.")
    p_sub.add_argument("media", type=Path)
    p_sub.add_argument("--srt", type=Path, required=True)
    p_sub.add_argument("--out", type=Path, required=True)
    p_sub.add_argument("--style", default="karaoke", choices=["karaoke", "hormozi", "editorial", "clean"])
    p_sub.add_argument("--highlight", default="", help="Comma-separated keywords to highlight.")
    p_sub.add_argument("--position", default="bottom_safe", choices=["bottom_safe", "center_seam"])

    # 10. compose
    p_comp = sub.add_parser("compose", help="Render multi-clip edit-plan.json (B-roll + voice + ducked music + subs).")
    p_comp.add_argument("--plan", type=Path, required=True, help="Path to edit-plan.json.")
    p_comp.add_argument("--out", type=Path, required=True, help="Output MP4 path.")
    p_comp.add_argument("--aspect", default="9:16", choices=["9:16", "16:9", "1:1"])
    p_comp.add_argument("--concept", default="broll-story", choices=["podcast-split", "broll-story", "fast-social", "cinematic", "explainer"])
    p_comp.add_argument("--no-loudnorm", action="store_true")

    # 11. remotion-init
    p_rem = sub.add_parser("remotion-init", help="Scaffold a Remotion transparent motion-graphics starter project.")
    p_rem.add_argument("target_dir", type=Path)
    p_rem.add_argument("--template", default="hook-intro", choices=["hook-intro", "podcast-caption", "stat-card"])

    # 12. qc
    p_qc = sub.add_parser("qc", help="Verify video/audio metrics and render 12-frame QC contact sheet.")
    p_qc.add_argument("video", type=Path)
    p_qc.add_argument("--contact-sheet", type=Path, required=True)

    # 13. install-skills
    p_inst = sub.add_parser("install-skills", help="Install AgentCut skill for Claude Code, Codex, Antigravity, DSH.")
    p_inst.add_argument("--target", default="all", help="Comma-separated: claude,codex,antigravity,dsh,all")
    p_inst.add_argument("--base-home", type=Path, default=None, help="Override $HOME (for testing).")
    p_inst.add_argument("--dry-run", action="store_true")

    # 14. remote
    p_rm = sub.add_parser("remote", help="Run heavy AgentCut jobs on a remote Linux/VPS host via SSH/SCP.")
    p_rm.add_argument("--host", required=True, help="SSH host alias (e.g. vps-cloud).")
    p_rm.add_argument("--cmd", required=True, help="Remote agentcut subcommand string.")
    p_rm.add_argument("--upload", type=Path, default=None)
    p_rm.add_argument("--pull", default=None, help="Remote file/dir to pull back after execution.")
    p_rm.add_argument("--pull-dir", type=Path, default=Path("./remote-out"))
    p_rm.add_argument("--remote-workdir", default="/tmp/agentcut-remote")

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    cmd = "cli"
    try:
        args = parser.parse_args(argv)
        cmd = args.command
        if cmd == "doctor":
            res = doctor_check(remote_host=args.remote)
            _emit(res)
            return 0 if res.get("ok") else 2
        if cmd == "probe":
            _emit({"ok": True, "command": "probe", "video": probe_media(args.media)})
            return 0
        if cmd == "ingest":
            _emit(ingest_source(args.source, args.out, sample_frames=args.frames))
            return 0
        if cmd == "transcribe":
            _emit(transcribe_media(args.media, args.out, lang=args.lang, model_path=args.model, srt_in=args.srt_in))
            return 0
        if cmd == "viral-score":
            _emit(score_viral_clips(args.transcript, out_path=args.out, top_k=args.top, min_sec=args.min_sec, max_sec=args.max_sec))
            return 0
        if cmd == "split-podcast":
            hl = [w.strip() for w in args.highlight.split(",") if w.strip()]
            _emit(
                render_split_podcast(
                    video_path=args.video,
                    out_path=args.out,
                    start=args.start,
                    end=args.end,
                    layout=args.layout,
                    subs_path=args.subs,
                    sub_style=args.style,
                    highlight_words=hl,
                    title=args.title,
                    loudnorm=not args.no_loudnorm,
                )
            )
            return 0
        if cmd == "broll":
            _emit(
                search_and_download_broll(
                    query=args.query,
                    source=args.source,
                    orientation=args.orientation,
                    limit=args.limit,
                    download_dir=args.download,
                )
            )
            return 0
        if cmd == "voice":
            raw_text = args.text
            script_source: Path | None = None
            if raw_text.startswith("@"):
                tpath = Path(raw_text[1:]).expanduser().resolve()
                if not tpath.is_file():
                    raise AgentCutError("E-agentcut-core-002", f"Script file not found: {tpath}", exit_code=2)
                raw_text = tpath.read_text(encoding="utf-8")
                script_source = tpath
            _emit(
                generate_voiceover(
                    raw_text,
                    args.out,
                    provider=args.provider,
                    voice=args.voice,
                    rate=args.rate,
                    protected_sources=[script_source],
                )
            )
            return 0
        if cmd == "sub":
            hl = [w.strip() for w in args.highlight.split(",") if w.strip()]
            _emit(burn_subtitles(args.media, args.srt, args.out, style=args.style, highlight_words=hl, position=args.position))
            return 0
        if cmd == "compose":
            _emit(compose_from_plan(args.plan, args.out, aspect=args.aspect, concept=args.concept, loudnorm=not args.no_loudnorm))
            return 0
        if cmd == "remotion-init":
            _emit(init_remotion_project(args.target_dir, template=args.template))
            return 0
        if cmd == "qc":
            _emit(qc_video(args.video, args.contact_sheet))
            return 0
        if cmd == "install-skills":
            targets = [t.strip() for t in args.target.split(",") if t.strip()]
            _emit(install_skills(targets=targets, base_home=args.base_home, dry_run=args.dry_run))
            return 0
        if cmd == "remote":
            _emit(
                run_remote(
                    host=args.host,
                    remote_cmd=args.cmd,
                    upload_path=args.upload,
                    pull_remote_path=args.pull,
                    pull_local_dir=args.pull_dir,
                    remote_workdir=args.remote_workdir,
                )
            )
            return 0
        raise AgentCutError("E-agentcut-core-003", f"Unknown command: {cmd}", exit_code=2)
    except AgentCutError as exc:
        _emit(exc.to_dict(cmd))
        return exc.exit_code


if __name__ == "__main__":
    raise SystemExit(main())
