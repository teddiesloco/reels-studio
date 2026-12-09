"""Strict Schema, Timeline Integrity, and 180-Degree Axis-Break Validator for Director 3D for Agent."""

from __future__ import annotations

from typing import Any, Dict, List, Tuple

from .math_eval import (
    POSE_HEIGHT_FACTORS,
    char_state_at,
    eval_shot_camera,
    is_animated_spec,
    parse_resolution,
    project_point,
    resolve_anchor,
)


def validate_spec(spec: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    """Return (errors, warnings) for a Director 3D for Agent scene JSON specification."""
    errors: List[str] = []
    warnings: List[str] = []

    if not isinstance(spec, dict):
        return ["Top-level JSON must be an object."], []

    w, h = parse_resolution(spec)
    if not (64 <= w <= 4096 and 64 <= h <= 4096):
        errors.append(f"Resolution {w}x{h} out of safe bounds (64..4096).")

    fps = int(spec.get("fps", 24))
    if not (1 <= fps <= 60):
        errors.append(f"fps={fps} must be between 1 and 60.")

    animated = is_animated_spec(spec)
    duration = spec.get("duration")
    if animated and duration is not None:
        if float(duration) <= 0 or float(duration) > 600:
            errors.append(f"duration={duration} must be in (0, 600] seconds.")

    # Characters validation
    chars = spec.get("characters") or []
    char_ids = set()
    for i, c in enumerate(chars):
        cid = c.get("id")
        if not cid:
            errors.append(f"characters[{i}] missing required 'id'.")
            continue
        if cid in char_ids:
            errors.append(f"Duplicate character id '{cid}'.")
        char_ids.add(cid)
        pose = c.get("pose")
        if pose and pose not in POSE_HEIGHT_FACTORS:
            warnings.append(f"Character '{cid}' has unknown pose '{pose}'; defaulting height factor to 1.0.")

    def check_actor_ref(ref: Any, where: str) -> None:
        if isinstance(ref, str):
            cid = ref.split(":")[0]
            if cid not in char_ids:
                errors.append(f"{where} references unknown character '{cid}'.")
        elif isinstance(ref, list) and ref and isinstance(ref[0], str):
            for item in ref:
                check_actor_ref(item, where)

    for c in chars:
        for k in c.get("keys") or []:
            if isinstance(k.get("face"), str):
                check_actor_ref(k["face"], f"character '{c.get('id')}'.face")

    # Shots & timeline validation
    shots = spec.get("shots") or []
    if not shots:
        errors.append("shots[] cannot be empty.")
        return errors, warnings

    prev_end = None
    for i, s in enumerate(shots):
        sid = s.get("id", f"shot_{i + 1}")
        if animated and "t" in s:
            t = s["t"]
            if not (isinstance(t, list) and len(t) == 2 and t[1] > t[0]):
                errors.append(f"Shot '{sid}' has invalid time range t={t}.")
            else:
                if prev_end is not None:
                    if t[0] < prev_end - 1e-4:
                        warnings.append(f"Shot '{sid}' starts at {t[0]}s, overlapping previous end ({prev_end}s).")
                    elif t[0] > prev_end + 1e-4:
                        warnings.append(f"Gap between {prev_end}s and Shot '{sid}' ({t[0]}s).")
                prev_end = float(t[1])

        cam = s.get("camera")
        if not isinstance(cam, dict):
            errors.append(f"Shot '{sid}' missing 'camera' object.")
            continue

        cam_keys = cam.get("keys") if isinstance(cam.get("keys"), list) and cam.get("keys") else [cam]
        for j, k in enumerate(cam_keys):
            if "lookAt" in k:
                check_actor_ref(k["lookAt"], f"Shot '{sid}'.camera[{j}].lookAt")
            if isinstance(k.get("pos"), str):
                check_actor_ref(k["pos"], f"Shot '{sid}'.camera[{j}].pos")
            if k.get("follow"):
                check_actor_ref(k["follow"], f"Shot '{sid}'.camera[{j}].follow")

    if animated and duration is not None and prev_end is not None:
        if abs(prev_end - float(duration)) > 0.05:
            warnings.append(f"Last shot ends at {prev_end:.2f}s, differing from duration={float(duration):.2f}s.")

    # True 180-degree Screen-Left/Right Swap Auditor across consecutive shots (for 2-actor dialogues)
    if not errors and len(chars) == 2:
        c0, c1 = chars[0]["id"], chars[1]["id"]
        aspect = w / float(h)
        prev_order = None
        prev_sid = None
        for s in shots:
            sid = s.get("id", "?")
            t_mid = ((s["t"][0] + s["t"][1]) / 2.0) if (animated and "t" in s) else 0.0
            st0 = char_state_at(spec, c0, t_mid, s)
            st1 = char_state_at(spec, c1, t_mid, s)
            if st0["hidden"] or st1["hidden"]:
                continue
            cam = eval_shot_camera(spec, s, t_mid)
            p0 = project_point(cam, aspect, resolve_anchor(spec, f"{c0}:head", t_mid, s))
            p1 = project_point(cam, aspect, resolve_anchor(spec, f"{c1}:head", t_mid, s))
            if p0["depth"] > 0.1 and p1["depth"] > 0.1 and abs(p0["x"] - p1["x"]) > 0.15:
                order = p0["x"] < p1["x"]
                if prev_order is not None and order != prev_order:
                    warnings.append(
                        f"[180° AXIS SWAP] Between '{prev_sid}' and '{sid}', "
                        f"'{chars[0]['name']}' and '{chars[1]['name']}' flipped screen left/right!"
                    )
                prev_order = order
                prev_sid = sid

    return errors, warnings


def audit_spec_structured(spec: Dict[str, Any]) -> Dict[str, Any]:
    """Structured JSON audit combining schema, 180-deg axis swaps, camera clipping, and human-locked elements."""
    from .math_eval import generate_continuity_report

    errors, warnings = validate_spec(spec)
    w, h = parse_resolution(spec)
    animated = is_animated_spec(spec)
    report_text = generate_continuity_report(spec) if not errors else ""
    axis_swaps = [w_msg for w_msg in warnings if "[180° AXIS SWAP]" in w_msg]
    clipping_warnings = [ln.strip() for ln in report_text.splitlines() if "CAMERA CLIPPING BODY" in ln]
    locked_shots = [str(s.get("id")) for s in (spec.get("shots") or []) if s.get("locked") is True]
    locked_characters = [str(c.get("id")) for c in (spec.get("characters") or []) if c.get("locked") is True]
    return {
        "scene_id": str(spec.get("id", "scene")),
        "resolution": [w, h],
        "animated": animated,
        "shot_count": len(spec.get("shots") or []),
        "character_count": len(spec.get("characters") or []),
        "locked_shots": locked_shots,
        "locked_characters": locked_characters,
        "errors": errors,
        "warnings": warnings,
        "axis_swaps": axis_swaps,
        "clipping_warnings": clipping_warnings,
        "passed": len(errors) == 0 and len(axis_swaps) == 0 and len(clipping_warnings) == 0,
        "report_text": report_text,
    }
