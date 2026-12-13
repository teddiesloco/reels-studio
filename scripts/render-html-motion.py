#!/usr/bin/env python3
"""
Reels Studio v3.0 — Deterministic 30/60fps HTML/GSAP/Canvas/SVG Motion Video Renderer (MIT)
Uses local Playwright + Chromium (Google Chrome for Testing) -> pipe MJPEG frames directly to FFmpeg.
Supports:
  - window.seek(t)                  (claude-motion-design / custom deterministic seek films)
  - window.__timelines.main.seek(t) (timeline-driven motion HTML)
  - window.ExplainerTimeline.seek(t)(explainer-ai-for-business-music)
  - window.gsap.globalTimeline      (bang-motion / GSAP compositions)
"""

import argparse
import functools
import glob
import http.server
import os
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright


def find_chromium_executable():
    env_bin = os.environ.get("REELS_CHROMIUM_BIN")
    if env_bin and os.path.exists(env_bin):
        return env_bin
    cache_roots = [
        os.path.expanduser("~/Library/Caches/ms-playwright"),
        os.path.expanduser("~/.cache/ms-playwright"),
    ]
    candidates = []
    for cache_root in cache_roots:
        for pat in (
            os.path.join(cache_root, "chromium-*", "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
            os.path.join(cache_root, "chromium-*", "chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
            os.path.join(cache_root, "chromium-*", "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
            os.path.join(cache_root, "chromium-*", "chrome-linux64", "chrome"),
            os.path.join(cache_root, "chromium-*", "chrome-linux", "chrome"),
        ):
            candidates.extend(sorted(glob.glob(pat), reverse=True))
    if candidates:
        return candidates[0]
    for direct in (
        "/usr/local/bin/chromium",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
    ):
        if os.path.isfile(direct):
            return direct
    return None


def has_mesa_llvmpipe():
    if sys.platform != "linux":
        return False
    for pat in (
        "/usr/lib/*/dri/swrast_dri.so",
        "/usr/lib/*/dri/libgallium*.so",
        "/usr/lib/dri/swrast_dri.so",
        "/usr/lib64/dri/swrast_dri.so",
    ):
        if glob.glob(pat):
            return True
    return False


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def start_local_server(root_dir):
    handler = functools.partial(QuietHandler, directory=str(root_dir))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


SEEK_HELPER_JS = """
(t) => {
  if (typeof window.seek === 'function') {
    window.seek(t);
    return 'window.seek';
  }
  if (window.__timelines && window.__timelines.main && typeof window.__timelines.main.seek === 'function') {
    window.__timelines.main.pause();
    window.__timelines.main.seek(t, false);
    return '__timelines.main';
  }
  if (window.ExplainerTimeline && typeof window.ExplainerTimeline.seek === 'function') {
    window.ExplainerTimeline.pause();
    window.ExplainerTimeline.seek(t, false);
    return 'ExplainerTimeline';
  }
  if (window.gsap && window.gsap.globalTimeline) {
    window.gsap.globalTimeline.pause();
    window.gsap.globalTimeline.seek(t, false);
    return 'gsap.globalTimeline';
  }
  return 'none';
}
"""

DETECT_DURATION_JS = """
() => {
  if (typeof window.DURATION === 'number' && window.DURATION > 0) return window.DURATION;
  if (window.TIMING && typeof window.TIMING.duration === 'number' && window.TIMING.duration > 0) return window.TIMING.duration;
  if (window.PLAN && typeof window.PLAN.duration === 'number' && window.PLAN.duration > 0) return window.PLAN.duration;
  if (window.__timelines && window.__timelines.main && typeof window.__timelines.main.duration === 'function') {
    const d = window.__timelines.main.duration();
    if (d > 0) return d;
  }
  if (window.ExplainerTimeline && typeof window.ExplainerTimeline.duration === 'function') {
    const d = window.ExplainerTimeline.duration();
    if (d > 0) return d;
  }
  const root = document.querySelector('[data-duration]');
  if (root) {
    const d = parseFloat(root.getAttribute('data-duration'));
    if (Number.isFinite(d) && d > 0) return d;
  }
  if (window.gsap && window.gsap.globalTimeline) {
    const d = window.gsap.globalTimeline.duration();
    if (d > 0) return d;
  }
  return 15.0;
}
"""


def main():
    ap = argparse.ArgumentParser(description="Render deterministic HTML/GSAP/Canvas motion video to MP4")
    ap.add_argument("html", help="Path to index.html / film.html")
    ap.add_argument("--out", required=True, help="Output MP4 path")
    ap.add_argument("--width", type=int, default=1080)
    ap.add_argument("--height", type=int, default=1920)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--duration", type=float, default=0.0, help="Duration in seconds (0 = auto-detect)")
    ap.add_argument("--audio", default="", help="Optional audio file to mux")
    ap.add_argument("--contact-sheet", default="", help="Optional 12-frame contact sheet JPG output")
    ap.add_argument("--selector", default="", help="Optional CSS selector to screenshot instead of viewport")
    ap.add_argument("--quality", type=int, default=92, help="JPEG pipe quality (80..98)")
    ap.add_argument("--query", default="", help="Optional query string (e.g. clean=1)")
    ap.add_argument("--webgl", action="store_true", help="Enable WebGL/Three.js rendering (Metal ANGLE / Mesa llvmpipe / SwiftShader)")
    ap.add_argument("--gl-backend", choices=["auto", "metal", "llvmpipe", "swiftshader"], default="auto", help="WebGL backend selector (auto: Metal on macOS, Mesa llvmpipe on Linux when available)")
    args = ap.parse_args()

    html_path = Path(args.html).resolve()
    if not html_path.is_file():
        print(f"ERROR: HTML file not found: {html_path}", file=sys.stderr)
        sys.exit(2)

    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    exe = find_chromium_executable()
    httpd, port = start_local_server(html_path.parent)
    url = f"http://127.0.0.1:{port}/{html_path.name}"
    if args.query:
        url = f"{url}?{args.query.lstrip('?')}"

    t0_wall = time.time()
    launch_env = None
    if args.webgl:
        gl_mode = args.gl_backend
        if gl_mode == "auto":
            if sys.platform == "darwin":
                gl_mode = "metal"
            elif has_mesa_llvmpipe() and os.environ.get("DISPLAY"):
                gl_mode = "llvmpipe"
            else:
                gl_mode = "swiftshader"
        base_gl = [
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--autoplay-policy=no-user-gesture-required",
            "--font-render-hinting=none",
        ]
        if gl_mode == "metal":
            launch_args = base_gl + ["--use-gl=angle", "--use-angle=metal"]
        elif gl_mode == "llvmpipe":
            launch_args = base_gl + ["--use-gl=angle", "--use-angle=opengl"]
            launch_env = {**os.environ, "LIBGL_ALWAYS_SOFTWARE": "1"}
        else:
            launch_args = base_gl + ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    else:
        launch_args = [
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
            "--autoplay-policy=no-user-gesture-required",
            "--font-render-hinting=none",
        ]

    with sync_playwright() as p:
        launch_kwargs = {"headless": True, "args": launch_args}
        if exe:
            launch_kwargs["executable_path"] = exe
        if launch_env is not None:
            launch_kwargs["env"] = launch_env
        browser = p.chromium.launch(**launch_kwargs)
        page = browser.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url, wait_until="networkidle", timeout=60000)
        page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
        page.wait_for_timeout(250)

        # Wait if film exposes window.ready boolean
        has_ready = page.evaluate("() => 'ready' in window")
        if has_ready:
            page.wait_for_function("() => window.ready === true", timeout=30000)

        # Mute any <audio> tags inside HTML during headless capture
        page.evaluate("() => { document.querySelectorAll('audio,video').forEach(m => { try { m.pause(); m.muted = true; } catch {} }); }")

        duration = args.duration if args.duration > 0 else float(page.evaluate(DETECT_DURATION_JS))
        total_frames = max(1, int(round(duration * args.fps)))
        mode = page.evaluate(SEEK_HELPER_JS, 0.0)
        print(f"[motion-render] url={url} mode={mode} {args.width}x{args.height}@{args.fps}fps dur={duration:.2f}s frames={total_frames}", flush=True)

        target_el = page.query_selector(args.selector) if args.selector else None

        ff_cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", str(args.fps), "-i", "pipe:0",
        ]
        if args.audio and os.path.isfile(args.audio):
            ff_cmd.extend([
                "-i", str(Path(args.audio).resolve()),
                "-map", "0:v:0", "-map", "1:a:0",
                "-af", "highpass=f=45,alimiter=limit=0.84:attack=7:release=80:level=disabled",
                "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2", "-shortest",
            ])
        else:
            ff_cmd.extend(["-map", "0:v:0", "-an"])

        ff_cmd.extend([
            "-c:v", "libx264", "-preset", "medium", "-crf", "16",
            "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-movflags", "+faststart",
            str(out_path),
        ])

        needs_raf = bool(page.evaluate("() => Boolean(window.__needsRaf || typeof maplibregl !== 'undefined')"))
        ff = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE)
        try:
            for i in range(total_frames):
                t = min(duration - 1e-4, i / args.fps)
                page.evaluate(SEEK_HELPER_JS, t)
                if needs_raf:
                    page.evaluate("() => new Promise(r => requestAnimationFrame(() => r()))")
                else:
                    page.evaluate("() => { void document.documentElement.offsetHeight; }")
                if target_el:
                    buf = target_el.screenshot(type="jpeg", quality=args.quality)
                else:
                    buf = page.screenshot(type="jpeg", quality=args.quality)
                ff.stdin.write(buf)
                if i > 0 and i % 90 == 0:
                    elapsed = time.time() - t0_wall
                    print(f"[motion-render] frame {i}/{total_frames} ({elapsed:.1f}s)", flush=True)
        finally:
            ff.stdin.close()
            ret = ff.wait()
            browser.close()
            httpd.shutdown()

        if ret != 0:
            print(f"ERROR: FFmpeg exited with {ret}", file=sys.stderr)
            sys.exit(ret)

    if args.contact_sheet:
        sheet_path = Path(args.contact_sheet).resolve()
        sheet_path.parent.mkdir(parents=True, exist_ok=True)
        sample_fps = f"{12.0 / max(duration, 0.5):.4f}"
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(out_path),
                "-vf", f"fps={sample_fps},scale=360:-1,tile=4x3:padding=6:color=#0b0f19",
                "-frames:v", "1",
                str(sheet_path),
            ],
            check=True,
        )

    elapsed = time.time() - t0_wall
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[motion-render] DONE {out_path} ({size_mb:.2f} MB) in {elapsed:.1f}s errors={len(errors)}", flush=True)
    if errors:
        print("PAGE_ERRORS:", errors[:5], file=sys.stderr)


if __name__ == "__main__":
    main()
