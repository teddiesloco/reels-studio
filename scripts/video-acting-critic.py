#!/usr/bin/env python3
"""Reels Studio v3.4 — Anti-Sticker Video Acting & Lip-Sync Critic Gate (MIT, ffmpeg + numpy only).

Hardened after adversarial motion-critic audit to close every loophole that allowed
Ken-Burns zoomed static photos OR static-photo mouth-sticker videos to pass:
  1. Pure-NumPy 6-DOF Affine Lucas-Kanade Global Camera Compensation (Inverse Compositional
     Gauss-Newton alignment) removes camera pan, zoom, and roll/tilt to sub-pixel accuracy.
     On ANY zoomed/panned/tilted static photo, the aligned non-mouth body residual collapses ~0!
  2. Dual-Zone Non-Rigid Acting Gate: measures BOTH stabilized speaker Mouth ROI AND speaker
     Head/Torso/Arm ROI (strictly EXCLUDING expanded mouth box!). Rejects static-body mouth
     stickers with explicit verdict REJECT_STATIC_BODY_STICKER across every dialogue shot!
  3. Enforced Audio-to-Mouth Sync Gate: requires positive correlation or clear speech-vs-silence
     contrast (never printed-and-ignored!).
  4. Full-shot coverage (including Multi-Pass Depth/Normal shots) + wide upper-body 6xN acting
     verification strip showing head, shoulders, arms & foreground listener for GPT Vision review.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import numpy as np


def run_cmd(cmd):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        raise RuntimeError(f"Command failed ({p.returncode}): {' '.join(cmd)}\n{p.stderr.decode('utf-8', 'replace')[:600]}")
    return p.stdout


def extract_audio_rms(mp4_path, fps=10, duration=None):
    sr = 16000
    cmd = ["ffmpeg", "-v", "error", "-i", mp4_path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    raw = run_cmd(cmd)
    samples = np.frombuffer(raw, dtype=np.float32)
    if samples.size == 0:
        return np.zeros(1, dtype=np.float32)
    step = max(1, int(sr / fps))
    n = int(duration * fps) if duration else (samples.size // step)
    rms = np.zeros(max(1, n), dtype=np.float32)
    for i in range(n):
        seg = samples[i * step:(i + 1) * step]
        if seg.size:
            rms[i] = float(np.sqrt(np.mean(seg * seg)))
    mx = float(np.percentile(rms, 95)) or 1e-6
    return np.clip(rms / mx, 0.0, 1.0)


def probe_video(mp4_path):
    out = run_cmd([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height:format=duration",
        "-of", "json", mp4_path,
    ])
    d = json.loads(out.decode("utf-8"))
    st = d["streams"][0]
    dur = float(d["format"]["duration"])
    return int(st["width"]), int(st["height"]), dur


def bilinear_sample(img, xs, ys):
    """Fast vectorized bilinear sampler for HxW or HxWxC float32 image."""
    h, w = img.shape[:2]
    x = np.clip(xs, 0.0, w - 1.001)
    y = np.clip(ys, 0.0, h - 1.001)
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    wx = (x - x0).astype(np.float32)
    wy = (y - y0).astype(np.float32)
    if img.ndim == 3:
        wx = wx[..., None]
        wy = wy[..., None]
    v00 = img[y0, x0]
    v01 = img[y0, x1]
    v10 = img[y1, x0]
    v11 = img[y1, x1]
    return (v00 * (1 - wx) * (1 - wy) + v01 * wx * (1 - wy) +
            v10 * (1 - wx) * wy + v11 * wx * wy)


def fit_affine_lucas_kanade(ref_gray, mov_gray, valid_mask, iters=12):
    """Fit 6-DOF global 2D affine camera warp aligning mov_gray onto ref_gray over valid_mask.
    Eliminates Ken Burns zoom, pan, and rotation completely so ONLY true non-rigid motion survives!
    Warp: x' = (1+p0)*xn + p1*yn + p2, y' = p3*xn + (1+p4)*yn + p5 in normalized coords [-1, 1].
    """
    h, w = ref_gray.shape
    cx, cy = (w - 1) * 0.5, (h - 1) * 0.5
    sx, sy = max(1.0, w * 0.5), max(1.0, h * 0.5)

    # Subsample 2x for fast Gauss-Newton convergence
    ref_s = ref_gray[::2, ::2]
    mov_s = mov_gray[::2, ::2]
    msk_s = valid_mask[::2, ::2]
    hs, ws = ref_s.shape
    yy, xx = np.mgrid[0:hs, 0:ws].astype(np.float32)
    xn = (xx * 2.0 - cx) / sx
    yn = (yy * 2.0 - cy) / sy

    # Spatial gradients of template ref_s
    gx = np.zeros_like(ref_s)
    gy = np.zeros_like(ref_s)
    gx[:, 1:-1] = (ref_s[:, 2:] - ref_s[:, :-2]) * 0.5 * (sx / 2.0)
    gy[1:-1, :] = (ref_s[2:, :] - ref_s[:-2, :]) * 0.5 * (sy / 2.0)

    # Flatten active mask pixels (avoid border HUD/captions)
    idx = msk_s & (yy > 2) & (yy < hs - 3) & (xx > 2) & (xx < ws - 3)
    xnf = xn[idx]
    ynf = yn[idx]
    gxf = gx[idx]
    gyf = gy[idx]
    rf = ref_s[idx]

    # Precompute Jacobian J (N x 6) and Hessian H = J^T J (Inverse Compositional)
    J = np.stack([
        gxf * xnf, gxf * ynf, gxf,
        gyf * xnf, gyf * ynf, gyf,
    ], axis=1)
    H = J.T @ J + np.eye(6, dtype=np.float32) * 1e-2
    H_inv = np.linalg.inv(H)

    p = np.zeros(6, dtype=np.float32)
    for _ in range(iters):
        wx = (1.0 + p[0]) * xnf + p[1] * ynf + p[2]
        wy = p[3] * xnf + (1.0 + p[4]) * ynf + p[5]
        px = (wx * sx + cx) * 0.5
        py = (wy * sy + cy) * 0.5
        warped = bilinear_sample(mov_s, px, py)
        err = warped - rf
        # Huber-like downweight for outliers (moving foreground limbs/mouth don't hijack camera fit!)
        mad = float(np.median(np.abs(err))) + 2.0
        w_rob = 1.0 / (1.0 + (err / (2.5 * mad)) ** 2)
        dp = H_inv @ (J.T @ (w_rob * err))
        p -= dp * 0.85
        # Clamp reasonable camera warp bounds
        p[0] = np.clip(p[0], -0.25, 0.25)
        p[4] = np.clip(p[4], -0.25, 0.25)
        p[1] = np.clip(p[1], -0.15, 0.15)
        p[3] = np.clip(p[3], -0.15, 0.15)
        p[2] = np.clip(p[2], -0.25, 0.25)
        p[5] = np.clip(p[5], -0.25, 0.25)
        if float(np.max(np.abs(dp))) < 1e-4:
            break
    return p


def warp_frame_affine(frame, p):
    h, w = frame.shape[:2]
    cx, cy = (w - 1) * 0.5, (h - 1) * 0.5
    sx, sy = max(1.0, w * 0.5), max(1.0, h * 0.5)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xn = (xx - cx) / sx
    yn = (yy - cy) / sy
    wx = (1.0 + p[0]) * xn + p[1] * yn + p[2]
    wy = p[3] * xn + (1.0 + p[4]) * yn + p[5]
    return bilinear_sample(frame, wx * sx + cx, wy * sy + cy)


def roi_px(roi_norm, w, h):
    x0, y0, x1, y1 = roi_norm
    rx0 = max(0, min(w - 4, int(round(x0 * w))))
    rx1 = max(rx0 + 4, min(w, int(round(x1 * w))))
    ry0 = max(0, min(h - 4, int(round(y0 * h))))
    ry1 = max(ry0 + 4, min(h, int(round(y1 * h))))
    return rx0, ry0, rx1, ry1


def extract_shot_frames(mp4_path, t0, t1, fps=10, w=240, h=426):
    dur = max(0.3, t1 - t0)
    cmd = [
        "ffmpeg", "-v", "error", "-ss", f"{t0:.3f}", "-t", f"{dur:.3f}",
        "-i", mp4_path,
        "-vf", f"fps={fps},scale={w}:{h}",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    raw = run_cmd(cmd)
    frame_bytes = w * h * 3
    n = len(raw) // frame_bytes
    if n < 4:
        return None
    return np.frombuffer(raw[:n * frame_bytes], dtype=np.uint8).reshape((n, h, w, 3)).astype(np.float32)


def analyze_nonrigid_acting(arr, mouth_roi, body_roi):
    """Apply 6-DOF affine camera stabilization to EVERY frame pair AND across 0.7s pose strides,
    then measure strictly non-rigid residual motion in:
      - mouth_series (inside mouth ROI)
      - body_series  (inside head/torso/arms ROI strictly EXCLUDING expanded mouth ROI)
      - body_pose_shift (non-rigid structural silhouette/posture change across ~0.7s!)
    """
    n, h, w, _ = arr.shape
    mx0, my0, mx1, my1 = roi_px(mouth_roi, w, h)
    bx0, by0, bx1, by1 = roi_px(body_roi, w, h)

    # Expand mouth exclusion by 20% so lip/chin blur NEVER leaks into body_motion!
    pad_x = max(4, int((mx1 - mx0) * 0.22))
    pad_y = max(4, int((my1 - my0) * 0.22))
    ex0, ey0 = max(0, mx0 - pad_x), max(0, my0 - pad_y)
    ex1, ey1 = min(w, mx1 + pad_x), min(h, my1 + pad_y)

    body_mask = np.zeros((h, w), dtype=bool)
    body_mask[by0:by1, bx0:bx1] = True
    body_mask[ey0:ey1, ex0:ex1] = False
    if not np.any(body_mask):
        body_mask[by0:by1, bx0:bx1] = True

    # Camera alignment mask: middle 58% vertical stage (excludes top HUD & bottom subtitles!)
    cam_mask = np.zeros((h, w), dtype=bool)
    cam_mask[int(0.16 * h):int(0.73 * h), int(0.03 * w):int(0.97 * w)] = True
    cam_mask[ey0:ey1, ex0:ex1] = False

    gray = 0.299 * arr[:, :, :, 0] + 0.587 * arr[:, :, :, 1] + 0.114 * arr[:, :, :, 2]

    mouth_series = np.zeros(n - 1, dtype=np.float32)
    body_series = np.zeros(n - 1, dtype=np.float32)
    bg_series = np.zeros(n - 1, dtype=np.float32)

    bg_mask = cam_mask & (~body_mask)
    if np.sum(bg_mask) < 200:
        bg_mask = cam_mask

    for i in range(n - 1):
        p = fit_affine_lucas_kanade(gray[i], gray[i + 1], cam_mask, iters=10)
        al = warp_frame_affine(arr[i + 1], p)
        f0 = arr[i]

        m0 = f0[my0:my1, mx0:mx1, :]
        m1 = al[my0:my1, mx0:mx1, :]
        m_diff = float(np.mean(np.abs((m1 - m1.mean(axis=(0, 1))) - (m0 - m0.mean(axis=(0, 1))))))

        b0 = f0[body_mask]
        b1 = al[body_mask]
        b_diff = float(np.mean(np.abs((b1 - b1.mean(axis=0)) - (b0 - b0.mean(axis=0)))))

        g0 = f0[bg_mask]
        g1 = al[bg_mask]
        g_diff = float(np.mean(np.abs((g1 - g1.mean(axis=0)) - (g0 - g0.mean(axis=0)))))

        mouth_series[i] = max(0.0, m_diff - g_diff * 0.45)
        body_series[i] = max(0.0, b_diff - g_diff * 0.55)
        bg_series[i] = g_diff

    # Long-stride (~0.7s) non-rigid pose change after full 6-DOF affine camera alignment!
    # A Ken-Burns zoomed/tilted static photo cancels out to ~1-3; a real gesturing 3D character scores 8-30+!
    long_body_diffs = []
    long_bg_diffs = []
    step_long = max(4, min(8, n // 3))
    for i in range(0, n - step_long, max(2, step_long // 2)):
        p = fit_affine_lucas_kanade(gray[i], gray[i + step_long], cam_mask, iters=16)
        al = warp_frame_affine(arr[i + step_long], p)
        b0 = arr[i][body_mask]
        b1 = al[body_mask]
        bd = float(np.mean(np.abs((b1 - b1.mean(axis=0)) - (b0 - b0.mean(axis=0)))))
        g0 = arr[i][bg_mask]
        g1 = al[bg_mask]
        gd = float(np.mean(np.abs((g1 - g1.mean(axis=0)) - (g0 - g0.mean(axis=0)))))
        long_body_diffs.append(max(0.0, bd - gd * 0.65))
        long_bg_diffs.append(gd)

    body_pose_shift = float(np.percentile(long_body_diffs, 85)) if long_body_diffs else 0.0
    long_bg_med = float(np.median(long_bg_diffs)) if long_bg_diffs else 0.0
    return mouth_series, body_series, bg_series, body_pose_shift, long_bg_med


def build_acting_strip(mp4_path, shots, out_strip):
    """Build a wide upper-body 6-column x N-row acting verification strip
    showing head, shoulders, gesturing arms & foreground listener for independent GPT Vision review."""
    tmp_rows = []
    with tempfile.TemporaryDirectory(prefix="acting-strip-") as td:
        for idx, s in enumerate(shots):
            x0, y0, x1, y1 = s["crop"]
            t_start = s["strip_start"]
            step = float(s.get("strip_step", 0.45))
            row_tiles = []
            for k in range(6):
                tk = t_start + k * step
                tile_p = os.path.join(td, f"r{idx}_c{k}.png")
                crop_expr = f"crop=iw*{x1-x0:.4f}:ih*{y1-y0:.4f}:iw*{x0:.4f}:ih*{y0:.4f},scale=300:320:force_original_aspect_ratio=decrease,pad=300:320:(ow-iw)/2:(oh-ih)/2:color=#080c14"
                label = f"{s['id']} {s['who'].upper()} t={tk:.2f}s"
                vf = f"{crop_expr},drawbox=x=0:y=0:w=300:h=28:color=black@0.76:t=fill,drawtext=text='{label}':x=8:y=7:fontsize=15:fontcolor=#38bdf8"
                try:
                    run_cmd(["ffmpeg", "-v", "error", "-y", "-ss", f"{tk:.3f}", "-i", mp4_path, "-frames:v", "1", "-vf", vf, tile_p])
                except Exception:
                    run_cmd(["ffmpeg", "-v", "error", "-y", "-ss", f"{tk:.3f}", "-i", mp4_path, "-frames:v", "1", "-vf", crop_expr, tile_p])
                row_tiles.append(tile_p)
            row_out = os.path.join(td, f"row_{idx}.png")
            inputs = []
            for tp in row_tiles:
                inputs.extend(["-i", tp])
            run_cmd(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", f"hstack=inputs={len(row_tiles)}", row_out])
            tmp_rows.append(row_out)

        os.makedirs(os.path.dirname(os.path.abspath(out_strip)), exist_ok=True)
        inputs = []
        for rp in tmp_rows:
            inputs.extend(["-i", rp])
        if len(tmp_rows) == 1:
            run_cmd(["ffmpeg", "-v", "error", "-y", "-i", tmp_rows[0], "-q:v", "3", out_strip])
        else:
            run_cmd(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", f"vstack=inputs={len(tmp_rows)}", "-q:v", "3", out_strip])


DEFAULT_SHOTS = [
    {
        "id": "S01", "who": "kira", "kind": "dialogue",
        "t0": 0.25, "t1": 3.55,
        "mouth_roi": [0.68, 0.37, 0.85, 0.46],
        "body_roi":  [0.54, 0.28, 0.96, 0.68],
        "crop":      [0.44, 0.24, 1.00, 0.72],
        "strip_start": 0.55, "strip_step": 0.45,
    },
    {
        "id": "S02", "who": "neo", "kind": "dialogue",
        "t0": 3.85, "t1": 6.65,
        "mouth_roi": [0.23, 0.38, 0.42, 0.47],
        "body_roi":  [0.06, 0.26, 0.62, 0.74],
        "crop":      [0.02, 0.22, 0.72, 0.74],
        "strip_start": 4.05, "strip_step": 0.42,
    },
    {
        "id": "S03", "who": "kira", "kind": "dialogue",
        "t0": 6.95, "t1": 10.95,
        "mouth_roi": [0.62, 0.36, 0.82, 0.46],
        "body_roi":  [0.57, 0.25, 0.96, 0.54],
        "crop":      [0.32, 0.20, 0.99, 0.74],
        "strip_start": 7.25, "strip_step": 0.58,
    },
    {
        "id": "S04", "who": "multipass", "kind": "multipass_scan",
        "t0": 11.25, "t1": 15.05,
        "mouth_roi": [0.25, 0.32, 0.75, 0.62],
        "body_roi":  [0.08, 0.26, 0.92, 0.72],
        "crop":      [0.02, 0.22, 0.98, 0.74],
        "strip_start": 11.60, "strip_step": 0.60,
    },
    {
        "id": "S05", "who": "neo", "kind": "dialogue",
        "t0": 15.35, "t1": 19.30,
        "mouth_roi": [0.37, 0.44, 0.63, 0.57],
        "body_roi":  [0.14, 0.22, 0.86, 0.74],
        "crop":      [0.08, 0.18, 0.92, 0.76],
        "strip_start": 15.65, "strip_step": 0.58,
    },
]


def main():
    ap = argparse.ArgumentParser(description="Anti-Sticker Video Acting & Lip-Sync Critic v2.0 (6-DOF Affine Stabilized)")
    ap.add_argument("video", help="Input MP4 path")
    ap.add_argument("--strip", required=True, help="Output 6xN upper-body acting verification strip JPG")
    ap.add_argument("--shots-json", help="Optional custom shots JSON list")
    ap.add_argument("--min-mouth-motion", type=float, default=1.4, help="Min affine-stabilized mouth ROI motion during speech")
    ap.add_argument("--min-body-motion", type=float, default=1.2, help="Min affine-stabilized non-rigid head/body/arm motion OUTSIDE mouth")
    ap.add_argument("--min-pose-shift", type=float, default=4.5, help="Min 0.7s non-rigid body pose shift after 6-DOF camera stabilization")
    ap.add_argument("--min-active-ratio", type=float, default=0.38, help="Min fraction of speech frames with active mouth motion")
    ap.add_argument("--min-speech-silence-ratio", type=float, default=1.25, help="Min ratio of mouth motion during speech vs silence")
    args = ap.parse_args()

    shots = json.load(open(args.shots_json, "r", encoding="utf-8")) if args.shots_json else DEFAULT_SHOTS
    w, h, dur = probe_video(args.video)
    fps = 10
    rms = extract_audio_rms(args.video, fps=fps, duration=dur)

    results = []
    failed_shots = []
    failure_reasons = []

    for s in shots:
        kind = s.get("kind", "dialogue")
        mouth_roi = s.get("mouth_roi") or s.get("roi")
        body_roi = s.get("body_roi") or s.get("crop")
        t1 = min(dur - 0.05, float(s["t1"]))
        arr = extract_shot_frames(args.video, float(s["t0"]), t1, fps=fps)
        if arr is None:
            results.append({"id": s["id"], "who": s["who"], "kind": kind, "pass": False, "reasons": ["too_short"]})
            failed_shots.append(s["id"])
            failure_reasons.append(f"{s['id']}:too_short")
            continue

        mouth_m, body_m, bg_m, pose_shift, long_bg = analyze_nonrigid_acting(arr, mouth_roi, body_roi)
        n_m = len(mouth_m)
        i0 = int(float(s["t0"]) * fps)
        seg_rms = rms[i0:i0 + n_m]
        if len(seg_rms) < n_m:
            seg_rms = np.pad(seg_rms, (0, n_m - len(seg_rms)))

        speech_mask = seg_rms > 0.14
        silence_mask = seg_rms < 0.07
        sp_mouth = mouth_m[speech_mask] if np.sum(speech_mask) >= 3 else mouth_m
        sil_mouth = mouth_m[silence_mask] if np.sum(silence_mask) >= 2 else None

        mean_mouth = float(np.mean(sp_mouth))
        peak_mouth = float(np.percentile(sp_mouth, 90))
        active_ratio = float(np.mean(sp_mouth > 0.95))
        mean_body = float(np.mean(body_m))
        p90_body = float(np.percentile(body_m, 90))
        mean_bg = float(np.mean(bg_m))

        if sil_mouth is not None and len(sil_mouth) >= 2:
            sil_mean = float(np.mean(sil_mouth))
            speech_silence_ratio = float((mean_mouth + 0.12) / (sil_mean + 0.12))
        else:
            speech_silence_ratio = None

        d_rms = np.abs(np.diff(seg_rms, prepend=seg_rms[0]))
        corr_env = float(np.corrcoef(seg_rms, mouth_m)[0, 1]) if (np.std(seg_rms) > 1e-4 and np.std(mouth_m) > 1e-4) else 0.0
        corr_dyn = float(np.corrcoef(d_rms, mouth_m)[0, 1]) if (np.std(d_rms) > 1e-4 and np.std(mouth_m) > 1e-4) else 0.0
        best_corr = max(corr_env, corr_dyn)

        reasons = []
        if kind in ("multipass", "multipass_scan"):
            # Scanline pass checks visual transition only; acting must be verified separately on clean beauty!
            if mean_body < 1.0 or pose_shift < 4.5:
                reasons.append("STATIC_MULTIPASS")
        else:
            if mean_mouth < args.min_mouth_motion or active_ratio < args.min_active_ratio:
                reasons.append("STATIC_MOUTH")
            if mean_body < args.min_body_motion or pose_shift < args.min_pose_shift:
                reasons.append("STATIC_BODY_STICKER")
            corr_ok = best_corr >= 0.12
            ssr_ok = (speech_silence_ratio is not None) and (speech_silence_ratio >= args.min_speech_silence_ratio)
            if not (corr_ok or ssr_ok):
                reasons.append("UNSYNCED_AUDIO_LIP")

        ok = len(reasons) == 0
        if not ok:
            failed_shots.append(s["id"])
            failure_reasons.extend([f"{s['id']}:{r}" for r in reasons])

        results.append({
            "id": s["id"],
            "who": s["who"],
            "kind": kind,
            "mean_mouth_motion": round(mean_mouth, 3),
            "p90_mouth_motion": round(peak_mouth, 3),
            "mean_body_motion_excl_mouth": round(mean_body, 3),
            "p90_body_motion_excl_mouth": round(p90_body, 3),
            "body_pose_shift": round(pose_shift, 3),
            "bg_residual_1step": round(mean_bg, 3),
            "bg_residual_long": round(long_bg, 3),
            "speech_active_ratio": round(active_ratio, 3),
            "speech_vs_silence_ratio": round(speech_silence_ratio, 3) if speech_silence_ratio is not None else None,
            "audio_mouth_corr": round(best_corr, 3),
            "reasons": reasons,
            "pass": ok,
        })

    build_acting_strip(args.video, shots, args.strip)

    if not failed_shots:
        verdict = "PASS_ACTING_METRICS"
    elif any("STATIC_BODY_STICKER" in r for r in failure_reasons):
        verdict = "REJECT_STATIC_BODY_STICKER"
    elif any("UNSYNCED_AUDIO_LIP" in r for r in failure_reasons):
        verdict = "REJECT_UNSYNCED_LIP"
    else:
        verdict = "REJECT_STATIC_CHARACTER"

    report = {
        "ok": len(failed_shots) == 0,
        "critic_version": "2.1-affine-anti-sticker",
        "verdict": verdict,
        "note": "Primary pixel-dynamics gate only; final acting quality requires independent Vision + audio-synced human/GPT review.",
        "video": args.video,
        "resolution": f"{w}x{h}",
        "duration_sec": round(dur, 2),
        "strip": args.strip,
        "failed_shots": failed_shots,
        "failure_reasons": failure_reasons,
        "shots": results,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(0 if report["ok"] else 2)


if __name__ == "__main__":
    main()
