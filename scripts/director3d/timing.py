"""Multilingual Dialogue Timing Calculator & Storyboard Prompt Auditor.

Pure Python standard library (zero external dependencies). Supports:
  1) Inline speech / clip check:
       director3d timing --duration 10 "LeadA: Did you check the door?" "LeadB: Nobody left..."
  2) Episode storyboard audit (shots/E01.md):
       director3d timing shots/E01.md --max-duration 15 --min-duration 4
  3) Episode script pacing check (story/E01.md):
       director3d timing story/E01.md --seconds 60
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Empirical speech rates (fast floor, slow ceiling)
EN_FAST_WPS = 2.6
EN_SLOW_WPS = 2.2
VI_FAST_SPS = 3.4
VI_SLOW_SPS = 2.8
CJK_FAST_CPS = 3.5
CJK_SLOW_CPS = 2.8

RECITAL_EN_WPS = 1.6
RECITAL_VI_SPS = 2.1
RECITAL_CJK_CPS = 2.0

PAUSE_SEC = (0.3, 0.6)
TURN_GAP_SEC = (0.3, 0.6)
SETTLE_SEC = 0.5

PAUSE_RE = re.compile(r"(…+|\.{3,}|—+|-{2,})")
VI_DIACRITICS_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]",
    re.I,
)
LATIN_WORD_RE = re.compile(r"[^\W\d_]+(?:['’-][^\W\d_]+)*", re.UNICODE)

# Hazardous / non-rendering prompt phrases to flag in storyboard audits
HAZARD_PATTERNS: List[Tuple[str, str]] = [
    (r"\b(fade\s+to\s+black|fade\s+out|vignette\s+clos\w*)\b", "Avoid fade-to-black in video prompt (causes black halo artifacts; add fades in post)."),
    (r"\b(8k|ue5|unreal\s+engine|masterpiece|raw\s+photo)\b", "Remove static image buzzwords (wastes video prompt attention budget)."),
    (r"\b(continuing\s+from\s+(the\s+)?(last|previous)|same\s+as\s+(above|before|previous))\b", "Video segments must be self-contained; explicitly restate starting posture/props."),
    (r"\b(no\s+distortion|no\s+extra\s+fingers|no\s+artifacts)\b", "Avoid generic negative quality boilerplate; state concrete positive visuals."),
    (r"\b(1/3|one[\s-]third|half\s+of\s+the\s+frame)\b", "Avoid fractional framing; use shot sizes + anatomical crop (e.g. chest-up MCU)."),
]


@dataclass
class SpeechStats:
    en_words: int = 0
    vi_syllables: int = 0
    cjk_chars: int = 0
    digits: int = 0
    pauses: int = 0

    def summary(self) -> str:
        parts: List[str] = []
        if self.en_words:
            parts.append(f"{self.en_words} en words")
        if self.vi_syllables:
            parts.append(f"{self.vi_syllables} vi syllables")
        if self.cjk_chars:
            parts.append(f"{self.cjk_chars} cjk chars")
        if self.digits:
            parts.append(f"{self.digits} digits")
        base = " + ".join(parts) if parts else "0 units"
        if self.pauses:
            base += f" ({self.pauses} pause)"
        return base


def count_speech_units(text: str) -> SpeechStats:
    """Count English words, Vietnamese syllables, CJK chars, digits, and pause markers."""
    if not text:
        return SpeechStats()

    cjk_chars = 0
    digits = 0
    for ch in text:
        cat = unicodedata.category(ch)
        if cat == "Lo":
            cjk_chars += 1
        elif cat == "Nd":
            digits += 1

    # Strip Lo characters and digits before tokenizing Latin words
    non_lo = "".join(" " if unicodedata.category(c) in ("Lo", "Nd") else c for c in text)
    words = LATIN_WORD_RE.findall(non_lo)
    is_vi_context = bool(VI_DIACRITICS_RE.search(text))

    en_words = 0
    vi_syllables = 0
    for w in words:
        if VI_DIACRITICS_RE.search(w) or is_vi_context:
            vi_syllables += 1
        else:
            en_words += 1

    pauses = len(PAUSE_RE.findall(text))
    return SpeechStats(
        en_words=en_words,
        vi_syllables=vi_syllables,
        cjk_chars=cjk_chars,
        digits=digits,
        pauses=pauses,
    )


def estimate_speech(text: str, mode: str = "normal") -> Tuple[SpeechStats, float, float]:
    """Return (SpeechStats, lower_seconds, upper_seconds)."""
    stats = count_speech_units(text)
    cjk_digits = stats.cjk_chars + stats.digits

    if mode == "slow":
        sec = (
            stats.en_words / RECITAL_EN_WPS
            + stats.vi_syllables / RECITAL_VI_SPS
            + cjk_digits / RECITAL_CJK_CPS
            + stats.pauses * PAUSE_SEC[1]
        )
        r = round(sec, 2)
        return stats, r, r

    low = (
        stats.en_words / EN_FAST_WPS
        + stats.vi_syllables / VI_FAST_SPS
        + cjk_digits / CJK_FAST_CPS
        + stats.pauses * PAUSE_SEC[0]
    )
    high = (
        stats.en_words / EN_SLOW_WPS
        + stats.vi_syllables / VI_SLOW_SPS
        + cjk_digits / CJK_SLOW_CPS
        + stats.pauses * PAUSE_SEC[1]
    )
    return stats, round(low, 2), round(high, 2)


def _split_speaker_line(raw: str) -> Tuple[Optional[str], str]:
    m = re.match(r"^\s*([^:：\"“”]{1,32})[:：]\s*(.+?)\s*$", raw)
    if m:
        speaker = m.group(1).strip()
        line = m.group(2).strip().strip('"\'“”')
        return speaker, line
    return None, raw.strip().strip('"\'“”')


def evaluate_clip_lines(
    lines: List[Tuple[Optional[str], str]],
    duration: Optional[int] = None,
    min_duration: Optional[int] = None,
    max_duration: Optional[int] = None,
    mode: str = "normal",
) -> Dict[str, Any]:
    """Compute timing totals and overload diagnostics for a clip's dialogue lines."""
    per_line: List[Dict[str, Any]] = []
    tot_low = 0.0
    tot_high = 0.0
    turns = 0
    prev_spk: Optional[str] = None

    for spk, txt in lines:
        stats, low, high = estimate_speech(txt, mode=mode)
        if spk and prev_spk and spk != prev_spk:
            turns += 1
        if spk:
            prev_spk = spk
        tot_low += low
        tot_high += high
        per_line.append(
            {
                "speaker": spk or "",
                "text": txt,
                "units": stats.summary(),
                "low_s": low,
                "high_s": high,
            }
        )

    speech_floor = round(tot_low + turns * TURN_GAP_SEC[0], 2)
    speech_ceil = round(tot_high + turns * TURN_GAP_SEC[1], 2)
    recommended_min = int(math.ceil(speech_floor + SETTLE_SEC)) if lines else 2

    errors: List[str] = []
    warnings: List[str] = []

    if duration is not None:
        if min_duration is not None and duration < min_duration:
            errors.append(f"Duration {duration}s < model min {min_duration}s.")
        if max_duration is not None and duration > max_duration:
            errors.append(f"Duration {duration}s > model max {max_duration}s.")
        if lines:
            if speech_floor + SETTLE_SEC > duration:
                errors.append(
                    f"OVERLOAD: speech floor {speech_floor}s (+0.5s settle = {round(speech_floor + SETTLE_SEC, 2)}s) exceeds {duration}s clip."
                )
            elif speech_ceil + 0.3 > duration:
                warnings.append(
                    f"TIGHT_LIPSYNC: slow speech ceiling {speech_ceil}s leaves little breathing room inside {duration}s."
                )
            line_cap = 2 if duration <= 8 else (4 if duration <= 15 else max(6, duration // 3))
            if len(lines) > line_cap:
                warnings.append(f"TOO_MANY_LINES: {len(lines)} lines inside {duration}s (recommended <= {line_cap}).")
            if duration >= 6 and (duration - speech_ceil) > max(4.5, duration * 0.65):
                warnings.append(
                    f"LONG_SILENCE: ~{round(duration - speech_ceil, 1)}s unspoken time — confirm explicit physical action fills every second."
                )

    return {
        "duration": duration,
        "line_count": len(lines),
        "speaker_turns": turns,
        "speech_floor_s": speech_floor,
        "speech_ceil_s": speech_ceil,
        "recommended_min_s": recommended_min,
        "lines": per_line,
        "errors": errors,
        "warnings": warnings,
    }


# ---------------- Storyboard Markdown Auditor (shots/E01.md) ----------------

SEG_HEAD_RE = re.compile(r"^##\s+(S\d+)(?:[^\n]*)$", re.M)
SHOT_LINE_RE = re.compile(
    r"^\s*(?:Shot|Beat|Canh|Cảnh)\s*(\d+)\s*[:：]\s*(\d+(?:\.\d+)?)\s*(?:s|sec|giay|giây)\s*[:：]?\s*(.*)$",
    re.I | re.M,
)
DECLARED_SHOTS_RE = re.compile(r"(?:following|composed\s+of|gom|gồm)\s+(\d+)\s*(?:shots?|beats?|canh|cảnh)", re.I)
QUOTED_SPEECH_RE = re.compile(r'"([^"\n]{2,})"|“([^”\n]{2,})”')
ALIAS_RE = re.compile(r"\{\{([^{}\n]+)\}\}")


def _extract_table_durations(top_text: str) -> Dict[str, int]:
    durs: Dict[str, int] = {}
    for line in top_text.splitlines():
        m = re.match(r"^\|\s*(S\d+)\s*\|\s*(\d+)\s*s?\s*\|", line.strip(), re.I)
        if m:
            durs[m.group(1).upper()] = int(m.group(2))
    return durs


def _extract_ref_map(top_text: str) -> Dict[str, List[str]]:
    refs: Dict[str, List[str]] = {}
    m = re.search(r"<!--\s*(?:Reference Map|Tham chieu|Tham chiếu)([\s\S]*?)-->", top_text, re.I)
    if not m:
        return refs
    cur_seg: Optional[str] = None
    for raw in m.group(1).splitlines():
        line = raw.strip()
        if not line:
            continue
        sm = re.match(r"^(S\d+)\b", line, re.I)
        if sm and "=" not in line:
            cur_seg = sm.group(1).upper()
            refs.setdefault(cur_seg, [])
        elif cur_seg and "=" in line:
            alias = line.split("=", 1)[0].strip().strip("<>")
            if alias:
                refs[cur_seg].append(alias)
    return refs


def _extract_dialogue_from_text(text: str) -> List[Tuple[Optional[str], str]]:
    out: List[Tuple[Optional[str], str]] = []
    for m in QUOTED_SPEECH_RE.finditer(text):
        quote = (m.group(1) or m.group(2) or "").strip()
        if not quote:
            continue
        prefix = text[max(0, m.start() - 160) : m.start()]
        aliases = ALIAS_RE.findall(prefix)
        speaker: Optional[str] = aliases[-1].strip() if aliases else None
        if not speaker:
            if re.search(r"\b(narrat\w*|voice[\s-]?over|vo)\b|thuyet\s*minh|thuyết\s*minh", prefix, re.I):
                speaker = "Narrator"
        out.append((speaker, quote))
    return out


def audit_storyboard_file(
    path: Path,
    min_duration: Optional[int] = None,
    max_duration: Optional[int] = None,
    mode: str = "normal",
) -> Dict[str, Any]:
    text = path.read_text(encoding="utf-8")
    matches = list(SEG_HEAD_RE.finditer(text))
    if not matches:
        raise ValueError(f"No '## S01' segment headings found in {path}")

    top_text = text[: matches[0].start()]
    table_durs = _extract_table_durations(top_text)
    ref_map = _extract_ref_map(top_text)

    segments_out: List[Dict[str, Any]] = []
    total_duration = 0
    total_errors = 0
    total_warnings = 0

    for i, m in enumerate(matches):
        seg_id = m.group(1).upper()
        body = text[m.end() : matches[i + 1].start() if i + 1 < len(matches) else len(text)].strip()
        # Trim any trailing non-segment section (like Cross-Episode End-State Handoff)
        next_h2 = re.search(r"^##\s+(?!S\d+\b)", body, re.M)
        if next_h2:
            body = body[: next_h2.start()].strip()

        shot_matches = list(SHOT_LINE_RE.finditer(body))
        shot_sum = sum(float(sm.group(2)) for sm in shot_matches)
        dur = table_durs.get(seg_id)
        if dur is None and shot_sum > 0:
            dur = int(round(shot_sum))
        if dur:
            total_duration += dur

        # Dialogue extraction across shots (or entire body if no shot lines)
        shot_reports: List[Dict[str, Any]] = []
        all_lines: List[Tuple[Optional[str], str]] = []
        extra_errors: List[str] = []
        extra_warnings: List[str] = []

        if shot_matches:
            for idx, sm in enumerate(shot_matches):
                s_num = int(sm.group(1))
                s_dur = float(sm.group(2))
                s_start = sm.start()
                s_end = shot_matches[idx + 1].start() if idx + 1 < len(shot_matches) else len(body)
                # Strip footer line from last shot slice
                s_slice = re.sub(r"\nAudio consists exclusively[\s\S]*$", "", body[s_start:s_end], flags=re.I)
                s_lines = _extract_dialogue_from_text(s_slice)
                all_lines.extend(s_lines)
                s_eval = evaluate_clip_lines(s_lines, duration=int(round(s_dur)), mode=mode)
                if len(s_lines) > 2:
                    extra_warnings.append(f"Shot {s_num}: {len(s_lines)} dialogue lines (recommended <= 2 per shot).")
                if s_lines and s_eval["speech_floor_s"] > s_dur:
                    extra_errors.append(
                        f"Shot {s_num}: speech floor {s_eval['speech_floor_s']}s exceeds shot duration {s_dur}s."
                    )
                shot_reports.append(
                    {
                        "shot": s_num,
                        "duration_s": s_dur,
                        "line_count": len(s_lines),
                        "speech_floor_s": s_eval["speech_floor_s"],
                        "speech_ceil_s": s_eval["speech_ceil_s"],
                    }
                )
        else:
            all_lines = _extract_dialogue_from_text(body)
            extra_warnings.append("No timed 'Shot N: Xs:' lines detected.")

        seg_eval = evaluate_clip_lines(
            all_lines,
            duration=dur,
            min_duration=min_duration,
            max_duration=max_duration,
            mode=mode,
        )

        # Check shot sum == segment duration
        if dur is not None and shot_matches and abs(shot_sum - dur) > 0.05:
            extra_errors.append(f"Shot durations sum to {shot_sum:g}s != segment duration {dur}s.")

        # Check declared shot count
        decl_m = DECLARED_SHOTS_RE.search(body)
        if decl_m and shot_matches and int(decl_m.group(1)) != len(shot_matches):
            extra_errors.append(
                f"Prompt declares {decl_m.group(1)} shots, but found {len(shot_matches)} timed shot lines."
            )

        # Check {{Alias}} binding coverage
        used_aliases = sorted(set(a.strip() for a in ALIAS_RE.findall(body) if not a.strip().startswith("<<")))
        if seg_id in ref_map:
            declared = set(ref_map[seg_id])
            missing = [a for a in used_aliases if a not in declared]
            if missing:
                extra_errors.append(f"Unbound {{{{Alias}}}} missing from Reference Map for {seg_id}: {', '.join(missing)}")

        # Check style header & exclusion footer
        if not re.search(r"^(?:Base Visual Style|Phong cach goc|Phong cách gốc)\s*[:：]", body, re.M):
            extra_warnings.append("Missing opening 'Base Visual Style:' verbatim line.")
        if not re.search(r"(?:no\s+background\s+music|khong\s+nhac\s+nen|không\s+nhạc\s+nền)", body, re.I):
            extra_warnings.append("Missing fixed BGM/subtitle exclusion footer.")
        if "<<" in body or ">>" in body:
            extra_errors.append("Unfilled '<<...>>' template placeholder remains inside prompt body.")

        # Check hazardous patterns (excluding the footer exclusion line)
        body_no_footer = re.sub(r"Audio consists exclusively.*$", "", body, flags=re.I | re.S)
        for pat, msg in HAZARD_PATTERNS:
            if re.search(pat, body_no_footer, re.I):
                extra_warnings.append(msg)

        seg_eval["id"] = seg_id
        seg_eval["shots"] = shot_reports
        seg_eval["aliases"] = used_aliases
        seg_eval["errors"].extend(extra_errors)
        seg_eval["warnings"].extend(extra_warnings)
        total_errors += len(seg_eval["errors"])
        total_warnings += len(seg_eval["warnings"])
        segments_out.append(seg_eval)

    return {
        "file": str(path),
        "kind": "storyboard",
        "segment_count": len(segments_out),
        "total_duration_s": total_duration,
        "error_count": total_errors,
        "warning_count": total_warnings,
        "segments": segments_out,
    }


# ---------------- Episode Script Pacing Auditor (story/E01.md) ----------------

SCRIPT_LINE_RE = re.compile(
    r"^(?![#Δ△\-\[\|])([^\n:：]{1,36}?)(?:\s*[（(]([^）)\n]{1,36})[）)])?\s*[:：]\s*(.+?)\s*$"
)


def audit_script_file(path: Path, target_seconds: Optional[float] = None, mode: str = "normal") -> Dict[str, Any]:
    text = path.read_text(encoding="utf-8")
    lines: List[Tuple[Optional[str], str]] = []
    scenes = 0

    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if re.match(r"^##\s*(?:Scene|Canh|Cảnh)\s*\d+", s, re.I):
            scenes += 1
            continue
        if re.match(r"^(?:Cast|Nhan vat|Nhân vật)\s*[:：]", s, re.I):
            continue
        m = SCRIPT_LINE_RE.match(s)
        if m:
            speaker = m.group(1).strip()
            spoken = m.group(3).strip().strip('"\'“”')
            if spoken:
                lines.append((speaker, spoken))

    ev = evaluate_clip_lines(lines, duration=None, mode=mode)
    warnings: List[str] = []
    if target_seconds:
        # Leave ~20-35% room for action beats & dramatic pauses
        if ev["speech_floor_s"] > target_seconds * 0.92:
            warnings.append(
                f"OVER_DENSE: dialogue alone needs >={ev['speech_floor_s']}s for a {target_seconds:g}s episode (leaves almost zero time for visual beats)."
            )
        elif ev["speech_ceil_s"] < target_seconds * 0.30 and lines:
            warnings.append(
                f"LIGHT_DIALOGUE: dialogue covers ~{ev['speech_ceil_s']}s of {target_seconds:g}s (fine for visual/silent storytelling; ensure physical action beats carry the rest)."
            )

    return {
        "file": str(path),
        "kind": "script",
        "scenes": scenes,
        "target_seconds": target_seconds,
        "line_count": ev["line_count"],
        "speaker_turns": ev["speaker_turns"],
        "speech_floor_s": ev["speech_floor_s"],
        "speech_ceil_s": ev["speech_ceil_s"],
        "warnings": warnings,
    }


def format_report_text(res: Dict[str, Any]) -> str:
    kind = res.get("kind")
    lines: List[str] = []

    if kind == "storyboard":
        lines.append("=" * 72)
        lines.append(
            f"DIRECTOR 3D STORYBOARD TIMING & QA AUDIT — {Path(res['file']).name}"
        )
        lines.append(
            f"Segments: {res['segment_count']} | Total Runtime: {res['total_duration_s']}s | "
            f"Errors: {res['error_count']} | Warnings: {res['warning_count']}"
        )
        lines.append("=" * 72)
        for seg in res["segments"]:
            status = "FAIL" if seg["errors"] else ("WARN" if seg["warnings"] else "PASS")
            lines.append(
                f"[{seg['id']}] {seg['duration']}s | {status} | "
                f"Lines: {seg['line_count']} (turns: {seg['speaker_turns']}) | "
                f"Speech: {seg['speech_floor_s']}–{seg['speech_ceil_s']}s (min rec: {seg['recommended_min_s']}s)"
            )
            for sh in seg["shots"]:
                lines.append(
                    f"   Shot {sh['shot']} ({sh['duration_s']:g}s): "
                    f"{sh['line_count']} line(s), speech {sh['speech_floor_s']}–{sh['speech_ceil_s']}s"
                )
            for e in seg["errors"]:
                lines.append(f"   [ERROR] {e}")
            for w in seg["warnings"]:
                lines.append(f"   [WARN]  {w}")
        return "\n".join(lines)

    if kind == "script":
        lines.append("=" * 72)
        lines.append(f"DIRECTOR 3D EPISODE SCRIPT PACING CHECK — {Path(res['file']).name}")
        lines.append("=" * 72)
        lines.append(
            f"Scenes: {res['scenes']} | Spoken Lines: {res['line_count']} (turns: {res['speaker_turns']})"
        )
        lines.append(
            f"Estimated Spoken Runtime: {res['speech_floor_s']}s – {res['speech_ceil_s']}s"
            + (f" (Target Episode: {res['target_seconds']:g}s)" if res["target_seconds"] else "")
        )
        for w in res["warnings"]:
            lines.append(f"[WARN] {w}")
        if not res["warnings"]:
            lines.append("[OK] Dialogue density sits within a healthy visual + spoken pacing window.")
        return "\n".join(lines)

    # Inline clip evaluation
    lines.append("=" * 72)
    lines.append("DIRECTOR 3D DIALOGUE TIMING CHECK")
    lines.append("=" * 72)
    for item in res["lines"]:
        prefix = f"{item['speaker']}: " if item["speaker"] else ""
        lines.append(f"  - {prefix}\"{item['text']}\"  [{item['units']} -> {item['low_s']}–{item['high_s']}s]")
    lines.append(
        f"Total Speech (+ {res['speaker_turns']} speaker turns): "
        f"{res['speech_floor_s']}s – {res['speech_ceil_s']}s | "
        f"Recommended Min Clip (+0.5s settle): {res['recommended_min_s']}s"
    )
    for e in res["errors"]:
        lines.append(f"[ERROR] {e}")
    for w in res["warnings"]:
        lines.append(f"[WARN]  {w}")
    if not res["errors"] and not res["warnings"]:
        lines.append("[PASS] Clean fit.")
    return "\n".join(lines)


def run_timing_check(
    inputs: List[str],
    duration: Optional[int] = None,
    min_duration: Optional[int] = None,
    max_duration: Optional[int] = None,
    target_seconds: Optional[float] = None,
    mode: str = "normal",
    as_json: bool = False,
) -> Tuple[int, str]:
    """Dispatch inline dialogue check, storyboard audit, or script pacing check."""
    if not inputs:
        return 2, "[error] Provide a markdown file (shots/E01.md or story/E01.md) or quoted dialogue lines."

    first_path = Path(inputs[0])
    if len(inputs) == 1 and first_path.is_file() and first_path.suffix.lower() == ".md":
        content = first_path.read_text(encoding="utf-8")
        if SEG_HEAD_RE.search(content):
            res = audit_storyboard_file(
                first_path, min_duration=min_duration, max_duration=max_duration, mode=mode
            )
            out = json.dumps(res, ensure_ascii=False, indent=2) if as_json else format_report_text(res)
            return (1 if res["error_count"] > 0 else 0), out
        res = audit_script_file(first_path, target_seconds=target_seconds, mode=mode)
        out = json.dumps(res, ensure_ascii=False, indent=2) if as_json else format_report_text(res)
        return 0, out

    parsed = [_split_speaker_line(x) for x in inputs]
    res = evaluate_clip_lines(
        parsed,
        duration=duration,
        min_duration=min_duration,
        max_duration=max_duration,
        mode=mode,
    )
    out = json.dumps(res, ensure_ascii=False, indent=2) if as_json else format_report_text(res)
    return (1 if res["errors"] else 0), out
