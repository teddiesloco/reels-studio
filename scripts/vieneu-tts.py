#!/usr/bin/env python3
"""
Reels Studio v3.1 — Local VieNeu-TTS v3 Turbo Bridge (48 kHz ONNX, MIT)
Supports 25 Vietnamese preset voices (North/Central/South) + 1-shot voice cloning (--ref-audio).
Always prints a single JSON object to stdout; routes model logs/warnings to stderr.
"""

import argparse
import contextlib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path


VOICE_ALIASES = {
    "thanh-binh": "Thanh Bình",
    "thanhbinh": "Thanh Bình",
    "hai-dang": "Hải Đăng",
    "haidang": "Hải Đăng",
    "truc-ly": "Trúc Ly",
    "trucly": "Trúc Ly",
    "thien-minh": "Thiện Minh",
    "thienminh": "Thiện Minh",
    "mai-anh": "Mai Anh",
    "maianh": "Mai Anh",
    "thuy-dung": "Thùy Dung",
    "thuydung": "Thùy Dung",
    "adam-bua": "Adam bựa",
    "adambua": "Adam bựa",
    "thien-tam-duc": "Thiền Tâm Đức",
    "ngoc-huyen": "Ngọc Huyền",
    "ngochuyen": "Ngọc Huyền",
    "quang-son": "Quang Sơn",
    "quangson": "Quang Sơn",
    "ngoc-tran": "Ngọc Trân",
    "ngoctran": "Ngọc Trân",
    "minh-duc": "Minh Đức",
    "pham-tuyen": "Phạm Tuyên",
    "thai-son": "Thái Sơn",
    "xuan-vinh": "Xuân Vĩnh",
    "ngoc-linh": "Ngọc Linh",
    "doan-trang": "Đoan Trang",
    "thuc-doan": "Thục Đoan",
    "minh-triet": "Minh Triết",
    "my-duyen": "Mỹ Duyên",
    "quynh-anh": "Quỳnh Anh",
    "duc-tri": "Đức Trí",
    "kim-thanh": "Kim Thanh",
    "adam": "Adam",
    "quoc-tuan": "Quốc Tuấn",
}


def fold_slug(name: str) -> str:
    s = unicodedata.normalize("NFD", str(name or "").strip().lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def configure_offline_cache(allow_download: bool) -> bool:
    hf_hub = Path.home() / ".cache" / "huggingface" / "hub"
    turbo_cached = (hf_hub / "models--pnnbao-ump--VieNeu-TTS-v3-Turbo").exists()
    if turbo_cached and not allow_download:
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
        os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    return turbo_cached


def resolve_voice_name(raw_voice: str, available_ids: list[str]) -> str:
    default_voice = "Thanh Bình" if "Thanh Bình" in available_ids else (available_ids[0] if available_ids else "Thanh Bình")
    if not raw_voice:
        return default_voice
    clean = str(raw_voice).strip()
    # Gracefully redirect edge-tts / neural identifiers to default VieNeu voice
    if "neural" in clean.lower() or clean.lower().startswith("vi-vn-"):
        return default_voice
    if clean in available_ids:
        return clean
    slug = fold_slug(clean)
    if slug in VOICE_ALIASES and VOICE_ALIASES[slug] in available_ids:
        return VOICE_ALIASES[slug]
    for vid in available_ids:
        if fold_slug(vid) == slug:
            return vid
    return default_voice


def main() -> int:
    parser = argparse.ArgumentParser(description="Reels Studio VieNeu-TTS v3 Turbo local synthesizer")
    parser.add_argument("--list-voices", action="store_true", help="List available preset voices as JSON")
    parser.add_argument("--text", type=str, default="", help="Input text to synthesize")
    parser.add_argument("--text-file", type=str, default="", help="UTF-8 text file to synthesize")
    parser.add_argument("--out", type=str, default="", help="Output WAV path (48 kHz PCM)")
    parser.add_argument("--voice", type=str, default="Thanh Bình", help="Preset voice name or slug")
    parser.add_argument("--ref-audio", type=str, default="", help="Reference WAV/MP3 path for 1-shot voice cloning")
    parser.add_argument("--mode", type=str, default="v3turbo", choices=["v3turbo", "v3nano"], help="VieNeu model mode")
    parser.add_argument("--temperature", type=float, default=0.8)
    parser.add_argument("--top-k", type=int, default=25)
    parser.add_argument("--top-p", type=float, default=0.95)
    parser.add_argument("--silence-p", type=float, default=0.15)
    parser.add_argument("--max-chars", type=int, default=256)
    parser.add_argument("--no-denoise", action="store_true")
    parser.add_argument("--allow-download", action="store_true")
    args = parser.parse_args()

    turbo_cached = configure_offline_cache(args.allow_download)

    try:
        import soundfile as sf
        from vieneu import Vieneu
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"Failed to import vieneu/soundfile: {exc}"}, ensure_ascii=False))
        return 2

    # Redirect any library stdout noise to stderr so stdout stays strict JSON
    with contextlib.redirect_stdout(sys.stderr):
        tts = Vieneu(mode=args.mode)
        try:
            raw_voices = tts.list_preset_voices()
            voice_entries = [
                {"id": vid, "label": label, "slug": fold_slug(vid)}
                for (label, vid) in raw_voices
            ]
            available_ids = [v["id"] for v in voice_entries]

            if args.list_voices:
                payload = {
                    "ok": True,
                    "mode": args.mode,
                    "sample_rate": int(getattr(tts, "sample_rate", 48000)),
                    "model_cached": turbo_cached,
                    "voices_count": len(voice_entries),
                    "default_voice": "Thanh Bình",
                    "voices": voice_entries,
                }
            else:
                spoken = args.text
                if args.text_file:
                    spoken = Path(args.text_file).read_text(encoding="utf-8")
                spoken = str(spoken or "").strip()
                if not spoken:
                    raise ValueError("Input text is empty")
                if not args.out:
                    raise ValueError("--out <file.wav> is required")

                ref_audio_path = str(args.ref_audio or "").strip() or None
                if ref_audio_path and not Path(ref_audio_path).is_file():
                    raise FileNotFoundError(f"Reference audio not found: {ref_audio_path}")

                chosen_voice = None if ref_audio_path else resolve_voice_name(args.voice, available_ids)
                infer_kwargs = {
                    "temperature": float(args.temperature),
                    "top_k": int(args.top_k),
                    "top_p": float(args.top_p),
                    "max_chars": int(args.max_chars),
                    "silence_p": float(args.silence_p),
                    "denoise": not bool(args.no_denoise),
                    "apply_watermark": False,
                }
                if ref_audio_path:
                    wav = tts.infer(spoken, ref_audio=ref_audio_path, **infer_kwargs)
                else:
                    wav = tts.infer(spoken, voice=chosen_voice, **infer_kwargs)

                sr = int(getattr(tts, "sample_rate", 48000))
                out_path = Path(args.out)
                out_path.parent.mkdir(parents=True, exist_ok=True)
                sf.write(str(out_path), wav, sr, subtype="PCM_16")
                dur = round(float(len(wav)) / float(sr), 3) if sr > 0 else 0.0

                payload = {
                    "ok": True,
                    "mode": args.mode,
                    "voice": chosen_voice or f"clone:{Path(ref_audio_path).name}",
                    "cloned": bool(ref_audio_path),
                    "sample_rate": sr,
                    "samples": int(len(wav)),
                    "duration": dur,
                    "watermark_applied": False,
                    "model_cached": turbo_cached,
                    "out": str(out_path),
                }
        finally:
            try:
                tts.close()
            except Exception:
                pass

    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
