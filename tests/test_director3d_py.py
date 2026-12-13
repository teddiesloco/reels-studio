"""Unit tests for embedded MIT director3d engine and v3.3 Deep Research optimizations."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from director3d.renderer import build_standalone_html, resolve_gl_launch
from director3d.storyboard_compiler import compile_storyboard
from director3d.timing import evaluate_clip_lines
from director3d.validator import audit_spec_structured

REPO_ROOT = Path(__file__).resolve().parent.parent
NOIR_SCENE = REPO_ROOT / "docs" / "director3d" / "examples" / "noir_diner_ots" / "scene.json"
SB_SAMPLE = REPO_ROOT / "docs" / "director3d" / "examples" / "storyboard_to_3d" / "storyboard.json"


def test_audit_spec_structured_passes_noir_ots():
    spec = json.loads(NOIR_SCENE.read_text(encoding="utf-8"))
    res = audit_spec_structured(spec)
    assert res["passed"] is True
    assert res["axis_swaps"] == []
    assert res["clipping_warnings"] == []
    assert res["shot_count"] == 6


def test_audit_spec_structured_detects_180_axis_swap():
    spec = json.loads(NOIR_SCENE.read_text(encoding="utf-8"))
    spec["shots"] = [
        {"id": "A1", "camera": {"pos": [0, 1.28, 2.8], "lookAt": [0, 1.0, 0], "focal": 28}},
        {"id": "A2", "camera": {"pos": [0, 1.28, -2.8], "lookAt": [0, 1.0, 0], "focal": 28}},
    ]
    res = audit_spec_structured(spec)
    assert res["passed"] is False
    assert len(res["axis_swaps"]) >= 1


def test_compile_preserves_human_locked_shots_and_actors():
    sb = json.loads(SB_SAMPLE.read_text(encoding="utf-8"))
    scene1 = compile_storyboard(sb)
    scene1["shots"][0]["locked"] = True
    scene1["shots"][0]["camera"]["keys"][0]["focal"] = 85
    scene1["characters"][0]["locked"] = True
    scene1["characters"][0]["height"] = 1.91

    scene2 = compile_storyboard(sb, existing_scene=scene1)
    assert scene2["lockedPreserved"] == {"shots": ["S01"], "characters": ["alex"]}
    assert scene2["shots"][0]["camera"]["keys"][0]["focal"] == 85
    assert scene2["characters"][0]["height"] == 1.91


def test_resolve_gl_launch_backends():
    mode_m, args_m, env_m = resolve_gl_launch("metal")
    assert mode_m == "metal"
    assert "--use-angle=metal" in args_m
    assert env_m == {}

    mode_l, args_l, env_l = resolve_gl_launch("llvmpipe")
    assert mode_l == "llvmpipe"
    assert "--use-angle=opengl" in args_l
    assert env_l.get("LIBGL_ALWAYS_SOFTWARE") == "1"

    mode_s, args_s, env_s = resolve_gl_launch("swiftshader")
    assert mode_s == "swiftshader"
    assert "--enable-unsafe-swiftshader" in args_s
    assert env_s == {}

    if sys.platform == "darwin":
        assert resolve_gl_launch("auto")[0] == "metal"


def test_standalone_html_includes_multipass_depth_and_normal():
    spec = json.loads(NOIR_SCENE.read_text(encoding="utf-8"))
    html = build_standalone_html(spec)
    assert "MeshDepthMaterial" in html
    assert "MeshNormalMaterial" in html
    assert "Pass: Beauty" in html


def test_vietnamese_dialogue_timing_overload_detection():
    res = evaluate_clip_lines(
        [("LeadA", "Anh đã kiểm tra toàn bộ camera tầng hầm từ đêm qua đến sáng nay chưa?")],
        duration=1,
    )
    assert any("OVERLOAD" in e for e in res["errors"])


def test_vietnamese_viseme_aligner_bilabial_and_diphthongs():
    import importlib.util

    mod_path = REPO_ROOT / "scripts" / "vietnamese-viseme-align.py"
    spec = importlib.util.spec_from_file_location("vi_viseme", str(mod_path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    units = mod.tokenize_phrase("Khoan đã Neo! Không đoán mò, khóa trục một trăm tám mươi độ.")
    by_word = {u["word"].lower(): u for u in units}
    assert by_word["khoan"]["vowels"] == ["oh", "aa"]
    assert by_word["neo"]["vowels"] == ["ee", "oh"]
    assert by_word["mò"]["onset"] == "m"
    assert by_word["trăm"]["coda"] == "m"
    assert by_word["khóa"]["vowels"] == ["oh", "aa"]


def test_anti_sticker_critic_affine_cancels_zoom_and_keeps_nonrigid_motion():
    import os
    import subprocess

    # Find a Python interpreter with numpy (supports Homebrew pytest + ~/.reels-studio/venv + python3)
    py_candidates = [
        sys.executable,
        os.path.expanduser("~/.reels-studio/venv/bin/python3"),
        "/usr/local/bin/python3",
        "/usr/bin/python3",
        "python3",
    ]
    py_with_np = None
    for cand in py_candidates:
        try:
            r = subprocess.run([cand, "-c", "import numpy"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if r.returncode == 0:
                py_with_np = cand
                break
        except Exception:
            continue
    assert py_with_np is not None, "No Python runtime with numpy found"

    code = r"""
import importlib.util, json, sys, numpy as np
spec = importlib.util.spec_from_file_location("acting_critic", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

h, w = 160, 96
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
base = (128.0 + 60.0 * np.sin(xx * 0.25) * np.cos(yy * 0.20) + 40.0 * np.cos((xx + yy) * 0.14)).astype(np.float32)
base_rgb = np.clip(np.stack([base, base * 0.9, base * 1.1], axis=-1), 0, 255)

frames = []
for k in range(10):
    zoom = 1.0 + k * 0.008
    tx = k * 0.4
    p_synth = np.array([zoom - 1.0, 0.0, tx / (w * 0.5), 0.0, zoom - 1.0, 0.0], dtype=np.float32)
    frames.append(mod.warp_frame_affine(base_rgb, p_synth))
arr = np.stack(frames, axis=0)
mouth_m, body_m, bg_m, pose_shift, _ = mod.analyze_nonrigid_acting(
    arr, mouth_roi=[0.40, 0.40, 0.60, 0.50], body_roi=[0.20, 0.25, 0.80, 0.70]
)
print(json.dumps({"mean_body": float(np.mean(body_m)), "pose_shift": float(pose_shift)}))
"""
    res = subprocess.run(
        [py_with_np, "-c", code, str(REPO_ROOT / "scripts" / "video-acting-critic.py")],
        capture_output=True, text=True, check=True,
    )
    out = json.loads(res.stdout.strip())
    assert out["mean_body"] < 1.0, f"6-DOF affine must cancel static Ken-Burns zoom, got {out}"
    assert out["pose_shift"] < 2.5, f"Static zoomed photo must have tiny pose_shift, got {out}"


def test_papercraft_capture_cal_lists_and_headless_gl(monkeypatch):
    import importlib.util

    cap_path = REPO_ROOT / "scripts" / "papercraft" / "scripts" / "capture.py"
    spec = importlib.util.spec_from_file_location("papercraft_capture", str(cap_path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    # Playwright Python serializes Python tuples as undefined in page.evaluate; CAL entries must be lists.
    assert isinstance(mod.CAL, list) and len(mod.CAL) == 8
    assert all(isinstance(rgb, list) and len(rgb) == 3 for rgb in mod.CAL)

    # Headless Linux (no DISPLAY) must select swiftshader instead of stalling on Mesa llvmpipe.
    monkeypatch.setattr(mod.sys, "platform", "linux")
    monkeypatch.setattr(mod, "_has_mesa_llvmpipe", lambda: True)
    monkeypatch.delenv("DISPLAY", raising=False)
    mode, args, env = mod._resolve_gl_launch("auto")
    assert mode == "swiftshader"
    assert "--enable-unsafe-swiftshader" in args
    assert env == {}
