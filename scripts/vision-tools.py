#!/usr/bin/env python3
"""
Reels Studio v3.1 — Local Offline Computer Vision Tools (MIT)
Subcommands:
  - face-track : Smooth face-centered crop trajectory (YuNet ONNX if present, else OpenCV Haar Cascade)
  - depth-25d  : 2.5D parallax motion video from still image (Depth Anything V2 ONNX if present, else OpenCV saliency/perspective depth)
Always prints a single JSON object to stdout; logs go to stderr.
"""

import argparse
import json
import math
import os
import subprocess
import sys
from pathlib import Path


ASPECT_MAP = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
}


def find_optional_model(env_var: str, filenames: list[str]) -> str | None:
    env_val = os.environ.get(env_var, "").strip()
    if env_val and Path(env_val).is_file():
        return env_val
    cache_dirs = [
        Path.home() / ".cache" / "reels-studio" / "models",
        Path.home() / ".reels-studio" / "models",
    ]
    for cdir in cache_dirs:
        for fname in filenames:
            cand = cdir / fname
            if cand.is_file():
                return str(cand)
    return None


def build_piecewise_expr(keyframes: list[dict], key: str, fallback: int) -> str:
    if not keyframes:
        return str(int(fallback))
    if len(keyframes) == 1:
        return str(int(keyframes[0][key]))

    # Subsample to at most 16 keyframes so FFmpeg expression stays fast & compact
    pts = keyframes
    if len(pts) > 16:
        step = (len(pts) - 1) / 15.0
        pts = [keyframes[round(i * step)] for i in range(16)]

    # Build nested if(lt(t,t1), lerp, ...)
    expr = str(int(pts[-1][key]))
    for i in range(len(pts) - 2, -1, -1):
        t0 = float(pts[i]["t"])
        t1 = float(pts[i + 1]["t"])
        v0 = int(pts[i][key])
        v1 = int(pts[i + 1][key])
        dt = max(0.05, t1 - t0)
        if v0 == v1:
            seg = f"{v0}"
        else:
            dv = v1 - v0
            seg = f"({v0}+({dv})*clip((t-{t0:.3f})/{dt:.3f},0,1))"
        expr = f"if(lt(t,{t1:.3f}),{seg},{expr})"
    return expr


def cmd_face_track(args: argparse.Namespace) -> dict:
    import cv2
    import numpy as np

    video_path = str(args.video)
    if not Path(video_path).is_file():
        raise FileNotFoundError(f"Video not found: {video_path}")

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open video: {video_path}")

    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if src_w <= 0 or src_h <= 0:
        cap.release()
        raise RuntimeError("Invalid video dimensions")

    target_w, target_h = ASPECT_MAP.get(args.aspect, (1080, 1920))
    target_ratio = target_w / float(target_h)
    src_ratio = src_w / float(src_h)

    if src_ratio >= target_ratio:
        crop_h = src_h
        crop_w = max(2, int(round(src_h * target_ratio)))
    else:
        crop_w = src_w
        crop_h = max(2, int(round(src_w / target_ratio)))
    crop_w = min(src_w, crop_w - (crop_w % 2))
    crop_h = min(src_h, crop_h - (crop_h % 2))

    yunet_path = find_optional_model(
        "REELS_STUDIO_YUNET_ONNX",
        ["face_detection_yunet_2023mar.onnx", "yunet.onnx"],
    )
    detector_kind = "saliency-skin-tracker"
    yunet = None
    cascade = None

    if yunet_path and hasattr(cv2, "FaceDetectorYN_create"):
        try:
            yunet = cv2.FaceDetectorYN_create(yunet_path, "", (320, 320), 0.7, 0.3, 50)
            detector_kind = "yunet-onnx"
        except Exception:
            yunet = None

    if yunet is None and hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
        haar_xml = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
        if haar_xml.is_file():
            cascade = cv2.CascadeClassifier(str(haar_xml))
            detector_kind = "haar-cascade"

    sample_fps = max(0.5, min(6.0, float(args.sample_fps)))
    stride = max(1, int(round(fps / sample_fps)))

    raw_samples = []
    idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % stride == 0:
            t = round(idx / max(1.0, fps), 3)
            cx = src_w / 2.0
            cy = src_h * 0.42
            detected = False

            if yunet is not None:
                scale = min(1.0, 640.0 / max(src_w, src_h))
                small = cv2.resize(frame, (int(src_w * scale), int(src_h * scale))) if scale < 1.0 else frame
                yunet.setInputSize((small.shape[1], small.shape[0]))
                _, faces = yunet.detect(small)
                if faces is not None and len(faces) > 0:
                    best = max(faces, key=lambda f: float(f[2] * f[3]))
                    cx = (float(best[0]) + float(best[2]) * 0.5) / scale
                    cy = (float(best[1]) + float(best[3]) * 0.45) / scale
                    detected = True
            elif cascade is not None:
                scale = min(1.0, 640.0 / max(src_w, src_h))
                small = cv2.resize(frame, (int(src_w * scale), int(src_h * scale))) if scale < 1.0 else frame
                gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                faces = cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(36, 36))
                if len(faces) > 0:
                    best = max(faces, key=lambda r: int(r[2] * r[3]))
                    cx = (float(best[0]) + float(best[2]) * 0.5) / scale
                    cy = (float(best[1]) + float(best[3]) * 0.45) / scale
                    detected = True
            else:
                # Zero-download OpenCV 5 fallback: YCrCb skin-tone + upper-frame sharpness centroid
                scale = min(1.0, 320.0 / max(src_w, src_h))
                small = cv2.resize(frame, (max(32, int(src_w * scale)), max(32, int(src_h * scale))))
                ycrcb = cv2.cvtColor(small, cv2.COLOR_BGR2YCrCb)
                mask = cv2.inRange(ycrcb, (0, 133, 77), (255, 173, 127))
                # Focus on upper 70% where speaker face/head resides
                upper_h = max(1, int(small.shape[0] * 0.7))
                upper_mask = mask[:upper_h, :]
                area_ratio = float(np.count_nonzero(upper_mask)) / float(upper_mask.size)
                if 0.015 <= area_ratio <= 0.65:
                    ys, xs = np.nonzero(upper_mask)
                    cx = float(np.median(xs)) / scale
                    cy = float(np.median(ys)) / scale
                    detected = True

            raw_samples.append({"t": t, "cx": cx, "cy": cy, "detected": detected})
        idx += 1
    cap.release()

    if not raw_samples:
        raw_samples = [{"t": 0.0, "cx": src_w / 2.0, "cy": src_h * 0.42, "detected": False}]

    # Smooth trajectory using EMA so crop glides gently instead of jittering
    detected_count = sum(1 for s in raw_samples if s["detected"])
    init_cx = float(np.median([s["cx"] for s in raw_samples if s["detected"]])) if detected_count else src_w / 2.0
    init_cy = float(np.median([s["cy"] for s in raw_samples if s["detected"]])) if detected_count else src_h * 0.42

    smooth_cx, smooth_cy = init_cx, init_cy
    alpha = 0.25
    keyframes = []
    for s in raw_samples:
        if s["detected"]:
            smooth_cx = alpha * s["cx"] + (1.0 - alpha) * smooth_cx
            smooth_cy = alpha * s["cy"] + (1.0 - alpha) * smooth_cy
        crop_x = int(round(max(0.0, min(src_w - crop_w, smooth_cx - crop_w / 2.0))))
        crop_y = int(round(max(0.0, min(src_h - crop_h, smooth_cy - crop_h * 0.42))))
        keyframes.append({
            "t": s["t"],
            "cx": round(smooth_cx, 1),
            "cy": round(smooth_cy, 1),
            "crop_x": crop_x,
            "crop_y": crop_y,
            "detected": s["detected"],
        })

    dom_x = int(round(float(np.median([k["crop_x"] for k in keyframes]))))
    dom_y = int(round(float(np.median([k["crop_y"] for k in keyframes]))))

    return {
        "ok": True,
        "detector": detector_kind,
        "source": {"width": src_w, "height": src_h, "fps": round(fps, 3), "frames": frame_count},
        "target": {"aspect": args.aspect, "width": target_w, "height": target_h},
        "crop": {"width": crop_w, "height": crop_h, "dominant_x": dom_x, "dominant_y": dom_y},
        "samples_count": len(keyframes),
        "faces_detected_samples": detected_count,
        "ffmpeg_crop_x_expr": build_piecewise_expr(keyframes, "crop_x", dom_x),
        "ffmpeg_crop_y_expr": build_piecewise_expr(keyframes, "crop_y", dom_y),
        "keyframes": keyframes,
    }


def estimate_depth_map(bgr_img, onnx_path: str | None):
    import cv2
    import numpy as np

    h, w = bgr_img.shape[:2]
    if onnx_path:
        try:
            import onnxruntime as ort

            sess = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
            inp_meta = sess.get_inputs()[0]
            in_h = inp_meta.shape[2] if isinstance(inp_meta.shape[2], int) else 518
            in_w = inp_meta.shape[3] if isinstance(inp_meta.shape[3], int) else 518
            rgb = cv2.cvtColor(cv2.resize(bgr_img, (in_w, in_h)), cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
            mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
            std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
            tensor = np.transpose((rgb - mean) / std, (2, 0, 1))[None, ...]
            pred = sess.run(None, {inp_meta.name: tensor})[0]
            depth = np.squeeze(pred).astype(np.float32)
            d_min, d_max = float(depth.min()), float(depth.max())
            depth = (depth - d_min) / max(1e-6, d_max - d_min)
            depth = cv2.resize(depth, (w, h), interpolation=cv2.INTER_CUBIC)
            depth = cv2.GaussianBlur(depth, (0, 0), sigmaX=max(3.0, w * 0.008))
            return depth, "depth-anything-v2-onnx"
        except Exception:
            pass

    # Multi-cue deterministic depth map fallback (zero-download, 100% offline):
    # combines sharpness/edge saliency (foreground subject) + vertical ground perspective + center focus prior
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    lap = np.abs(cv2.Laplacian(gray, cv2.CV_32F, ksize=3))
    sharpness = cv2.GaussianBlur(lap, (0, 0), sigmaX=max(9.0, w * 0.025))
    sharpness = sharpness / max(1e-6, float(sharpness.max()))

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ny = yy / max(1.0, float(h - 1))
    nx = (xx - w * 0.5) / max(1.0, w * 0.5)
    center_prior = np.exp(-1.4 * (nx * nx + ((ny - 0.48) * 1.2) ** 2))
    ground_grad = np.clip(ny * 0.85, 0.0, 1.0)

    depth = 0.45 * center_prior + 0.35 * sharpness + 0.20 * ground_grad
    depth = cv2.GaussianBlur(depth.astype(np.float32), (0, 0), sigmaX=max(11.0, w * 0.03))
    d_min, d_max = float(depth.min()), float(depth.max())
    depth = (depth - d_min) / max(1e-6, d_max - d_min)
    return depth.astype(np.float32), "multi-cue-saliency-depth"


def cmd_depth_25d(args: argparse.Namespace) -> dict:
    import cv2
    import numpy as np

    img_path = str(args.image)
    out_path = str(args.out)
    if not Path(img_path).is_file():
        raise FileNotFoundError(f"Image not found: {img_path}")

    bgr = cv2.imread(img_path, cv2.IMREAD_COLOR)
    if bgr is None:
        raise RuntimeError(f"Cannot decode image: {img_path}")

    target_w, target_h = ASPECT_MAP.get(args.aspect, (1080, 1920))
    if args.width and args.height:
        target_w, target_h = int(args.width), int(args.height)

    # Overscan 12% so parallax displacement never exposes black borders
    pad_scale = 1.14
    work_w = int(round(target_w * pad_scale))
    work_h = int(round(target_h * pad_scale))
    src_h, src_w = bgr.shape[:2]
    scale = max(work_w / float(src_w), work_h / float(src_h))
    resized = cv2.resize(bgr, (int(round(src_w * scale)), int(round(src_h * scale))), interpolation=cv2.INTER_LANCZOS4)
    rx, ry = (resized.shape[1] - work_w) // 2, (resized.shape[0] - work_h) // 2
    canvas = resized[ry:ry + work_h, rx:rx + work_w].copy()

    onnx_path = find_optional_model(
        "REELS_STUDIO_DEPTH_ONNX",
        ["depth_anything_v2_vits.onnx", "depth_anything_v2_small.onnx"],
    )
    depth, depth_engine = estimate_depth_map(canvas, onnx_path)

    fps = max(12, min(60, int(args.fps)))
    duration = max(1.0, min(30.0, float(args.duration)))
    total_frames = max(1, int(round(fps * duration)))
    strength = max(4.0, min(60.0, float(args.strength)))
    motion = str(args.motion or "push-parallax")

    # Precompute base coordinate grid for target viewport inside overscanned canvas
    margin_x = (work_w - target_w) * 0.5
    margin_y = (work_h - target_h) * 0.5
    grid_y, grid_x = np.mgrid[0:target_h, 0:target_w].astype(np.float32)
    base_x = grid_x + margin_x
    base_y = grid_y + margin_y
    depth_crop = depth[int(margin_y):int(margin_y) + target_h, int(margin_x):int(margin_x) + target_w]
    depth_centered = depth_crop - 0.5

    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-s", f"{target_w}x{target_h}",
        "-r", str(fps),
        "-i", "pipe:0",
        "-c:v", "libx264", "-preset", "medium", "-crf", "19",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        out_path,
    ]
    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    cx_mid = target_w * 0.5
    cy_mid = target_h * 0.5
    try:
        for f_idx in range(total_frames):
            p = f_idx / max(1.0, float(total_frames - 1))
            # Smooth ease-in-out progress
            eased = 0.5 - 0.5 * math.cos(math.pi * p)
            if motion == "pan-left":
                dx = (eased - 0.5) * 2.0 * strength
                dy = math.sin(math.pi * p) * strength * 0.18
                zoom = 1.0 + 0.04 * eased
            elif motion == "orbit-subtle":
                ang = 2.0 * math.pi * p
                dx = math.sin(ang) * strength * 0.85
                dy = math.cos(ang) * strength * 0.35
                zoom = 1.03 + 0.02 * math.sin(math.pi * p)
            else:  # push-parallax
                dx = math.sin(math.pi * p) * strength * 0.65
                dy = (eased - 0.5) * strength * 0.35
                zoom = 1.0 + 0.07 * eased

            inv_zoom = 1.0 / zoom
            zx = (grid_x - cx_mid) * inv_zoom + cx_mid + margin_x
            zy = (grid_y - cy_mid) * inv_zoom + cy_mid + margin_y
            map_x = (zx - depth_centered * dx).astype(np.float32)
            map_y = (zy - depth_centered * dy).astype(np.float32)

            warped = cv2.remap(canvas, map_x, map_y, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
            proc.stdin.write(warped.tobytes())
    finally:
        proc.stdin.close()
        stderr_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg encode failed ({ret}): {stderr_out}")

    return {
        "ok": True,
        "depth_engine": depth_engine,
        "motion": motion,
        "width": target_w,
        "height": target_h,
        "fps": fps,
        "duration": round(duration, 3),
        "frames": total_frames,
        "strength": strength,
        "out": out_path,
    }


def load_rembg_session(requested_model: str, allow_download: bool = False):
    """Load rembg ONNX session (e.g. birefnet-general-lite, u2netp) with offline-safe fallback to u2netp."""
    from rembg import new_session

    req = str(requested_model or "u2netp").strip() or "u2netp"
    if "/" in req or "\\" in req or ".." in req or any(not (c.isalnum() or c in "_-.") for c in req):
        raise ValueError(f"Invalid rembg model name: {req}")
    fallback_reason = None

    def model_cached_locally(name: str) -> bool:
        candidates = [
            Path(os.environ.get("U2NET_HOME", "")).expanduser() / f"{name}.onnx" if os.environ.get("U2NET_HOME") else None,
            Path.home() / ".u2net" / f"{name}.onnx",
            Path.home() / ".cache" / "reels-studio" / "models" / f"{name}.onnx",
            Path.home() / ".reels-studio" / "models" / f"{name}.onnx",
        ]
        for cand in candidates:
            if cand and cand.is_file() and cand.stat().st_size > 1024:
                if cand.parent != (Path.home() / ".u2net") and not os.environ.get("U2NET_HOME"):
                    os.environ["U2NET_HOME"] = str(cand.parent)
                return True
        return False

    if req != "u2netp" and not allow_download and not model_cached_locally(req):
        fallback_reason = f"model '{req}' not cached locally (pass --allow-download or place {req}.onnx in ~/.u2net); fell back to u2netp"
        sys.stderr.write(f"[vision-tools] {fallback_reason}\n")
        return new_session("u2netp"), "u2netp", fallback_reason

    try:
        return new_session(req), req, None
    except Exception as exc:
        if req == "u2netp":
            raise
        fallback_reason = f"model '{req}' load failed ({exc}); fell back to u2netp"
        sys.stderr.write(f"[vision-tools] {fallback_reason}\n")
        return new_session("u2netp"), "u2netp", fallback_reason


def cmd_cutout(args: argparse.Namespace) -> dict:
    from PIL import Image
    from rembg import remove

    in_path = Path(args.input)
    out_path = Path(args.out)
    if not in_path.is_file():
        raise FileNotFoundError(f"Input image not found: {in_path}")

    req_model = str(args.model or "u2netp")
    sess, actual_model, fallback_reason = load_rembg_session(req_model, allow_download=bool(getattr(args, "allow_download", False)))
    img = Image.open(in_path).convert("RGBA")
    cut = remove(img, session=sess)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cut.save(str(out_path), format="PNG")
    return {
        "ok": True,
        "requested_model": req_model,
        "model": actual_model,
        "fallback_reason": fallback_reason,
        "width": cut.width,
        "height": cut.height,
        "in": str(in_path),
        "out": str(out_path),
    }


def cmd_text_behind(args: argparse.Namespace) -> dict:
    import cv2
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    from rembg import remove

    in_path = Path(args.input)
    out_path = Path(args.out)
    if not in_path.is_file():
        raise FileNotFoundError(f"Input media not found: {in_path}")

    req_model = str(args.model or "u2netp")
    sess, actual_model, fallback_reason = load_rembg_session(req_model, allow_download=bool(getattr(args, "allow_download", False)))
    raw_text = str(args.text or "REELS STUDIO").strip()
    lines = [ln.strip() for ln in raw_text.replace("\\n", "\n").replace("|", "\n").splitlines() if ln.strip()]
    if not lines:
        lines = ["REELS STUDIO"]
    color_hex = str(args.color or "#FACC15").lstrip("#")
    rgb_col = tuple(int(color_hex[i:i + 2], 16) for i in (0, 2, 4)) if len(color_hex) == 6 else (250, 204, 21)
    base_font_scale = max(0.45, min(2.2, float(getattr(args, "font_scale", 1.0) or 1.0)))

    def pick_font(size: int):
        candidates = [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Supplemental/Impact.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        for fp in candidates:
            if Path(fp).is_file():
                try:
                    return ImageFont.truetype(fp, size)
                except Exception:
                    pass
        return ImageFont.load_default()

    def compose_frame(bgr_frame: np.ndarray, y_ratio: float, anim_scale: float) -> np.ndarray:
        h, w = bgr_frame.shape[:2]
        rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        pil_bg = Image.fromarray(rgb).convert("RGBA")

        # Run foreground segmentation at <= 512px for crisp + fast mask, then upsample alpha
        seg_scale = min(1.0, 512.0 / max(w, h))
        small_w, small_h = max(32, int(w * seg_scale)), max(32, int(h * seg_scale))
        small_img = pil_bg.resize((small_w, small_h), Image.BILINEAR)
        fg_small = remove(small_img, session=sess)
        alpha_small = fg_small.split()[-1]
        alpha_full = alpha_small.resize((w, h), Image.BILINEAR)

        # Render multi-line giant bold typography behind the foreground subject
        txt_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        shadow_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(txt_layer)
        sdraw = ImageDraw.Draw(shadow_layer)

        fsize = max(48, int(w * (0.175 if len(lines) == 1 else 0.145) * base_font_scale * anim_scale))
        font = pick_font(fsize)
        longest = max(lines, key=len)
        bbox_max = draw.textbbox((0, 0), longest, font=font)
        max_tw = bbox_max[2] - bbox_max[0]
        if max_tw > w * 0.90 and max_tw > 0:
            fsize = max(36, int(fsize * (w * 0.88) / max_tw))
            font = pick_font(fsize)

        line_metrics = []
        for ln in lines:
            bb = draw.textbbox((0, 0), ln, font=font)
            line_metrics.append((ln, bb[2] - bb[0], bb[3] - bb[1]))
        line_gap = int(fsize * 0.16)
        total_h = sum(m[2] for m in line_metrics) + line_gap * max(0, len(line_metrics) - 1)
        cur_y = int(h * y_ratio - total_h / 2)

        for idx, (ln, tw, th) in enumerate(line_metrics):
            tx = int((w - tw) / 2)
            fill_rgb = rgb_col if idx == 0 else (248, 250, 252)
            sdraw.text((tx + 6, cur_y + 10), ln, font=font, fill=(0, 0, 0, 185))
            draw.text((tx, cur_y), ln, font=font, fill=(*fill_rgb, 250), stroke_width=max(2, fsize // 42), stroke_fill=(15, 23, 42, 160))
            cur_y += th + line_gap

        shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=6))
        mid = Image.alpha_composite(pil_bg, shadow_layer)
        mid = Image.alpha_composite(mid, txt_layer)
        fg_layer = pil_bg.copy()
        fg_layer.putalpha(alpha_full)
        final_rgba = Image.alpha_composite(mid, fg_layer).convert("RGB")
        return cv2.cvtColor(np.array(final_rgba), cv2.COLOR_RGB2BGR)

    is_img = in_path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
    out_path.parent.mkdir(parents=True, exist_ok=True)
    y_ratio = float(args.y_ratio)

    if is_img:
        bgr = cv2.imread(str(in_path), cv2.IMREAD_COLOR)
        if bgr is None:
            raise RuntimeError(f"Cannot read image: {in_path}")
        out_bgr = compose_frame(bgr, y_ratio, 1.0)
        cv2.imwrite(str(out_path), out_bgr)
        return {
            "ok": True,
            "mode": "image",
            "requested_model": req_model,
            "model": actual_model,
            "fallback_reason": fallback_reason,
            "text": raw_text,
            "lines": len(lines),
            "width": int(out_bgr.shape[1]),
            "height": int(out_bgr.shape[0]),
            "out": str(out_path),
        }

    cap = cv2.VideoCapture(str(in_path))
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open video: {in_path}")
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    max_frames = int(round(fps * float(args.max_sec))) if float(args.max_sec) > 0 else 10**9

    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-s", f"{w}x{h}", "-r", f"{fps:.3f}", "-i", "pipe:0",
        "-i", str(in_path),
        "-map", "0:v:0", "-map", "1:a?",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "copy", "-shortest", "-movflags", "+faststart",
        str(out_path),
    ]
    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    frames = 0
    try:
        while frames < max_frames:
            ok, frame = cap.read()
            if not ok:
                break
            p = min(1.0, frames / max(1.0, fps * 0.45))
            ease = 1.0 - (1.0 - p) ** 3
            composed = compose_frame(frame, y_ratio + (1.0 - ease) * 0.035, 0.92 + 0.08 * ease)
            proc.stdin.write(composed.tobytes())
            frames += 1
    finally:
        cap.release()
        proc.stdin.close()
        stderr_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg encode failed ({ret}): {stderr_out}")

    return {
        "ok": True,
        "mode": "video",
        "requested_model": req_model,
        "model": actual_model,
        "fallback_reason": fallback_reason,
        "text": raw_text,
        "lines": len(lines),
        "width": w,
        "height": h,
        "fps": round(fps, 3),
        "frames": frames,
        "out": str(out_path),
    }


def cmd_popout_split(args: argparse.Namespace) -> dict:
    """Kallaway 3D Pop-Out Split Stage: 65% light top UI + 35% rounded bottom speaker card with rembg head/shoulder pop-out over the seam."""
    import cv2
    import numpy as np
    from PIL import Image, ImageDraw
    from rembg import remove

    top_path = Path(args.top)
    spk_path = Path(args.speaker)
    out_path = Path(args.out)
    if not top_path.is_file():
        raise FileNotFoundError(f"Top stage video not found: {top_path}")
    if not spk_path.is_file():
        raise FileNotFoundError(f"Speaker video not found: {spk_path}")

    out_w, out_h = 1080, 1920
    seam_y = max(720, min(1450, int(args.seam_y)))
    pop_rise = max(40, min(280, int(args.pop_rise)))
    card_margin = 24
    card_w = out_w - card_margin * 2
    card_h = out_h - seam_y - card_margin
    radius = 44

    # Precompute rounded-rect alpha mask for bottom speaker card
    card_mask = Image.new("L", (card_w, card_h), 0)
    ImageDraw.Draw(card_mask).rounded_rectangle([0, 0, card_w - 1, card_h - 1], radius=radius, fill=255)
    card_border = Image.new("RGBA", (card_w, card_h), (0, 0, 0, 0))
    ImageDraw.Draw(card_border).rounded_rectangle(
        [2, 2, card_w - 3, card_h - 3], radius=radius, outline=(255, 255, 255, 190), width=4
    )

    cap_top = cv2.VideoCapture(str(top_path))
    cap_spk = cv2.VideoCapture(str(spk_path))
    if not cap_top.isOpened() or not cap_spk.isOpened():
        raise RuntimeError("Cannot open top stage or speaker video")

    fps = float(cap_spk.get(cv2.CAP_PROP_FPS) or 30.0)
    max_frames = int(round(fps * float(args.max_sec))) if float(args.max_sec) > 0 else 10**9
    req_model = str(args.model or "u2netp")
    sess, actual_model, fallback_reason = load_rembg_session(req_model, allow_download=bool(getattr(args, "allow_download", False)))

    def cover_resize(bgr: np.ndarray, tw: int, th: int, anchor_y: float = 0.5) -> np.ndarray:
        sh, sw = bgr.shape[:2]
        sc = max(tw / float(sw), th / float(sh))
        rw, rh = max(tw, int(round(sw * sc))), max(th, int(round(sh * sc)))
        res = cv2.resize(bgr, (rw, rh), interpolation=cv2.INTER_LINEAR)
        x0 = max(0, (rw - tw) // 2)
        y0 = max(0, min(rh - th, int(round((rh - th) * anchor_y))))
        return res[y0:y0 + th, x0:x0 + tw]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24",
        "-s", f"{out_w}x{out_h}", "-r", f"{fps:.3f}", "-i", "pipe:0",
        "-i", str(spk_path),
        "-map", "0:v:0", "-map", "1:a?",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "copy", "-shortest", "-movflags", "+faststart",
        str(out_path),
    ]
    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    frames = 0
    last_top = None
    try:
        while frames < max_frames:
            ok_s, f_spk = cap_spk.read()
            if not ok_s:
                break
            ok_t, f_top = cap_top.read()
            if ok_t:
                last_top = f_top
            elif last_top is not None:
                f_top = last_top
            else:
                f_top = np.full((seam_y, out_w, 3), 245, dtype=np.uint8)

            # Base light warm studio paper canvas
            canvas = Image.new("RGBA", (out_w, out_h), (247, 245, 240, 255))
            top_bgr = cover_resize(f_top, out_w, seam_y + 24, anchor_y=0.5)
            top_pil = Image.fromarray(cv2.cvtColor(top_bgr, cv2.COLOR_BGR2RGB)).convert("RGBA")
            canvas.paste(top_pil, (0, 0))

            # Speaker frame covers card + pop_rise above the seam so head/shoulders naturally protrude
            spk_zone_h = card_h + pop_rise
            spk_bgr = cover_resize(f_spk, card_w, spk_zone_h, anchor_y=0.04)
            spk_pil = Image.fromarray(cv2.cvtColor(spk_bgr, cv2.COLOR_BGR2RGB)).convert("RGBA")

            # Lower clipped region sits inside the rounded bottom card
            card_slice = spk_pil.crop((0, pop_rise, card_w, spk_zone_h))
            canvas.paste(card_slice, (card_margin, seam_y), card_mask)
            canvas.alpha_composite(card_border, (card_margin, seam_y))

            # Run rembg on the FULL speaker frame so u2netp sees head+shoulders+torso for crisp hair/face segmentation,
            # then composite only the upper pop-out slice above the rounded card seam
            seg_scale = min(1.0, 448.0 / max(spk_pil.width, spk_pil.height))
            sw, sh = max(32, int(spk_pil.width * seg_scale)), max(32, int(spk_pil.height * seg_scale))
            fg_full_small = remove(spk_pil.resize((sw, sh), Image.BILINEAR), session=sess)
            alpha_full = fg_full_small.split()[-1].resize(spk_pil.size, Image.BILINEAR)
            pop_h = pop_rise + 56
            pop_slice = spk_pil.crop((0, 0, card_w, pop_h))
            alpha_pop = alpha_full.crop((0, 0, card_w, pop_h))
            alpha_np = np.array(alpha_pop, dtype=np.float32)
            # Clean faint background haze while preserving smooth hair contour
            alpha_np = np.where(alpha_np < 60, 0.0, np.clip((alpha_np - 60.0) * (255.0 / 195.0), 0.0, 255.0))
            pop_fg = pop_slice.copy()
            pop_fg.putalpha(Image.fromarray(alpha_np.astype(np.uint8)))
            canvas.alpha_composite(pop_fg, (card_margin, seam_y - pop_rise))

            out_bgr = cv2.cvtColor(np.array(canvas.convert("RGB")), cv2.COLOR_RGB2BGR)
            proc.stdin.write(out_bgr.tobytes())
            frames += 1
    finally:
        cap_top.release()
        cap_spk.release()
        proc.stdin.close()
        stderr_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg encode failed ({ret}): {stderr_out}")

    return {
        "ok": True,
        "requested_model": req_model,
        "model": actual_model,
        "fallback_reason": fallback_reason,
        "width": out_w,
        "height": out_h,
        "seam_y": seam_y,
        "pop_rise": pop_rise,
        "fps": round(fps, 3),
        "frames": frames,
        "out": str(out_path),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Reels Studio offline CV tools")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ft = sub.add_parser("face-track")
    p_ft.add_argument("--video", required=True)
    p_ft.add_argument("--aspect", default="9:16", choices=list(ASPECT_MAP.keys()))
    p_ft.add_argument("--sample-fps", type=float, default=2.0)

    p_d = sub.add_parser("depth-25d")
    p_d.add_argument("--image", required=True)
    p_d.add_argument("--out", required=True)
    p_d.add_argument("--aspect", default="9:16", choices=list(ASPECT_MAP.keys()))
    p_d.add_argument("--width", type=int, default=0)
    p_d.add_argument("--height", type=int, default=0)
    p_d.add_argument("--duration", type=float, default=4.0)
    p_d.add_argument("--fps", type=int, default=30)
    p_d.add_argument("--motion", default="push-parallax", choices=["push-parallax", "pan-left", "orbit-subtle"])
    p_d.add_argument("--strength", type=float, default=26.0)

    p_c = sub.add_parser("cutout")
    p_c.add_argument("--input", required=True)
    p_c.add_argument("--out", required=True)
    p_c.add_argument("--model", default="u2netp")
    p_c.add_argument("--allow-download", action="store_true")

    p_tb = sub.add_parser("text-behind")
    p_tb.add_argument("--input", required=True)
    p_tb.add_argument("--out", required=True)
    p_tb.add_argument("--text", required=True)
    p_tb.add_argument("--color", default="#FACC15")
    p_tb.add_argument("--y-ratio", type=float, default=0.28)
    p_tb.add_argument("--font-scale", type=float, default=1.0)
    p_tb.add_argument("--model", default="u2netp")
    p_tb.add_argument("--allow-download", action="store_true")
    p_tb.add_argument("--max-sec", type=float, default=0.0)

    p_po = sub.add_parser("popout-split")
    p_po.add_argument("--top", required=True)
    p_po.add_argument("--speaker", required=True)
    p_po.add_argument("--out", required=True)
    p_po.add_argument("--seam-y", type=int, default=1220)
    p_po.add_argument("--pop-rise", type=int, default=155)
    p_po.add_argument("--model", default="u2netp")
    p_po.add_argument("--allow-download", action="store_true")
    p_po.add_argument("--max-sec", type=float, default=0.0)

    args = parser.parse_args()
    try:
        if args.cmd == "face-track":
            res = cmd_face_track(args)
        elif args.cmd == "depth-25d":
            res = cmd_depth_25d(args)
        elif args.cmd == "cutout":
            res = cmd_cutout(args)
        elif args.cmd == "popout-split":
            res = cmd_popout_split(args)
        else:
            res = cmd_text_behind(args)
        print(json.dumps(res, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
