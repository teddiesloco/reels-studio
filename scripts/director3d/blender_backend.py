#!/usr/bin/env python3
"""Optional Blender Workbench headless rendering backend for Director 3D for Agent.

Uses the EXACT same `scene.json` format as the default Three.js renderer.
Converts Three.js right-handed Y-up coordinates (x, y, z) to Blender Z-up (x, -z, y).

Usage:
  blender -b -P director3d/blender_backend.py -- scene.json out.mp4 [--clean] [--fps 24]
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# Support running directly via `blender -b -P director3d/blender_backend.py -- ...`
REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from director3d.math_eval import char_state_at, eval_shot_camera, is_animated_spec, parse_resolution


def _parse_cli():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    clean = "--clean" in argv
    fps_override = None
    pos = []
    i = 0
    while i < len(argv):
        if argv[i] == "--clean":
            i += 1
        elif argv[i] == "--fps" and i + 1 < len(argv):
            fps_override = int(argv[i + 1])
            i += 2
        else:
            pos.append(argv[i])
            i += 1
    if len(pos) < 2:
        raise SystemExit("Usage: blender -b -P director3d/blender_backend.py -- scene.json out.mp4 [--clean] [--fps N]")
    return Path(pos[0]), Path(pos[1]), clean, fps_override


def _hex_rgba(hex_col: str, alpha: float = 1.0):
    h = (hex_col or "#8c929e").lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    rgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return (lin[0], lin[1], lin[2], alpha)


def render_with_blender(scene_path: Path, out_mp4: Path, clean: bool = False, fps_override: int | None = None):
    import bmesh
    import bpy
    from mathutils import Matrix, Quaternion, Vector

    spec = json.loads(scene_path.read_text(encoding="utf-8"))
    w, h = parse_resolution(spec)
    fps = int(fps_override or spec.get("fps", 24))
    animated = is_animated_spec(spec)
    duration = float(spec.get("duration") or (max(s["t"][1] for s in spec["shots"] if "t" in s) if animated else len(spec["shots"])))
    total_frames = max(1, int(round(duration * fps)))

    def to_bl(p):
        return Vector((p[0], -p[2], p[1]))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scn = bpy.context.scene
    scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage = w, h, 100
    scn.render.fps, scn.render.fps_base = fps, 1.0
    scn.frame_start, scn.frame_end = 1, total_frames
    scn.render.engine = "BLENDER_WORKBENCH"
    scn.display.shading.light = "STUDIO"
    scn.display.shading.color_type = "OBJECT"
    scn.display.shading.show_shadows = True
    scn.display.shading.show_object_outline = True
    scn.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("director3d_world")
    world.color = _hex_rgba((spec.get("scene") or {}).get("background", "#232730"))[:3]
    scn.world = world

    def add_mesh(name, bm, color, parent=None, smooth=False):
        if smooth:
            for f in bm.faces:
                f.smooth = True
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        scn.collection.objects.link(ob)
        ob.color = color
        if parent:
            ob.parent = parent
        return ob

    # Ground plane
    g = (spec.get("scene") or {}).get("ground")
    if g and g.get("enabled", True):
        gs = g.get("size") or [18, 18]
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, -0.01)) @ Matrix.Diagonal((gs[0], gs[1], 0.02, 1.0)))
        add_mesh("ground", bm, _hex_rgba(g.get("color", "#5f646e")))

    # Static architectural geometry
    for i, o in enumerate((spec.get("scene") or {}).get("objects") or []):
        sz = o.get("size") or [1, 1, 1]
        p = o.get("position") or [0, 0, 0]
        if len(p) == 2:
            p = [p[0], 0, p[1]]
        typ = o.get("type", "box")
        bm = bmesh.new()
        if typ == "cylinder":
            bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=sz[0] / 2.0, radius2=sz[0] / 2.0, depth=sz[1])
            c3 = [p[0], p[1] + sz[1] / 2.0, p[2]]
        elif typ == "sphere":
            bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=sz[0] / 2.0)
            c3 = [p[0], p[1] + sz[0] / 2.0, p[2]]
        else:
            d = sz[2] if len(sz) > 2 else sz[0]
            bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sz[0], d, sz[1], 1.0)))
            c3 = [p[0], p[1] + sz[1] / 2.0, p[2]]
        ob = add_mesh(o.get("id") or f"obj_{i}", bm, _hex_rgba(o.get("color", "#7b808a")))
        ob.location = to_bl(c3)
        ob.rotation_euler = (0, 0, math.radians(o.get("rotY", 0)))

    # Characters
    actors = []
    for c in spec.get("characters") or []:
        ch = float(c.get("height", 1.7))
        col = _hex_rgba(c.get("color") or c.get("coatColor") or "#3d7fe8")
        root = bpy.data.objects.new(f"char_{c['id']}", None)
        scn.collection.objects.link(root)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.20, radius2=0.20, depth=ch * 0.72)
        body = add_mesh(f"{c['id']}_body", bm, col, root, smooth=True)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.13)
        head = add_mesh(f"{c['id']}_head", bm, (min(1, col[0] + 0.25), min(1, col[1] + 0.25), min(1, col[2] + 0.25), 1.0), root, smooth=True)
        actors.append((c, root, body, head))

    cam_data = bpy.data.cameras.new("director3d_cam")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.clip_start, cam_data.clip_end = 0.05, 200.0
    cam = bpy.data.objects.new("director3d_cam", cam_data)
    scn.collection.objects.link(cam)
    scn.camera = cam
    cam.rotation_mode = "QUATERNION"

    def shot_for_t(t_val):
        for s in spec["shots"]:
            if "t" in s and s["t"][0] <= t_val < s["t"][1]:
                return s
        return spec["shots"][-1]

    prev_q = None
    for f in range(1, total_frames + 1):
        t = (f - 1) / float(fps)
        shot = shot_for_t(t)
        for c, root, body, head in actors:
            st = char_state_at(spec, c["id"], t, shot)
            pf, hh = st["poseFactor"], st["height"]
            root.location = to_bl(st["pos"])
            root.rotation_euler = (0, 0, math.radians(st["yaw"]))
            root.keyframe_insert("location", frame=f)
            root.keyframe_insert("rotation_euler", frame=f)
            body.location = (0, 0, hh * 0.42 * pf)
            body.scale = (1, 1, pf)
            head.location = (0, 0, hh * pf - 0.13)
            body.keyframe_insert("location", frame=f)
            body.keyframe_insert("scale", frame=f)
            head.keyframe_insert("location", frame=f)

        cs = eval_shot_camera(spec, shot, t)
        p_bl, l_bl = to_bl(cs["pos"]), to_bl(cs["lookAt"])
        q = (l_bl - p_bl).to_track_quat("-Z", "Y") @ Quaternion((0, 0, 1), math.radians(cs["roll"]))
        if prev_q is not None:
            q.make_compatible(prev_q)
        prev_q = q
        cam.location = p_bl
        cam.rotation_quaternion = q
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_quaternion", frame=f)
        cam_data.angle_y = math.radians(cs["vfov"])
        cam_data.keyframe_insert("lens", frame=f)

    scn.render.use_stamp = not clean
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    ff = shutil.which("ffmpeg")
    if ff:
        tmp = Path(tempfile.mkdtemp(prefix="director3d_bl_"))
        try:
            scn.render.image_settings.file_format = "PNG"
            scn.render.filepath = str(tmp / "f_####")
            bpy.ops.render.render(animation=True)
            subprocess.run(
                [ff, "-y", "-loglevel", "error", "-framerate", str(fps), "-start_number", "1",
                 "-i", str(tmp / "f_%04d.png"), "-c:v", "libx264", "-preset", "veryfast", "-crf", "24",
                 "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out_mp4.resolve())],
                check=True,
            )
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    else:
        scn.render.image_settings.file_format = "FFMPEG"
        scn.render.ffmpeg.format = "MPEG4"
        scn.render.ffmpeg.codec = "H264"
        scn.render.filepath = str(out_mp4.resolve())
        bpy.ops.render.render(animation=True)
    print(f"[director3d:blender] Rendered -> {out_mp4}")


if __name__ == "__main__":
    s_path, o_path, cl, fp = _parse_cli()
    render_with_blender(s_path, o_path, clean=cl, fps_override=fp)
