"""Pure-Python 3D camera kinematics, optical lens math, and 180-degree continuity evaluator.

Works with zero third-party dependencies so agents can mathematically validate every
camera angle, lens focal length, 180-degree axis lock, NDC head framing, and body
clipping collision in milliseconds before launching headless WebGL rendering.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

DEG = math.pi / 180.0
FULL_FRAME_DIAGONAL_MM = 43.2666

POSE_HEIGHT_FACTORS = {
    "stand": 1.0,
    "sit": 0.72,
    "crouch": 0.65,
    "kneel": 0.60,
    "lie": 0.20,
}

ANCHOR_RATIOS = {
    "feet": 0.0,
    "knee": 0.28,
    "hip": 0.52,
    "waist": 0.58,
    "chest": 0.72,
    "shoulder": 0.80,
    "neck": 0.84,
    "eyes": 0.92,
    "head": 0.93,
}


def parse_resolution(spec: Dict[str, Any]) -> Tuple[int, int]:
    """Resolve output pixel dimensions from `resolution` or `ratio` + `shortSide`."""
    if "resolution" in spec and len(spec["resolution"]) == 2:
        return int(spec["resolution"][0]), int(spec["resolution"][1])
    ratio = str(spec.get("ratio", "9:16"))
    short = int(spec.get("shortSide", 768))
    parts = ratio.split(":")
    rw, rh = (float(parts[0]), float(parts[1])) if len(parts) == 2 else (9.0, 16.0)
    if rw <= rh:
        w = short
        h = int(round(short * (rh / rw) / 2.0) * 2)
    else:
        h = short
        w = int(round(short * (rw / rh) / 2.0) * 2)
    return w, h


def focal_to_vfov(focal_mm: float, width: int, height: int) -> float:
    """Convert 35mm-equivalent focal length (mm) to vertical field-of-view (degrees)."""
    aspect = width / float(height)
    sensor_h = FULL_FRAME_DIAGONAL_MM / math.sqrt(1.0 + aspect * aspect)
    return math.degrees(2.0 * math.atan(sensor_h / (2.0 * max(1.0, float(focal_mm)))))


def vfov_to_focal(vfov_deg: float, width: int, height: int) -> float:
    """Inverse of focal_to_vfov."""
    aspect = width / float(height)
    sensor_h = FULL_FRAME_DIAGONAL_MM / math.sqrt(1.0 + aspect * aspect)
    return sensor_h / (2.0 * math.tan(math.radians(vfov_deg) / 2.0))


def ease_value(u: float, mode: str = "inOut") -> float:
    u = max(0.0, min(1.0, u))
    if mode == "linear":
        return u
    if mode == "hold":
        return 0.0 if u < 1.0 else 1.0
    if mode == "in":
        return u * u * u
    if mode == "out":
        t = 1.0 - u
        return 1.0 - t * t * t
    # cubic inOut
    return 4 * u * u * u if u < 0.5 else 1.0 - ((-2 * u + 2) ** 3) / 2.0


def lerp(a: float, b: float, u: float) -> float:
    return a + (b - a) * u


def lerp3(a: List[float], b: List[float], u: float) -> List[float]:
    return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]


def is_animated_spec(spec: Dict[str, Any]) -> bool:
    """Detect whether the JSON uses animated timeline keys or static multi-camera shots."""
    if spec.get("duration") is not None:
        return True
    for s in spec.get("shots", []):
        if "t" in s or "keys" in s.get("camera", {}):
            return True
    return False


def _pos3(p: Any) -> List[float]:
    if not isinstance(p, (list, tuple)):
        return [0.0, 0.0, 0.0]
    if len(p) == 2:
        return [float(p[0]), 0.0, float(p[1])]
    return [float(p[0]), float(p[1]), float(p[2])]


def char_state_at(spec: Dict[str, Any], cid: str, t: float, shot: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Evaluate a character's 3D world position, yaw (deg), height, and pose."""
    chars = {c["id"]: c for c in spec.get("characters", [])}
    c = chars[cid]
    height = float(c.get("height", 1.65))
    pose = c.get("pose", "sit" if "keys" not in c else "stand")
    pos = _pos3(c.get("pos", [0, 0, 0]))
    yaw = float(c.get("yaw", 0.0))
    hidden = False

    if "keys" in c and c["keys"]:
        keys = c["keys"]
        k0 = keys[0]
        k1 = keys[-1]
        u = 0.0
        for i in range(len(keys)):
            if float(keys[i].get("t", 0.0)) <= t:
                k0 = keys[i]
                k1 = keys[min(i + 1, len(keys) - 1)]
        t0, t1 = float(k0.get("t", 0.0)), float(k1.get("t", 0.0))
        if t1 > t0:
            u = ease_value((t - t0) / (t1 - t0), k1.get("ease", "inOut"))
        p0 = _pos3(k0.get("pos", pos))
        p1 = _pos3(k1.get("pos", p0))
        pos = lerp3(p0, p1, u)
        pose = k0.get("pose", pose)
        if "face" in k0:
            target = k0["face"]
            if isinstance(target, str) and target in chars:
                tp = _pos3(chars[target].get("keys", [{}])[0].get("pos", chars[target].get("pos", [0, 0, 0])))
                yaw = math.degrees(math.atan2(tp[0] - pos[0], tp[2] - pos[2]))
            elif isinstance(target, (list, tuple)):
                tp = _pos3(target)
                yaw = math.degrees(math.atan2(tp[0] - pos[0], tp[2] - pos[2]))
        elif "yaw" in k0:
            y0 = float(k0["yaw"])
            y1 = float(k1.get("yaw", y0))
            yaw = lerp(y0, y1, u)

    if shot:
        ov = shot.get("charOverrides", {}).get(cid, {})
        if "pos" in ov:
            pos = _pos3(ov["pos"])
        if "yaw" in ov:
            yaw = float(ov["yaw"])
        if "pose" in ov:
            pose = ov["pose"]
        if ov.get("hidden"):
            hidden = True

    pf = POSE_HEIGHT_FACTORS.get(pose, 1.0)
    return {
        "id": cid,
        "name": c.get("name", cid),
        "pos": pos,
        "yaw": yaw,
        "height": height,
        "pose": pose,
        "poseFactor": pf,
        "hidden": hidden,
    }


def resolve_anchor(spec: Dict[str, Any], ref: Any, t: float, shot: Optional[Dict[str, Any]] = None) -> List[float]:
    """Resolve a 3D coordinate from [x,y,z], 'char_id:head', or a list of anchors (midpoint)."""
    if isinstance(ref, (list, tuple)):
        if len(ref) == 3 and all(isinstance(v, (int, float)) for v in ref):
            return [float(ref[0]), float(ref[1]), float(ref[2])]
        pts = [resolve_anchor(spec, item, t, shot) for item in ref]
        n = max(1, len(pts))
        return [sum(p[i] for p in pts) / n for i in range(3)]
    if isinstance(ref, str):
        cid, part = (ref.split(":", 1) + ["chest"])[:2]
        st = char_state_at(spec, cid, t, shot)
        # Seated rig head sits at ~1.20m regardless of raw stand height
        if st["pose"] == "sit" and part in ("head", "eyes"):
            y_off = 1.20 if part == "head" else 1.22
        else:
            ratio = ANCHOR_RATIOS.get(part, 0.72)
            y_off = st["height"] * st["poseFactor"] * ratio
        return [st["pos"][0], st["pos"][1] + y_off, st["pos"][2]]
    return [0.0, 1.1, 0.0]


def _eval_camera_key(spec: Dict[str, Any], key: Dict[str, Any], t: float, w: int, h: int, shot: Dict[str, Any]) -> Dict[str, Any]:
    look = resolve_anchor(spec, key.get("lookAt", [0.0, 1.0, 0.0]), t, shot)
    if "lookOffset" in key:
        lo = _pos3(key["lookOffset"])
        look = [look[i] + lo[i] for i in range(3)]

    if "sph" in key:
        sph = key["sph"]
        dist = float(sph.get("dist", 2.0))
        azim = float(sph.get("azim", 0.0))
        elev = float(sph.get("elev", 0.0))
        base_yaw = 0.0
        if sph.get("ref", "target") != "world" and isinstance(key.get("lookAt"), str):
            cid = key["lookAt"].split(":")[0]
            base_yaw = char_state_at(spec, cid, t, shot)["yaw"]
        ang = (base_yaw + azim) * DEG
        el = elev * DEG
        pos = [
            look[0] + dist * math.cos(el) * math.sin(ang),
            look[1] + dist * math.sin(el),
            look[2] + dist * math.cos(el) * math.cos(ang),
        ]
    else:
        raw_pos = key.get("pos", [0.0, 1.25, 2.5])
        if isinstance(raw_pos, str):
            pos = resolve_anchor(spec, raw_pos, t, shot)
        else:
            pos = _pos3(raw_pos)
            if "follow" in key:
                fst = char_state_at(spec, key["follow"], t, shot)
                pos = [fst["pos"][0] + pos[0], fst["pos"][1] + pos[1], fst["pos"][2] + pos[2]]

    if "posOffset" in key:
        po = _pos3(key["posOffset"])
        pos = [pos[i] + po[i] for i in range(3)]

    if "vfov" in key or "fov" in key:
        vfov = float(key.get("vfov", key.get("fov")))
        focal = vfov_to_focal(vfov, w, h)
    else:
        focal = float(key.get("focal", 50.0))
        vfov = focal_to_vfov(focal, w, h)

    return {
        "pos": pos,
        "lookAt": look,
        "focal": focal,
        "vfov": vfov,
        "roll": float(key.get("roll", 0.0)),
    }


def eval_shot_camera(spec: Dict[str, Any], shot: Dict[str, Any], t: float = 0.0) -> Dict[str, Any]:
    """Evaluate camera state for either a static shot or a keyframed animated shot at time t."""
    w, h = parse_resolution(spec)
    cam = shot["camera"]
    if "keys" not in cam or not cam["keys"]:
        return _eval_camera_key(spec, cam, t, w, h, shot)

    keys = cam["keys"]
    t_start, t_end = float(shot.get("t", [0.0, 1.0])[0]), float(shot.get("t", [0.0, 1.0])[1])
    span = max(1e-5, t_end - t_start)

    def key_time(idx: int, k: Dict[str, Any]) -> float:
        if "t" in k:
            return float(k["t"])
        if "u" in k:
            return t_start + float(k["u"]) * span
        return t_start + (idx / max(1, len(keys) - 1)) * span

    if len(keys) == 1:
        return _eval_camera_key(spec, keys[0], t, w, h, shot)

    idx0 = 0
    for i, k in enumerate(keys):
        if key_time(i, k) <= t:
            idx0 = i
    idx1 = min(idx0 + 1, len(keys) - 1)
    if idx0 == idx1:
        return _eval_camera_key(spec, keys[idx0], t, w, h, shot)

    k0, k1 = keys[idx0], keys[idx1]
    tk0, tk1 = key_time(idx0, k0), key_time(idx1, k1)
    u = ease_value((t - tk0) / max(1e-5, tk1 - tk0), k1.get("ease", cam.get("ease", "inOut")))

    # Merge omitted properties from k0 into k1 so partial end-keys work cleanly
    k1_full = dict(k0)
    k1_full.update(k1)
    if "sph" in k0 and "sph" in k1:
        sph_m = dict(k0["sph"])
        sph_m.update(k1["sph"])
        k1_full["sph"] = sph_m

    c0 = _eval_camera_key(spec, k0, t, w, h, shot)
    c1 = _eval_camera_key(spec, k1_full, t, w, h, shot)

    if "sph" in k0 and "sph" in k1_full:
        # True spherical interpolation for smooth orbits/dolly arcs
        s0, s1 = k0["sph"], k1_full["sph"]
        base_yaw = 0.0
        if s0.get("ref", "target") != "world" and isinstance(k0.get("lookAt"), str):
            base_yaw = char_state_at(spec, k0["lookAt"].split(":")[0], t, shot)["yaw"]
        interp_key = dict(k0)
        interp_key["lookAt"] = lerp3(c0["lookAt"], c1["lookAt"], u)
        interp_key.pop("lookOffset", None)
        interp_key["sph"] = {
            "dist": lerp(float(s0.get("dist", 2.0)), float(s1.get("dist", 2.0)), u),
            "azim": base_yaw + lerp(float(s0.get("azim", 0.0)), float(s1.get("azim", 0.0)), u),
            "elev": lerp(float(s0.get("elev", 0.0)), float(s1.get("elev", 0.0)), u),
            "ref": "world",
        }
        interp_key["focal"] = lerp(c0["focal"], c1["focal"], u)
        interp_key["roll"] = lerp(c0["roll"], c1["roll"], u)
        return _eval_camera_key(spec, interp_key, t, w, h, shot)

    vfov = lerp(c0["vfov"], c1["vfov"], u)
    return {
        "pos": lerp3(c0["pos"], c1["pos"], u),
        "lookAt": lerp3(c0["lookAt"], c1["lookAt"], u),
        "focal": vfov_to_focal(vfov, w, h),
        "vfov": vfov,
        "roll": lerp(c0["roll"], c1["roll"], u),
    }


def project_point(cam: Dict[str, Any], aspect: float, pt: List[float]) -> Dict[str, float]:
    """Project a 3D world point into normalized device coordinates (-1..+1)."""
    pos, look = cam["pos"], cam["lookAt"]
    fx, fy, fz = look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]
    flen = math.sqrt(fx * fx + fy * fy + fz * fz) or 1.0
    fx, fy, fz = fx / flen, fy / flen, fz / flen

    # Right = normalize(forward x [0,1,0])
    rx, ry, rz = -fz, 0.0, fx
    rlen = math.sqrt(rx * rx + rz * rz) or 1.0
    rx, ry, rz = rx / rlen, 0.0, rz / rlen

    # True Up = right x forward
    ux = ry * fz - rz * fy
    uy = rz * fx - rx * fz
    uz = rx * fy - ry * fx

    dx, dy, dz = pt[0] - pos[0], pt[1] - pos[1], pt[2] - pos[2]
    depth = dx * fx + dy * fy + dz * fz
    dist = math.sqrt(dx * dx + dy * dy + dz * dz)
    if depth <= 1e-4:
        return {"x": float("inf"), "y": float("inf"), "depth": depth, "dist": dist}

    tan_y = math.tan(math.radians(cam["vfov"]) / 2.0)
    tan_x = tan_y * aspect
    ndc_x = (dx * rx + dy * ry + dz * rz) / (depth * tan_x)
    ndc_y = (dx * ux + dy * uy + dz * uz) / (depth * tan_y)
    return {"x": ndc_x, "y": ndc_y, "depth": depth, "dist": dist}


def generate_continuity_report(spec: Dict[str, Any]) -> str:
    """Produce a structured mathematical framing, 180-degree axis, and collision report."""
    w, h = parse_resolution(spec)
    aspect = w / float(h)
    animated = is_animated_spec(spec)
    fps = float(spec.get("fps", 24))
    lines = [
        f"=== DIRECTOR 3D FOR AGENT CONTINUITY REPORT: {spec.get('id', 'scene')} "
        f"({w}x{h} | {'ANIMATED' if animated else 'STATIC BLOCKING'}) ==="
    ]

    for shot in spec.get("shots", []):
        if animated and "t" in shot:
            t0, t1 = float(shot["t"][0]), float(shot["t"][1])
            samples = [("START", t0), ("MID", (t0 + t1) / 2.0), ("END", max(t0, t1 - 1.0 / fps))]
            lines.append(f"\n[{shot['id']}] {shot.get('label', '')}  ({t0:.2f}s - {t1:.2f}s)")
        else:
            samples = [("FRAME", 0.0)]
            lines.append(f"\n[{shot['id']}] {shot.get('label', '')}")

        for tag, t in samples:
            cam = eval_shot_camera(spec, shot, t)
            p, l = cam["pos"], cam["lookAt"]
            axis_status = "+Z SIDE OK" if p[2] >= 0 else "-Z SIDE (CHECK 180° AXIS!)"
            lines.append(
                f"  {tag:5s} | lens={cam['focal']:.0f}mm (vFOV={cam['vfov']:.1f}°) | "
                f"cam=({p[0]:.2f}, {p[1]:.2f}, {p[2]:.2f}) -> look=({l[0]:.2f}, {l[1]:.2f}, {l[2]:.2f}) | {axis_status}"
            )
            for c in spec.get("characters", []):
                st = char_state_at(spec, c["id"], t, shot)
                if st["hidden"]:
                    lines.append(f"        - {st['name']}: [HIDDEN]")
                    continue
                head_pt = resolve_anchor(spec, f"{c['id']}:head", t, shot)
                proj = project_point(cam, aspect, head_pt)
                if proj["dist"] < 0.30:
                    lines.append(
                        f"        - {st['name']}: [WARN] CAMERA CLIPPING BODY (dist={proj['dist']:.2f}m)"
                    )
                elif proj["depth"] <= 0.05:
                    lines.append(f"        - {st['name']}: BEHIND CAMERA (dist={proj['dist']:.2f}m)")
                else:
                    inside = abs(proj["x"]) <= 1.0 and abs(proj["y"]) <= 1.0
                    side = "LEFT" if proj["x"] < -0.15 else ("RIGHT" if proj["x"] > 0.15 else "CENTER")
                    flag = f"IN-FRAME ({side})" if inside else "EDGE/OUT"
                    lines.append(
                        f"        - {st['name']}: {flag:16s} | head_ndc=({proj['x']:+.2f}, {proj['y']:+.2f}) | dist={proj['dist']:.2f}m"
                    )
    return "\n".join(lines)
