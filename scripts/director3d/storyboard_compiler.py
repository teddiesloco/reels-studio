"""Storyboard-to-3D Scene Compiler (EN + VI + standard film terminology).

Compiles a lightweight director's shot list JSON (`size`, `angle`, `move`, `action`, `dialogue`)
into a full mathematically positioned Director 3D for Agent `scene.json` draft:
  - Auto-positions 1 actor (center), 2 actors (face-to-face or seated across table/booth),
    or 3+ actors (semicircle facing center), keeping ALL cameras on the +Z 180° side.
  - Maps shot sizes (EWS/WS/FS/MLS/MS/MCU/CU/ECU + Vietnamese terms) to real 35mm-equivalent
    focal lengths and exact camera distances for 9:16 or 16:9 aspect ratios.
  - Solves exact Over-the-Shoulder (OTS) framing geometry (places foreground shoulder near
    horizontal NDC ±0.8 while keeping hero comfortably inside ±0.6).
  - Translates camera moves (dolly push/pull, slow/fast, orbit 90/180/360, crane up/down,
    pan/tilt, truck left/right, whip pan, Hitchcock/Vertigo dolly zoom, follow/tracking,
    handheld shake) into camera & character keyframes.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

from .math_eval import DEG, focal_to_vfov

# (canonical_name, patterns, frame_height_m, focal_mm, look_part)
SHOT_SIZE_TABLE: List[Tuple[str, str, float, int, str]] = [
    ("ECU", r"\b(ecu|extreme\s+close[\s-]?up)\b|đặc\s*tả|cực\s*cận", 0.30, 100, "head"),
    ("CU", r"\b(cu|close[\s-]?up)\b|cận\s*cảnh|cận\s*mặt", 0.58, 75, "head"),
    ("MCU", r"\b(mcu|medium\s+close[\s-]?up)\b|trung\s*cận", 0.85, 50, "neck"),
    ("MLS", r"\b(mls|medium\s+long|medium\s+wide|cowboy)\b|trung\s*toàn", 1.85, 35, "chest"),
    ("MS", r"\b(ms|medium\s+shot|medium)\b|trung\s*cảnh", 1.25, 35, "chest"),
    ("FS", r"\b(fs|full\s+shot|wide\s+2[\s-]?shot|two[\s-]?shot)\b|toàn\s*thân|toàn\s*cảnh\s*2", 2.40, 28, "waist"),
    ("EWS", r"\b(ews|extreme\s+wide|establishing)\b|đại\s*toàn|viễn\s*cảnh", 10.0, 24, "waist"),
    ("WS", r"\b(ws|wide\s+shot|wide|long\s+shot)\b|toàn\s*cảnh", 5.50, 24, "waist"),
]

GROUP_SIZES = {"EWS", "WS", "FS", "MLS"}
ACTOR_PALETTE = ["#d9564a", "#3d7fe8", "#2fa866", "#d9a226", "#985ce6", "#e67b2e", "#1ea39a", "#d95293"]


def _r3(x: float) -> float:
    return round(float(x), 3)


def _parse_aspect(ratio: str) -> float:
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)\s*$", str(ratio or "9:16"))
    return float(m.group(1)) / float(m.group(2)) if m else 9.0 / 16.0


def _match_size(text: str) -> Tuple[str, float, int, str]:
    low = text.lower()
    for code, pat, fh, focal, part in SHOT_SIZE_TABLE:
        if re.search(pat, low, re.I):
            return code, fh, focal, part
    return "MS", 1.25, 35, "chest"


def _dist_for_frame(frame_h: float, focal: float, aspect: float) -> float:
    vfov = focal_to_vfov(focal, int(round(1000 * aspect)), 1000)
    return (frame_h / 2.0) / math.tan(math.radians(vfov) / 2.0)


def _yaw_vec(yaw_deg: float) -> Tuple[float, float]:
    return math.sin(yaw_deg * DEG), math.cos(yaw_deg * DEG)


def _layout_cast(cast_ids: List[str], seated: bool = False) -> Dict[str, Tuple[float, float, float, Optional[str]]]:
    """Return {id: (x, z, yaw_deg, face_target_id)} keeping camera side on +Z."""
    n = len(cast_ids)
    out: Dict[str, Tuple[float, float, float, Optional[str]]] = {}
    if n == 1:
        out[cast_ids[0]] = (0.0, 0.0, 0.0, None)
    elif n == 2:
        sep = 0.90 if seated else 0.65
        z_pos = 0.14 if seated else 0.0
        a, b = cast_ids
        out[a] = (-sep, z_pos, 90.0, b)
        out[b] = (sep, z_pos, -90.0, a)
    else:
        radius = 1.45
        for i, cid in enumerate(cast_ids):
            theta = math.radians(-70.0 + 140.0 * i / (n - 1))
            x, z = radius * math.sin(theta), -radius * math.cos(theta)
            yaw = math.degrees(math.atan2(-x, -z))
            out[cid] = (x, z, yaw, None)
    return out


def compile_storyboard(
    storyboard: Dict[str, Any],
    segment_id: Optional[str] = None,
    characters_meta: Optional[Dict[str, Any]] = None,
    fps: int = 24,
    short_side: int = 480,
    existing_scene: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compile a high-level storyboard JSON segment into a runnable Director 3D for Agent scene spec."""
    segments = storyboard.get("segments") or []
    if not segments and "shots" in storyboard:
        seg = storyboard
    elif segment_id:
        seg = next((s for s in segments if str(s.get("id")) == str(segment_id)), None)
        if not seg:
            avail = ", ".join(str(s.get("id", "?")) for s in segments)
            raise ValueError(f"Segment '{segment_id}' not found. Available: {avail}")
    else:
        seg = segments[0]

    ratio = storyboard.get("ratio") or seg.get("ratio") or "9:16"
    aspect = _parse_aspect(ratio)
    shots_in = seg.get("shots") or []
    duration = float(seg.get("duration") or (shots_in[-1]["t"][1] if shots_in and "t" in shots_in[-1] else max(1, len(shots_in) * 3)))
    setting = str(seg.get("setting") or storyboard.get("setting") or "room").lower()
    seated = setting in ("table", "diner", "diner_booth", "cafe", "desk")

    # Optional character display names
    name_map: Dict[str, str] = {}
    if characters_meta:
        for c in characters_meta.get("characters", []):
            name_map[c["id"]] = c.get("name") or c["id"]

    cast: List[str] = []
    for raw_c in seg.get("cast") or []:
        cid = str(raw_c).split(".")[0]
        if cid not in cast:
            cast.append(cid)
    if not cast:
        cast = ["actor_a"]

    initial_layout = _layout_cast(cast, seated=seated)
    characters: List[Dict[str, Any]] = []
    char_keys: Dict[str, List[Dict[str, Any]]] = {}

    for idx, cid in enumerate(cast):
        x, z, yaw, face = initial_layout[cid]
        k0: Dict[str, Any] = {"t": 0, "pos": [_r3(x), 0.0, _r3(z)], "pose": "sit" if seated else "stand"}
        if face:
            k0["face"] = face
        else:
            k0["yaw"] = _r3(yaw)
        ch = {
            "id": cid,
            "name": name_map.get(cid, cid.replace("_", " ").title()),
            "rig": "articulated" if seated else "mannequin",
            "color": ACTOR_PALETTE[idx % len(ACTOR_PALETTE)],
            "height": 1.68 if idx % 2 == 0 else 1.76,
            "pose": "sit" if seated else "stand",
            "keys": [k0],
        }
        characters.append(ch)
        char_keys[cid] = ch["keys"]

    def other_actor(cid: str) -> Optional[str]:
        rest = [c for c in cast if c != cid]
        return rest[0] if rest else None

    def mentioned_actors(text: str) -> List[str]:
        low = text.lower()
        hits = []
        for cid in cast:
            for tok in (name_map.get(cid, ""), cid):
                if tok and tok.lower() in low:
                    hits.append((low.index(tok.lower()), cid))
                    break
        return [cid for _, cid in sorted(hits)]

    def cur_xz_yaw(cid: str) -> Tuple[float, float, float]:
        _, _, yaw, face = initial_layout[cid]
        p = char_keys[cid][-1]["pos"]
        x, z = float(p[0]), float(p[2])
        if face and face in char_keys:
            fp = char_keys[face][-1]["pos"]
            if abs(fp[0] - x) + abs(fp[2] - z) > 1e-5:
                yaw = math.degrees(math.atan2(fp[0] - x, fp[2] - z))
        return x, z, yaw

    shots_out: List[Dict[str, Any]] = []
    prev_subject: Optional[str] = None
    cur_t = 0.0

    for idx, sh in enumerate(shots_in):
        if "t" in sh and len(sh["t"]) == 2:
            t0, t1 = float(sh["t"][0]), float(sh["t"][1])
        else:
            dur = float(sh.get("duration", 3.0))
            t0, t1 = cur_t, cur_t + dur
        cur_t = t1

        size_t = str(sh.get("size") or "")
        angle_t = str(sh.get("angle") or "")
        move_t = str(sh.get("move") or "")
        action_t = str(sh.get("action") or "")
        all_t = " ".join((size_t, angle_t, move_t, action_t))
        low_all = all_t.lower()

        speakers = [d.get("who") for d in (sh.get("dialogue") or []) if d.get("who") in cast]
        size_code, frame_h, focal, part = _match_size(f"{size_t} {angle_t}")
        is_group = (size_code in GROUP_SIZES) or bool(re.search(r"\b(two[\s-]?shot|2[\s-]?shot|group|both)\b|hai\s*người|cả\s*hai", low_all))
        is_reverse = bool(re.search(r"\breverse\b|phản\s*đả|đảo\s*góc", low_all))

        if is_reverse and prev_subject and len(cast) == 2 and not speakers:
            subject = other_actor(prev_subject) or cast[0]
        else:
            subject = (speakers or mentioned_actors(action_t) or [cast[0]])[0]

        if is_group and len(cast) > 1:
            look: Any = [f"{c}:{part}" for c in cast]
            ref = "world"
        else:
            look = f"{subject}:{part}"
            ref = "target"

        is_ots = bool(re.search(r"\b(ots|over[\s-]?the[\s-]?shoulder|reverse)\b|qua\s*vai|phản\s*đả", low_all)) and len(cast) >= 2 and not is_group
        is_pov = bool(re.search(r"\b(pov|point\s+of\s+view|first[\s-]?person)\b|chủ\s*quan|góc\s*nhìn\s*thứ\s*nhất", low_all)) and len(cast) >= 2

        elev = 5.0 if is_group else 0.0
        if re.search(r"\b(bird|top[\s-]?down|overhead|god.?s\s+eye)\b|chim\s*bay|từ\s*đỉnh", low_all):
            elev = 68.0
        elif re.search(r"\bhigh\s*angle\b|góc\s*cao|nhìn\s*xuống", low_all):
            elev = 26.0
        elif re.search(r"\bextreme\s+low\b|cực\s*thấp", low_all):
            elev = -38.0
        elif re.search(r"\blow\s*angle\b|góc\s*thấp|hất\s*lên", low_all):
            elev = -16.0

        azim = 25.0
        if re.search(r"\b(back|behind|from\s+behind)\b|sau\s*lưng", low_all):
            azim = 165.0
        elif re.search(r"\b(profile|side\s+view|side\s+shot)\b|nghiêng\s*90|góc\s*ngang", low_all):
            azim = 90.0
        elif re.search(r"\b(3/4|three[\s-]?quarter)\b|góc\s*3/4", low_all):
            azim = 40.0
        elif re.search(r"\b(front|frontal|straight[\s-]?on|4th[\s-]?wall)\b|chính\s*diện", low_all):
            azim = 0.0

        roll = 12.0 if re.search(r"\b(dutch|tilted|canted)\b|nghiêng\s*khung", low_all) else 0.0

        def plus_z_sign(cid: str, az: float) -> int:
            if ref == "world":
                return 1
            _, zc, yw = cur_xz_yaw(cid)
            zp = zc + math.cos(math.radians(yw + az))
            zn = zc + math.cos(math.radians(yw - az))
            return 1 if zp >= zn - 1e-9 else -1

        cam: Dict[str, Any]
        if is_pov:
            viewer = other_actor(subject) or cast[0]
            ox, oz, _ = cur_xz_yaw(viewer)
            tx, tz, _ = cur_xz_yaw(subject)
            dd = math.hypot(tx - ox, tz - oz) or 1.0
            cam = {
                "pos": f"{viewer}:eyes",
                "posOffset": [_r3((tx - ox) / dd * 0.30), 0.0, _r3((tz - oz) / dd * 0.30)],
                "lookAt": f"{subject}:head",
                "focal": 35,
                "roll": roll,
            }
            tag_desc = "POV"
        elif is_ots:
            fg = other_actor(subject) or cast[0]
            sx, sz, syaw = cur_xz_yaw(fg)
            fx, fz = _yaw_vec(syaw)
            rx, rz = -fz, fx
            lat = (0.44 if seated else 0.32) * (1.0 if rz >= -1e-9 else -1.0)
            back = 0.80 if seated else 0.90
            cam_y = 1.28 if seated else 1.48
            off = [_r3(-fx * back + rx * lat), _r3(cam_y), _r3(-fz * back + rz * lat)]
            f_ots = 36 if seated else (50 if frame_h <= 0.95 else 35)
            # Compute lookOffset so foreground shoulder sits near ±0.82 NDC while hero stays inside ±0.55
            cx, cz = sx + off[0], sz + off[2]
            bx, bz, _ = cur_xz_yaw(subject)
            ang_fg = math.atan2(sx - cx, sz - cz)
            ang_hero = math.atan2(bx - cx, bz - cz)
            vf = focal_to_vfov(f_ots, int(round(1000 * aspect)), 1000)
            half_h = math.atan(math.tan(math.radians(vf) / 2.0) * aspect)
            sep = math.atan2(math.sin(ang_fg - ang_hero), math.cos(ang_fg - ang_hero))
            sgn = 1.0 if sep >= 0 else -1.0
            axis = ang_fg - sgn * math.atan(0.82 * math.tan(half_h))
            lim = math.atan(0.55 * math.tan(half_h))
            axis = ang_hero + max(-lim, min(lim, axis - ang_hero))
            db = math.hypot(bx - cx, bz - cz)
            look_off = [_r3(cx + math.sin(axis) * db - bx), -0.06, _r3(cz + math.cos(axis) * db - bz)]
            cam = {
                "pos": off,
                "follow": fg,
                "lookAt": f"{subject}:head",
                "lookOffset": look_off,
                "focal": f_ots,
                "roll": roll,
            }
            tag_desc = "OTS"
        else:
            dist = _dist_for_frame(frame_h, focal, aspect)
            if is_group and len(cast) > 1:
                xs = [cur_xz_yaw(c)[0] for c in cast]
                zs = [cur_xz_yaw(c)[1] for c in cast]
                spread = max(max(xs) - min(xs), max(zs) - min(zs)) + 1.05
                vf = focal_to_vfov(focal, int(round(1000 * aspect)), 1000)
                half_h = math.atan(math.tan(math.radians(vf) / 2.0) * aspect)
                dist = max(dist, (spread / 2.0) / math.tan(half_h))
            az = (0.0 if is_group and azim == 25.0 else azim) * (plus_z_sign(subject, azim) if ref == "target" else 1)
            cam = {
                "lookAt": look,
                "sph": {"dist": _r3(dist), "azim": _r3(az), "elev": _r3(elev), "ref": ref},
                "focal": focal,
                "roll": roll,
            }
            tag_desc = size_code

        # ---- Camera Motion Keyframes ----
        k0 = json.loads(json.dumps(cam))
        k1 = json.loads(json.dumps(cam))
        extra_keys: List[Dict[str, Any]] = []
        mv = move_t.lower()
        shake = 0.0
        ease = "inOut"

        is_slow = bool(re.search(r"\b(slow|gentle|subtle)\b|chậm|nhẹ", mv))
        is_fast = bool(re.search(r"\b(fast|rapid|crash|snap)\b|nhanh|gấp|đột\s*ngột", mv))
        speed = 0.75 if is_slow else (0.45 if is_fast else 0.62)
        if is_fast:
            ease = "in"

        def scale_dist(k: Dict[str, Any], factor: float) -> None:
            if "sph" in k:
                k["sph"]["dist"] = _r3(max(0.45, k["sph"]["dist"] * factor))
            elif isinstance(k.get("pos"), list):
                tx, tz, _ = cur_xz_yaw(subject)
                fol = cur_xz_yaw(k["follow"])[:2] if k.get("follow") else (0.0, 0.0)
                px, pz = k["pos"][0] + fol[0], k["pos"][2] + fol[1]
                k["posOffset"] = [_r3((tx - px) * (1.0 - factor)), 0.0, _r3((tz - pz) * (1.0 - factor))]

        if re.search(r"\b(vertigo|hitchcock|dolly\s*zoom|zolly)\b", mv):
            scale_dist(k1, 0.55)
            k1["focal"] = max(18, round(k0["focal"] * 0.55))
        elif re.search(r"\bzoom\s*in\b|phóng\s*to", mv):
            k1["focal"] = min(135, round(k0["focal"] / speed))
        elif re.search(r"\bzoom\s*out\b|thu\s*nhỏ", mv):
            k1["focal"] = max(18, round(k0["focal"] * speed))
        elif re.search(r"\b(push[\s-]?in|dolly\s*in|move\s*in|creep\s*in)\b|đẩy\s*máy|tiến\s*lại", mv):
            to_m = re.search(r"\bto\s+([a-z\s-]+)$", mv)
            factor = speed
            if to_m and "sph" in k1:
                _, fh2, _, part2 = _match_size(to_m.group(1))
                factor = _dist_for_frame(fh2, k0.get("focal", 35), aspect) / max(0.2, k0["sph"]["dist"])
                if not is_group:
                    k1["lookAt"] = f"{subject}:{part2}"
            scale_dist(k1, factor)
        elif re.search(r"\b(pull[\s-]?out|pull[\s-]?back|dolly\s*out)\b|kéo\s*máy|lùi\s*máy", mv):
            scale_dist(k1, 1.0 / speed)

        if re.search(r"\b(orbit|arc|circle)\b|xoay\s*vòng|đi\s*vòng", mv) and "sph" in k1:
            span = 360.0 if re.search(r"360|full", mv) else (180.0 if re.search(r"180|half", mv) else 90.0)
            ccw = -1.0 if re.search(r"\b(ccw|counter|left)\b|trái|ngược", mv) else 1.0
            k1["sph"]["azim"] = _r3(k0["sph"]["azim"] + span * ccw)

        if re.search(r"\b(pull[\s-]?up\s+departure|crane\s+pull[\s-]?back|rise\s+away)\b|kéo\s*cao\s*rời\s*đi", mv) and "sph" in k1:
            k1["sph"]["elev"] = _r3(max(k0["sph"]["elev"], 0.0) + 34.0)
            k1["sph"]["dist"] = _r3(k1["sph"]["dist"] * 1.65)
        elif re.search(r"\b(dive[\s-]?in|swoop[\s-]?down|crane\s+dive)\b|lao\s*xuống", mv) and "sph" in k1:
            k0["sph"]["elev"] = _r3(max(k0["sph"]["elev"], 0.0) + 36.0)
            k0["sph"]["dist"] = _r3(k0["sph"]["dist"] * 1.45)
            k1["sph"]["dist"] = _r3(max(0.65, k1["sph"]["dist"] * 0.72))
        elif re.search(r"\b(crane\s*up|boom\s*up|jib\s*up|rise)\b|nâng\s*máy", mv) and "sph" in k1:
            k1["sph"]["elev"] = _r3(max(k0["sph"]["elev"], 0.0) + 32.0)
            k1["sph"]["dist"] = _r3(k1["sph"]["dist"] * 1.18)
        elif re.search(r"\b(crane\s*down|boom\s*down|jib\s*down|descend)\b|hạ\s*máy", mv) and "sph" in k1:
            k0["sph"]["elev"] = _r3(k1["sph"]["elev"] + 32.0)

        lat_amt = 0.6 if is_slow else 1.2
        dir_sign = -1.0 if re.search(r"\bleft\b|trái", mv) else 1.0
        if re.search(r"\bwhip\s*pan\b|quét\s*gấp", mv):
            src = other_actor(subject)
            kw = json.loads(json.dumps(k0))
            kw["lookAt"] = f"{src}:head" if src else k0["lookAt"]
            kw["t"] = t0
            kl = json.loads(json.dumps(k0))
            kl["t"] = _r3(min(t1, t0 + 0.30))
            extra_keys = [kw, kl]
        elif re.search(r"\b(tilt\s*up)\b|lia\s*lên", mv):
            k0["lookOffset"] = [0.0, -0.9, 0.0]
        elif re.search(r"\b(tilt\s*down)\b|lia\s*xuống", mv):
            k0["lookOffset"] = [0.0, 0.9, 0.0]
        elif re.search(r"\bpan\b|lia\s*máy", mv):
            k0["lookOffset"] = [_r3(-dir_sign * lat_amt * 1.2), 0.0, 0.0]
        elif re.search(r"\b(truck|slide|lateral|reveal)\b|trượt\s*ngang|lộ\s*diện", mv):
            k0["posOffset"] = [_r3(-dir_sign * lat_amt), 0.0, 0.0]
            k0["lookOffset"] = [_r3(-dir_sign * lat_amt), 0.0, 0.0]

        if re.search(r"\b(follow|tracking|walk\s+with|leading\s+track|side\s+track|parallel\s+track|steadicam|gimbal)\b|theo\s*chân|theo\s*trước", mv) and not seated:
            x, z, yw = cur_xz_yaw(subject)
            dx, dz = _yaw_vec(yw)
            keys = char_keys[subject]
            last = keys[-1]
            keys.append({"t": t0, "pos": last["pos"]})
            keys.append({"t": t1, "pos": [_r3(last["pos"][0] + dx * 1.8), 0.0, _r3(last["pos"][2] + dz * 1.8)], "ease": "linear"})
            ease = "linear"
            if re.search(r"\b(steadicam|gimbal)\b", mv):
                shake = max(shake, 0.12)

        if re.search(r"\b(handheld|shaky|breathing)\b|cầm\s*tay|rung", low_all):
            shake = 0.3 if re.search(r"\b(subtle|light|gentle)\b|nhẹ", low_all) else 0.6

        if extra_keys:
            k1["u"] = 1.0
            keys_out = extra_keys + [k1]
        else:
            k0["u"], k1["u"] = 0.0, 1.0
            keys_out = [k0, k1] if k0 != {**k1, "u": 0.0} else [k0]

        label = " · ".join(x for x in (size_t or tag_desc, angle_t, move_t) if x).strip()
        shots_out.append({
            "id": sh.get("id") or f"Shot{idx + 1:02d}",
            "t": [t0, t1],
            "label": label,
            "camera": {"ease": ease, "shake": shake, "keys": keys_out},
        })
        prev_subject = subject

    # Build clean default architectural room matching setting
    objects: List[Dict[str, Any]] = [
        {"id": "back_wall", "type": "box", "size": [7.5, 3.0, 0.16], "position": [0, 0, -2.8 if not seated else -1.16], "color": "#545862" if not seated else "#301f14"},
    ]
    if seated:
        objects.extend([
            {"id": "rainy_window", "type": "window", "size": [1.38, 1.32], "position": [0, 0.90, -1.07], "rotY": 0},
            {"id": "table", "type": "diner_table", "size": [1.10, 0.74, 1.42], "position": [0, 0, -0.24], "color": "#54331e"},
            {"id": "bench_left", "type": "booth_bench", "size": [0.64, 0.94, 1.32], "position": [-1.00, 0, -0.28], "rotY": 0, "color": "#586043"},
            {"id": "bench_right", "type": "booth_bench", "size": [0.64, 0.94, 1.32], "position": [1.00, 0, -0.28], "rotY": 180, "color": "#586043"},
            {"id": "table_lamp", "type": "lamp", "position": [0, 0.74, -0.78]},
        ])

    locked_preserved = {"shots": [], "characters": []}
    if isinstance(existing_scene, dict):
        ex_chars = {str(c.get("id")): c for c in (existing_scene.get("characters") or []) if c.get("locked") is True}
        if ex_chars:
            for i, c in enumerate(characters):
                cid = str(c.get("id"))
                if cid in ex_chars:
                    characters[i] = json.loads(json.dumps(ex_chars[cid]))
                    locked_preserved["characters"].append(cid)
        ex_shots = {str(s.get("id")): s for s in (existing_scene.get("shots") or []) if s.get("locked") is True}
        if ex_shots:
            for i, s in enumerate(shots_out):
                sid = str(s.get("id"))
                if sid in ex_shots:
                    shots_out[i] = json.loads(json.dumps(ex_shots[sid]))
                    locked_preserved["shots"].append(sid)

    result = {
        "id": str(seg.get("id") or "compiled_scene"),
        "ratio": ratio,
        "shortSide": short_side,
        "fps": fps,
        "duration": duration,
        "overlay": {"enabled": True, "shotInfo": True, "names": True, "timeline": True},
        "scene": {
            "background": "#120d0a" if seated else "#232730",
            "lighting": "noir" if seated else "studio",
            "ground": {"enabled": True, "size": [18, 18], "color": "#261b13" if seated else "#5f646e", "grid": not seated},
            "objects": objects,
        },
        "characters": characters,
        "shots": shots_out,
    }
    if locked_preserved["shots"] or locked_preserved["characters"]:
        result["lockedPreserved"] = locked_preserved
    return result
