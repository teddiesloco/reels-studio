#!/usr/bin/env python3
"""Reels Studio v3.4 — Vietnamese Phoneme-to-Viseme Aligner (MIT, ffmpeg + numpy only).

Generates frame-accurate 5-viseme VRM / Oculus tracks (aa, ih, ou, ee, oh) plus
explicit bilabial closure flags (m, b, p) and per-word timestamps from clean
per-line WAV files + Vietnamese/bilingual dialogue transcripts.

Replaces simplistic RMS sine-wave mouth flapping with real acoustic voice gating,
Vietnamese grapheme-to-viseme diphthong glides, and mandatory bilabial closures.
"""
import argparse
import json
import os
import re
import subprocess
import unicodedata


def _np():
    import numpy as np
    return np


VOWEL_BASE_MAP = {
    "a": "aa",
    "o": "oh",
    "u": "ou",
    "e": "ee",
    "i": "ih",
    "y": "ih",
}

# English/tech loanwords commonly mixed into Vietnamese scripts
LOANWORD_SYLLABLES = {
    "video": [("v", "ih", ""), ("d", "ee", ""), ("", "oh", "")],
    "ai": [("", "aa", "i")],
    "neo": [("n", "ee", "o")],
    "kira": [("k", "ih", ""), ("r", "aa", "")],
    "code": [("k", "oh", "t")],
    "depth": [("d", "ee", "p")],
    "normal": [("n", "oh", ""), ("m", "aa", "l")],
    "3d": [("b", "aa", ""), ("d", "ee", "")],
    "2d": [("h", "aa", "i"), ("d", "ee", "")],
    "180": [("m", "oh", "t"), ("tr", "aa", "m"), ("t", "aa", "m"), ("m", "ou", "i")],
    "100": [("m", "oh", "t"), ("tr", "aa", "m")],
    "0.1": [("kh", "oh", "ng"), ("ph", "aa", "y"), ("m", "oh", "t")],
}

BILABIAL_ONSETS = ("m", "b", "p")
LABIODENTAL_ONSETS = ("ph", "v", "f")
BILABIAL_CODAS = ("m", "p")

VISEMES = ("aa", "ih", "ou", "ee", "oh")


def strip_tone(ch):
    """Strip Vietnamese tone mark while preserving base letter & horn/breve/circumflex shape."""
    if ch in ("đ", "Đ"):
        return "d"
    # Decompose to check base vowel
    decomp = unicodedata.normalize("NFD", ch.lower())
    base = "".join(c for c in decomp if unicodedata.category(c) != "Mn")
    return base


def classify_vowel_char(ch):
    c = ch.lower()
    # Preserve specific rounded / unrounded shapes before stripping diacritics
    if c in "ưứừửữự":
        return "ou"
    if c in "ơớờởỡợôốồổỗộoóòỏõọ":
        return "oh"
    if c in "uúùủũụ":
        return "ou"
    if c in "êếềểễệeéèẻẽẹ":
        return "ee"
    if c in "iíìỉĩịyýỳỷỹỵ":
        return "ih"
    if c in "aáàảãạăắằẳẵặâấầẩẫậ":
        return "aa"
    return None


def parse_vietnamese_syllable(token):
    """Parse a single Vietnamese word into (onset, vowel_viseme_sequence, coda)."""
    clean = re.sub(r"[^a-zA-Z0-9À-ỹ°.%]", "", token).lower().strip(".,!?;:°%")
    if not clean:
        return []
    if clean in LOANWORD_SYLLABLES:
        return [
            (ons, [v] + ([VOWEL_BASE_MAP[cod]] if cod in VOWEL_BASE_MAP else []), "" if cod in VOWEL_BASE_MAP else cod)
            for (ons, v, cod) in LOANWORD_SYLLABLES[clean]
        ]

    # Separate onset, vowel nucleus, coda
    n = len(clean)
    # Handle qu- and gi- Vietnamese onsets cleanly
    idx = 0
    onset = ""
    if clean.startswith("qu") and n > 2 and classify_vowel_char(clean[2]):
        onset = "qu"
        idx = 2
    elif clean.startswith("gi") and n > 2 and classify_vowel_char(clean[2]):
        onset = "gi"
        idx = 2
    else:
        while idx < n and classify_vowel_char(clean[idx]) is None:
            onset += strip_tone(clean[idx])
            idx += 1

    v_start = idx
    vowels = []
    while idx < n and classify_vowel_char(clean[idx]) is not None:
        v = classify_vowel_char(clean[idx])
        if not vowels or vowels[-1] != v:
            vowels.append(v)
        idx += 1

    coda = "".join(strip_tone(c) for c in clean[idx:])
    if not vowels:
        vowels = ["aa"]
    if onset == "qu":
        vowels = ["ou"] + vowels
        onset = "k"
    return [(onset, vowels, coda)]


def tokenize_phrase(text):
    """Split text into timed tokens with punctuation pause weights."""
    clean_text = re.sub(r"[\[\]]", "", text)
    raw_tokens = clean_text.split()
    units = []
    for raw in raw_tokens:
        has_major_pause = any(p in raw for p in (".", "!", "?"))
        has_minor_pause = ("," in raw) or (";" in raw) or (":" in raw)
        sylls = parse_vietnamese_syllable(raw)
        if not sylls:
            continue
        for si, (ons, vowels, coda) in enumerate(sylls):
            is_last = si == len(sylls) - 1
            # Phonetic duration weight: diphthongs & open syllables slightly longer
            weight = 1.0 + (0.28 if len(vowels) >= 2 else 0.0) + (0.12 if coda in ("ng", "nh", "m", "n") else 0.0)
            pause_after = 0.0
            if is_last and has_major_pause:
                pause_after = 0.22
            elif is_last and has_minor_pause:
                pause_after = 0.14
            units.append({
                "word": re.sub(r"[,.!?;:\[\]]", "", raw),
                "onset": ons,
                "vowels": vowels,
                "coda": coda,
                "weight": weight,
                "pause_after": pause_after,
            })
    return units


def read_wav_mono(wav_path, sr=16000):
    cmd = ["ffmpeg", "-v", "error", "-i", wav_path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        raise RuntimeError(f"ffmpeg failed reading {wav_path}: {p.stderr.decode('utf-8', 'replace')[:400]}")
    return _np().frombuffer(p.stdout, dtype=_np().float32)


def compute_rms_envelope(samples, sr=16000, hop_sec=0.01):
    np = _np()
    hop = max(1, int(round(sr * hop_sec)))
    win = max(hop, int(round(sr * 0.025)))
    n_frames = max(1, int(np.ceil(len(samples) / hop)))
    rms = np.zeros(n_frames, dtype=np.float32)
    for i in range(n_frames):
        s0 = i * hop
        seg = samples[s0:min(len(samples), s0 + win)]
        if seg.size:
            rms[i] = float(np.sqrt(np.mean(seg * seg)))
    p95 = float(np.percentile(rms, 95)) if rms.size else 1e-6
    return np.clip(rms / max(p95, 1e-6), 0.0, 1.0)


def align_segment_units(units, seg_start, seg_end, rms_10ms, hop_sec=0.01):
    """Map syllable units onto real active speech span inside [seg_start, seg_end]."""
    np = _np()
    if not units:
        return []
    i0 = max(0, int(seg_start / hop_sec))
    i1 = min(len(rms_10ms), max(i0 + 1, int(seg_end / hop_sec)))
    seg_rms = rms_10ms[i0:i1]
    active = np.where(seg_rms > 0.075)[0]
    if active.size >= 4:
        t_active_start = seg_start + float(active[0]) * hop_sec
        t_active_end = seg_start + float(active[-1] + 1) * hop_sec
    else:
        t_active_start = seg_start
        t_active_end = seg_end

    span = max(0.08, t_active_end - t_active_start)
    # Cap total explicit pause budget to <= 22% of segment span
    raw_pauses = sum(u["pause_after"] for u in units[:-1])
    pause_scale = min(1.0, (span * 0.22) / raw_pauses) if raw_pauses > 1e-6 else 1.0
    total_pause = raw_pauses * pause_scale
    speech_budget = max(0.06, span - total_pause)
    total_weight = sum(u["weight"] for u in units) or 1.0

    aligned = []
    cur = t_active_start
    for idx, u in enumerate(units):
        dur = speech_budget * (u["weight"] / total_weight)
        aligned.append({
            **u,
            "t0": cur,
            "t1": cur + dur,
        })
        cur += dur
        if idx < len(units) - 1:
            cur += u["pause_after"] * pause_scale
    return aligned


def render_viseme_tracks(aligned_units, rms_10ms, voice_start, total_frames, fps=30, hop_sec=0.01):
    """Evaluate smooth co-articulated 5-viseme weights + bilabial closure at exact video FPS."""
    np = _np()
    tracks = {k: np.zeros(total_frames, dtype=np.float32) for k in VISEMES}
    closed_track = np.zeros(total_frames, dtype=np.float32)
    rms_track = np.zeros(total_frames, dtype=np.float32)

    for fi in range(total_frames):
        t_global = fi / float(fps)
        t_local = t_global - voice_start
        if t_local < -0.02:
            continue
        ri = int(round(t_local / hop_sec))
        if 0 <= ri < len(rms_10ms):
            env = float(rms_10ms[ri])
        else:
            env = 0.0
        rms_track[fi] = env

        # Find active syllable at t_local
        active_u = None
        for u in aligned_units:
            if u["t0"] <= t_local <= u["t1"]:
                active_u = u
                break
        if active_u is None or env < 0.045:
            continue

        dur = max(0.04, active_u["t1"] - active_u["t0"])
        pos = (t_local - active_u["t0"]) / dur  # 0..1 inside syllable
        ons = active_u["onset"]
        coda = active_u["coda"]
        vowels = active_u["vowels"]

        # Smooth voice amplitude gain (preserves clear contrast between stressed & soft syllables)
        gain = float(np.clip(0.32 + 0.78 * np.power(env, 0.72), 0.0, 1.05))

        # 1) Bilabial onset (/m/, /b/, /p/) forces lips cleanly shut at start of syllable!
        onset_close_frac = min(0.28, 0.055 / dur) if ons in BILABIAL_ONSETS else 0.0
        # 2) Bilabial coda (/-m/, /-p/) forces lips cleanly shut at end of syllable!
        coda_close_frac = min(0.26, 0.055 / dur) if coda in BILABIAL_CODAS else 0.0

        if onset_close_frac > 0.0 and pos < onset_close_frac:
            closed_track[fi] = 1.0
            continue
        if coda_close_frac > 0.0 and pos > (1.0 - coda_close_frac):
            closed_track[fi] = 1.0
            continue

        # Labiodental onset (/ph/, /v/, /f/) brief narrow lip bite
        if ons in LABIODENTAL_ONSETS and pos < min(0.20, 0.042 / dur):
            tracks["ih"][fi] = 0.36 * gain
            tracks["ee"][fi] = 0.18 * gain
            continue

        # Normalize position inside vowel nucleus [0..1]
        v_pos = (pos - onset_close_frac) / max(0.15, 1.0 - onset_close_frac - coda_close_frac)
        v_pos = float(np.clip(v_pos, 0.0, 1.0))

        # Bell envelope within syllable nucleus so consecutive syllables show crisp jaw pulse
        pulse = float(np.sin(np.pi * np.clip(v_pos, 0.05, 0.95))) ** 0.55
        amp = float(np.clip(gain * (0.45 + 0.62 * pulse), 0.0, 1.0))

        if len(vowels) == 1:
            v0 = vowels[0]
            tracks[v0][fi] = amp
            # Subtle realistic co-articulation blend
            if v0 == "aa":
                tracks["oh"][fi] = max(tracks["oh"][fi], amp * 0.12)
            elif v0 == "oh":
                tracks["ou"][fi] = max(tracks["ou"][fi], amp * 0.18)
            elif v0 == "ee":
                tracks["aa"][fi] = max(tracks["aa"][fi], amp * 0.20)
            elif v0 == "ih":
                tracks["ee"][fi] = max(tracks["ee"][fi], amp * 0.22)
        else:
            # Smooth diphthong glide across vowel sequence (e.g. "oa": ou -> aa, "iê": ih -> ee)
            scaled = v_pos * (len(vowels) - 1)
            k0 = min(len(vowels) - 2, int(scaled))
            frac = scaled - k0
            va, vb = vowels[k0], vowels[k0 + 1]
            tracks[va][fi] = max(tracks[va][fi], amp * (1.0 - frac))
            tracks[vb][fi] = max(tracks[vb][fi], amp * frac)

    # Light 3-tap temporal smoothing (preserves crisp bilabial closures where closed_track == 1)
    # Guarantee every bilabial onset/coda (/m, b, p/) stamps >= 2 frames (~66ms) at video fps
    # so 30fps grid sampling NEVER skips a fast coda closure (fixes GPT audit catch on "Depth")!
    for u in aligned_units:
        if u["onset"] in BILABIAL_ONSETS:
            f0 = int(round((voice_start + u["t0"]) * fps))
            for k in (f0, f0 + 1):
                if 0 <= k < total_frames:
                    closed_track[k] = 1.0
        if u["coda"] in BILABIAL_CODAS:
            f1 = int(round((voice_start + u["t1"]) * fps))
            for k in (f1 - 1, f1):
                if 0 <= k < total_frames:
                    closed_track[k] = 1.0

    kernel = np.array([0.2, 0.6, 0.2], dtype=np.float32)
    for k in VISEMES:
        sm = np.convolve(tracks[k], kernel, mode="same")
        sm[closed_track > 0.5] = 0.0
        tracks[k] = np.round(np.clip(sm, 0.0, 1.0), 3)
    return tracks, np.round(closed_track, 2), np.round(rms_track, 3)


def build_viseme_timeline(lipsync_json, audio_dir, out_json, fps=30):
    np = _np()
    lip = json.load(open(lipsync_json, "r", encoding="utf-8"))
    duration = float(lip["duration"])
    total_frames = int(round(duration * fps))
    actors = sorted({l["who"] for l in lip["lines"]})
    actor_tracks = {
        a: {
            **{k: np.zeros(total_frames, dtype=np.float32) for k in VISEMES},
            "closed": np.zeros(total_frames, dtype=np.float32),
            "rms": np.zeros(total_frames, dtype=np.float32),
        }
        for a in actors
    }
    word_timings = []

    for line in lip["lines"]:
        who = line["who"]
        v_start = float(line["voice_start"])
        wav_path = os.path.join(audio_dir, line["file"])
        meta_path = os.path.splitext(wav_path)[0] + ".json"
        samples = read_wav_mono(wav_path, sr=16000)
        rms_10ms = compute_rms_envelope(samples, sr=16000, hop_sec=0.01)

        aligned_line = []
        if os.path.isfile(meta_path):
            meta = json.load(open(meta_path, "r", encoding="utf-8"))
            segs = meta.get("segments") or [{"start": 0.0, "end": float(line["dur"]), "text": line["text"]}]
        else:
            segs = [{"start": 0.0, "end": float(line["dur"]), "text": line["text"]}]

        for seg in segs:
            units = tokenize_phrase(seg["text"])
            aligned_line.extend(align_segment_units(units, float(seg["start"]), float(seg["end"]), rms_10ms))

        tracks, closed_t, rms_t = render_viseme_tracks(aligned_line, rms_10ms, v_start, total_frames, fps=fps)
        for k in VISEMES:
            actor_tracks[who][k] = np.maximum(actor_tracks[who][k], tracks[k])
        actor_tracks[who]["closed"] = np.maximum(actor_tracks[who]["closed"], closed_t)
        actor_tracks[who]["rms"] = np.maximum(actor_tracks[who]["rms"], rms_t)

        for u in aligned_line:
            word_timings.append({
                "line_id": line["id"],
                "who": who,
                "word": u["word"],
                "t0": round(v_start + u["t0"], 3),
                "t1": round(v_start + u["t1"], 3),
                "onset": u["onset"],
                "vowels": u["vowels"],
                "coda": u["coda"],
            })

    out = {
        "fps": fps,
        "duration": duration,
        "total_frames": total_frames,
        "lines": lip["lines"],
        "word_timings": word_timings,
        "actors": {
            a: {k: [float(x) for x in v.tolist()] for k, v in tr.items()}
            for a, tr in actor_tracks.items()
        },
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_json)), exist_ok=True)
    with open(out_json, "w", encoding="utf-8") as fp:
        json.dump(out, fp, ensure_ascii=False)
    return out


def main():
    ap = argparse.ArgumentParser(description="Generate Vietnamese phoneme-to-viseme timeline for 3D VRM/ARKit lip-sync")
    ap.add_argument("--lipsync", required=True, help="Input lipsync.json with lines[]")
    ap.add_argument("--audio-dir", required=True, help="Directory containing clean per-line WAVs & metadata JSONs")
    ap.add_argument("--out", required=True, help="Output visemes.json path")
    ap.add_argument("--fps", type=int, default=30)
    args = ap.parse_args()

    out = build_viseme_timeline(args.lipsync, args.audio_dir, args.out, fps=args.fps)
    bilabials = [w for w in out["word_timings"] if w["onset"] in BILABIAL_ONSETS or w["coda"] in BILABIAL_CODAS]
    print(json.dumps({
        "ok": True,
        "out": args.out,
        "fps": out["fps"],
        "total_frames": out["total_frames"],
        "words_aligned": len(out["word_timings"]),
        "bilabial_closures": len(bilabials),
        "sample_words": out["word_timings"][:8],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
