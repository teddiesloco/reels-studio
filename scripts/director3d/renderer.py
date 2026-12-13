"""Headless WebGL (Playwright + Chromium/Edge/Chrome), Contact Sheet, and FFmpeg video renderer."""

from __future__ import annotations

import base64
import glob
import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .math_eval import is_animated_spec, parse_resolution

HERE = Path(__file__).resolve().parent
THREE_JS_PATH = HERE / "vendor" / "three.min.js"
VIEWER_JS_PATH = HERE / "viewer_template.js"

BROWSER_CANDIDATES = [
    os.environ.get("DIRECTOR3D_CHROME", ""),
    os.environ.get("REELS_CHROMIUM_BIN", ""),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "/usr/local/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
]


def _has_mesa_llvmpipe() -> bool:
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


def resolve_gl_launch(gl_backend: str = "auto") -> Tuple[str, List[str], Dict[str, str]]:
    """Select optimal headless WebGL backend: macOS Metal ANGLE, Linux Mesa llvmpipe, or SwiftShader."""
    mode = (gl_backend or "auto").strip().lower()
    base = [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
    ]
    if mode == "auto":
        if sys.platform == "darwin":
            mode = "metal"
        elif _has_mesa_llvmpipe() and os.environ.get("DISPLAY"):
            mode = "llvmpipe"
        else:
            mode = "swiftshader"

    if mode == "metal":
        return "metal", base + ["--use-gl=angle", "--use-angle=metal"], {}
    if mode == "llvmpipe":
        return "llvmpipe", base + ["--use-gl=angle", "--use-angle=opengl"], {"LIBGL_ALWAYS_SOFTWARE": "1"}
    return "swiftshader", base + ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], {}


def find_browser(explicit: Optional[str] = None) -> Optional[str]:
    if explicit and Path(explicit).is_file():
        return explicit
    for c in BROWSER_CANDIDATES:
        if c and Path(c).is_file():
            return c
    cache_roots = [
        os.path.expanduser("~/Library/Caches/ms-playwright"),
        os.path.expanduser("~/.cache/ms-playwright"),
    ]
    for root in cache_roots:
        for pat in (
            os.path.join(root, "chromium-*", "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
            os.path.join(root, "chromium-*", "chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
            os.path.join(root, "chromium-*", "chrome-linux", "chrome"),
        ):
            matches = sorted(glob.glob(pat), reverse=True)
            if matches:
                return matches[0]
    return None


def find_ffmpeg(explicit: Optional[str] = None) -> Optional[str]:
    if explicit and Path(explicit).is_file():
        return explicit
    env_ff = os.environ.get("FFMPEG")
    if env_ff and Path(env_ff).is_file():
        return env_ff
    return shutil.which("ffmpeg")


def build_standalone_html(spec: Dict[str, Any]) -> str:
    """Bundle Three.js r187 + spec JSON + Director 3D viewer into a single offline HTML file."""
    w, h = parse_resolution(spec)
    enriched = dict(spec)
    enriched["_width"] = w
    enriched["_height"] = h
    enriched["_animated"] = is_animated_spec(spec)

    three_src = THREE_JS_PATH.read_text(encoding="utf-8").replace("</script", "<\\/script")
    viewer_src = VIEWER_JS_PATH.read_text(encoding="utf-8").replace("</script", "<\\/script")
    spec_json = json.dumps(enriched, ensure_ascii=False).replace("<", "\\u003c")

    title = str(spec.get("id", "scene")).replace("<", "").replace(">", "")
    return (
        "<!doctype html><html><head><meta charset='utf-8'>"
        f"<title>Director 3D for Agent — {title}</title>"
        "<style>html,body{margin:0;padding:0;background:#000}</style></head><body>"
        f"<script>{three_src}</script>"
        f"<script>window.DIRECTOR3D_SPEC={spec_json};</script>"
        f"<script>{viewer_src}</script>"
        "</body></html>"
    )


def _launch_browser(p, explicit_chrome: Optional[str] = None, gl_backend: str = "auto"):
    exe = find_browser(explicit_chrome)
    chosen, gl_args, extra_env = resolve_gl_launch(gl_backend)
    launch_env = {**os.environ, **extra_env} if extra_env else None
    kwargs: Dict[str, Any] = {"headless": True, "args": gl_args}
    if exe:
        kwargs["executable_path"] = exe
    if launch_env is not None:
        kwargs["env"] = launch_env
    try:
        return p.chromium.launch(**kwargs), chosen
    except Exception:
        if chosen != "swiftshader":
            _, fb_args, _ = resolve_gl_launch("swiftshader")
            fb_kwargs: Dict[str, Any] = {"headless": True, "args": fb_args}
            if exe:
                fb_kwargs["executable_path"] = exe
            return p.chromium.launch(**fb_kwargs), "swiftshader"
        raise


def _render_contact_sheet(browser, scene_id: str, tiles: List[Tuple[str, bytes]], aspect: float, out_path: Path) -> None:
    """Assemble all rendered 3D shot frames into a crisp director contact sheet PNG."""
    n = len(tiles)
    if n == 0:
        return
    cols = min(4, n) if n <= 4 else (3 if n <= 6 else 4)
    rows = math.ceil(n / cols)
    tile_w = 460
    tile_h = int(round(tile_w / max(0.3, aspect)))
    gap = 22
    pad = 36
    header_h = 74
    canvas_w = pad * 2 + cols * tile_w + (cols - 1) * gap
    canvas_h = pad * 2 + header_h + rows * (tile_h + 44) + (rows - 1) * gap

    cards = []
    for title, png_bytes in tiles:
        b64 = base64.b64encode(png_bytes).decode("ascii")
        safe_title = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        cards.append(
            f"<div class='tile'><div class='imgbox'><img src='data:image/png;base64,{b64}'/></div>"
            f"<div class='cap'>{safe_title}</div></div>"
        )

    sheet_html = f"""<!doctype html><html><head><meta charset='utf-8'><style>
    *{{box-sizing:border-box;margin:0;padding:0}}
    body{{width:{canvas_w}px;height:{canvas_h}px;background:#100d0a;color:#efe3cf;
      font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:{pad}px}}
    .hdr{{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #3c2e22;
      padding-bottom:14px;margin-bottom:22px}}
    .hdr h1{{font-size:28px;font-weight:800;letter-spacing:0.3px}}
    .hdr span{{font-size:15px;color:#d6a15c;font-weight:600}}
    .grid{{display:grid;grid-template-columns:repeat({cols}, {tile_w}px);gap:{gap}px}}
    .tile{{background:#191410;border:1px solid #3c2e22;border-radius:12px;overflow:hidden}}
    .imgbox{{width:{tile_w}px;height:{tile_h}px;background:#000}}
    .imgbox img{{width:100%;height:100%;object-fit:cover;display:block}}
    .cap{{padding:10px 12px;font-size:14px;font-weight:600;color:#dfd0b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
    </style></head><body>
    <div class='hdr'><h1>Director 3D for Agent Contact Sheet — {scene_id}</h1><span>{n} Camera Frames · Offline Three.js Previs</span></div>
    <div class='grid'>{''.join(cards)}</div>
    </body></html>"""

    spage = browser.new_page(viewport={"width": canvas_w, "height": canvas_h}, device_scale_factor=1)
    spage.set_content(sheet_html, wait_until="load")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    spage.screenshot(path=str(out_path), type="png")
    spage.close()


def render_outputs(
    spec: Dict[str, Any],
    html_str: str,
    stills_dir: Optional[Path] = None,
    video_out: Optional[Path] = None,
    sheet_out: Optional[Path] = None,
    empty_plates: bool = False,
    depth_stills: bool = False,
    pass_mode: str = "beauty",
    clean: bool = False,
    fps_override: Optional[int] = None,
    crf: int = 24,
    chrome_path: Optional[str] = None,
    gl_backend: str = "auto",
) -> str:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError(
            "Playwright is required for headless PNG/MP4 rendering. "
            "Install it with `pip install playwright` (or use `--html` for zero-dependency browser playback)."
        ) from exc

    w, h = parse_resolution(spec)
    animated = is_animated_spec(spec)
    fps = int(fps_override or spec.get("fps", 24))
    duration = float(spec.get("duration") or (max(s["t"][1] for s in spec["shots"] if "t" in s) if animated else len(spec["shots"])))
    effective_pass = pass_mode if pass_mode in ("beauty", "depth", "normal") else "beauty"

    with sync_playwright() as p:
        browser, used_gl = _launch_browser(p, chrome_path, gl_backend=gl_backend)
        page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.route("**/*", lambda route: route.abort())
        page.add_init_script("window.__DIRECTOR3D_HEADLESS = true;")
        page.set_content(html_str, wait_until="load")
        page.wait_for_function("() => window.director3d && window.director3d.ready", timeout=30000)

        def grab_shot(idx: int, annotate: bool, empty: bool, pmode: str = "beauty") -> bytes:
            url = page.evaluate(
                "([i, a, e, pm]) => window.director3d.captureShot(i, {annotate:a, emptyPlate:e, passMode:pm, mime:'image/png'})",
                [idx, annotate, empty, pmode],
            )
            return base64.b64decode(url.split(",", 1)[1])

        def grab_time(t: float, annotate: bool, empty: bool, jpeg: bool = False, pmode: str = "beauty") -> bytes:
            mime = "image/jpeg" if jpeg else "image/png"
            url = page.evaluate(
                "([tt, a, e, m, pm]) => window.director3d.captureAtTime(tt, {annotate:a, emptyPlate:e, passMode:pm, mime:m})",
                [t, annotate, empty, mime, pmode],
            )
            return base64.b64decode(url.split(",", 1)[1])

        sheet_tiles: List[Tuple[str, bytes]] = []

        if stills_dir or sheet_out:
            if stills_dir:
                stills_dir.mkdir(parents=True, exist_ok=True)
                review_dir = stills_dir / "review_annotated"
                review_dir.mkdir(parents=True, exist_ok=True)
                empty_dir = stills_dir / "empty_plates"
                if empty_plates:
                    empty_dir.mkdir(parents=True, exist_ok=True)
                depth_dir = stills_dir / "depth_passes"
                normal_dir = stills_dir / "normal_passes"
                if depth_stills:
                    depth_dir.mkdir(parents=True, exist_ok=True)
                    normal_dir.mkdir(parents=True, exist_ok=True)

            for idx, shot in enumerate(spec.get("shots", [])):
                sid = str(shot["id"])
                lbl = shot.get("label") or sid
                if animated and "t" in shot:
                    t0, t1 = float(shot["t"][0]), float(shot["t"][1])
                    pts = [("start", t0), ("mid", (t0 + t1) / 2.0), ("end", max(t0, t1 - 1.0 / fps))]
                    for tag, ts in pts:
                        clean_b = grab_time(ts, False, False, False, effective_pass)
                        rev_b = grab_time(ts, True, False, False, effective_pass)
                        if stills_dir:
                            (stills_dir / f"{sid}_{tag}_clean.png").write_bytes(clean_b)
                            (review_dir / f"{sid}_{tag}_review.png").write_bytes(rev_b)
                            if depth_stills:
                                (depth_dir / f"{sid}_{tag}_depth.png").write_bytes(grab_time(ts, False, False, False, "depth"))
                                (normal_dir / f"{sid}_{tag}_normal.png").write_bytes(grab_time(ts, False, False, False, "normal"))
                        if sheet_out and tag == "mid":
                            sheet_tiles.append((f"{sid} ({t0:.0f}-{t1:.0f}s) · {lbl}", rev_b))
                else:
                    clean_b = grab_shot(idx, False, False, effective_pass)
                    rev_b = grab_shot(idx, True, False, effective_pass)
                    if stills_dir:
                        (stills_dir / f"{sid}_clean.png").write_bytes(clean_b)
                        (review_dir / f"{sid}_review.png").write_bytes(rev_b)
                        if empty_plates:
                            (empty_dir / f"{sid}_empty.png").write_bytes(grab_shot(idx, False, True, "beauty"))
                        if depth_stills:
                            (depth_dir / f"{sid}_depth.png").write_bytes(grab_shot(idx, False, False, "depth"))
                            (normal_dir / f"{sid}_normal.png").write_bytes(grab_shot(idx, False, False, "normal"))
                    if sheet_out:
                        sheet_tiles.append((f"{sid} · {lbl}", rev_b))

            if sheet_out:
                _render_contact_sheet(browser, str(spec.get("id", "scene")), sheet_tiles, w / float(h), sheet_out)

        if video_out:
            ff_exe = find_ffmpeg()
            if not ff_exe:
                browser.close()
                raise RuntimeError("ffmpeg not found on PATH. Install ffmpeg or set FFMPEG=/path/to/ffmpeg.")
            video_out.parent.mkdir(parents=True, exist_ok=True)
            total_frames = max(1, int(round(duration * fps)))
            cmd = [
                ff_exe, "-y", "-loglevel", "error",
                "-f", "image2pipe", "-framerate", str(fps), "-c:v", "mjpeg", "-i", "-",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf),
                "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                "-r", str(fps), "-frames:v", str(total_frames),
                str(video_out.resolve()),
            ]
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
            assert proc.stdin is not None
            try:
                for fi in range(total_frames):
                    t = fi / float(fps)
                    frame_bytes = grab_time(t, annotate=(not clean and effective_pass == "beauty"), empty=False, jpeg=True, pmode=effective_pass)
                    proc.stdin.write(frame_bytes)
            finally:
                proc.stdin.close()
            rc = proc.wait()
            if rc != 0:
                browser.close()
                raise RuntimeError(f"ffmpeg failed with exit code {rc}")

        browser.close()
        if errs:
            print("[director3d] WebGL warnings:", " | ".join(errs), file=sys.stderr)
        return used_gl
