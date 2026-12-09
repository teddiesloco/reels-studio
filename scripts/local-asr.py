#!/usr/bin/env python3
"""
Reels Studio v3.1 — Local Offline Word-Level ASR Bridge (MIT)
Supports:
  - parakeet-mlx (Apple Silicon MLX word-level ASR)
  - faster-whisper (CTranslate2 word-level ASR, offline HF cache aware)
Always prints a single JSON object to stdout; routes logs to stderr.
"""

import argparse
import contextlib
import json
import os
import sys
from pathlib import Path


def run_faster_whisper(audio_path: str, lang: str, model_size: str, allow_download: bool) -> dict:
    from faster_whisper import WhisperModel

    hf_hub = Path.home() / ".cache" / "huggingface" / "hub"
    # Pick best cached model if requested size isn't cached and downloads are disabled
    chosen_size = model_size
    if not allow_download:
        preferred = [model_size, "small", "base", "large-v3", "tiny"]
        for cand in preferred:
            if (hf_hub / f"models--Systran--faster-whisper-{cand}").exists():
                chosen_size = cand
                os.environ.setdefault("HF_HUB_OFFLINE", "1")
                break

    model = WhisperModel(
        chosen_size,
        device="cpu",
        compute_type="int8",
        local_files_only=not allow_download and (hf_hub / f"models--Systran--faster-whisper-{chosen_size}").exists(),
    )
    kw = {"word_timestamps": True, "vad_filter": True}
    if lang and lang != "auto":
        kw["language"] = lang

    seg_iter, info = model.transcribe(audio_path, **kw)
    segments = []
    for idx, seg in enumerate(seg_iter, start=1):
        words = []
        for w in (seg.words or []):
            txt = str(w.word or "").strip()
            if not txt:
                continue
            words.append({
                "word": txt,
                "start": round(float(w.start), 3),
                "end": round(float(w.end), 3),
                "prob": round(float(getattr(w, "probability", 1.0)), 4),
            })
        text = str(seg.text or "").strip()
        if not text:
            continue
        segments.append({
            "id": idx,
            "start": round(float(seg.start), 3),
            "end": round(float(seg.end), 3),
            "text": text,
            "words": words,
        })

    return {
        "ok": True,
        "engine": "faster-whisper",
        "model": chosen_size,
        "language": str(getattr(info, "language", lang or "auto")),
        "duration": round(float(getattr(info, "duration", segments[-1]["end"] if segments else 0.0)), 3),
        "segments": segments,
    }


def run_parakeet_mlx(audio_path: str, model_id: str) -> dict:
    from parakeet_mlx import from_pretrained

    chosen_model = model_id or "mlx-community/parakeet-tdt-0.6b-v2"
    model = from_pretrained(chosen_model)
    result = model.transcribe(audio_path)

    segments = []
    sentences = getattr(result, "sentences", None) or []
    for idx, sent in enumerate(sentences, start=1):
        tokens = getattr(sent, "tokens", None) or []
        words = []
        for tok in tokens:
            txt = str(getattr(tok, "text", "") or "").strip()
            if not txt:
                continue
            words.append({
                "word": txt,
                "start": round(float(getattr(tok, "start", sent.start)), 3),
                "end": round(float(getattr(tok, "end", sent.end)), 3),
                "prob": 1.0,
            })
        text = str(getattr(sent, "text", "") or "").strip()
        if not text:
            continue
        segments.append({
            "id": idx,
            "start": round(float(getattr(sent, "start", 0.0)), 3),
            "end": round(float(getattr(sent, "end", 0.0)), 3),
            "text": text,
            "words": words,
        })

    if not segments and getattr(result, "text", ""):
        segments.append({
            "id": 1,
            "start": 0.0,
            "end": 1.0,
            "text": str(result.text).strip(),
            "words": [],
        })

    return {
        "ok": True,
        "engine": "parakeet-mlx",
        "model": chosen_model,
        "language": "auto",
        "duration": segments[-1]["end"] if segments else 0.0,
        "segments": segments,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Reels Studio local word-level ASR")
    parser.add_argument("--audio", required=True, help="16kHz mono WAV path")
    parser.add_argument("--engine", default="auto", choices=["auto", "parakeet", "faster-whisper"])
    parser.add_argument("--lang", default="auto")
    parser.add_argument("--model", default="small")
    parser.add_argument("--allow-download", action="store_true")
    args = parser.parse_args()

    if not Path(args.audio).is_file():
        print(json.dumps({"ok": False, "error": f"Audio file not found: {args.audio}"}))
        return 2

    payload = None
    errors = []
    engines = [args.engine] if args.engine != "auto" else ["faster-whisper", "parakeet"]
    # For Vietnamese specifically, faster-whisper multilingual cached locally is more accurate than English-only parakeet TDT unless parakeet is explicitly requested.
    with contextlib.redirect_stdout(sys.stderr):
        for eng in engines:
            try:
                if eng == "parakeet":
                    payload = run_parakeet_mlx(args.audio, args.model if "/" in args.model else "")
                else:
                    payload = run_faster_whisper(args.audio, args.lang, args.model, args.allow_download)
                break
            except Exception as exc:
                errors.append(f"{eng}: {exc}")

    if payload is None:
        print(json.dumps({"ok": False, "error": "; ".join(errors) or "No ASR engine succeeded"}, ensure_ascii=False))
        return 1

    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
