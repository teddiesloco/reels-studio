"""Free royalty-free B-roll fetcher (Wikimedia/Pexels/Pixabay) and multi-provider voiceover generator."""

from __future__ import annotations

import http.client
import json
import os
import re
import shutil
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from . import AgentCutError
from .media import guard_not_overwrite_source, probe_media, require_ffmpeg, run_cmd, safe_write_text
from .transcript import parse_srt_or_vtt, write_srt

USER_AGENT = "AgentCutCLI/0.1.0 (+https://github.com/agentsea/agentcut)"
_URL_IN_TEXT_RE = re.compile(r"(?i)https?://(?:(?!https?://)[^\s\"<>])+")
_SENSITIVE_KEY_TOKENS = ("key", "token", "secret", "auth", "pass", "sig", "cred")
_SECRET_PARAM_RE = re.compile(
    r"(?i)([?&][^=&\s\"<>]*(?:key|token|secret|auth|pass|sig|cred)[^=&\s\"<>]*=)([^&\s\"<>]+)"
)


def _redact_url(url: str) -> str:
    parsed = urllib.parse.urlsplit(url)
    netloc = parsed.netloc
    if "@" in netloc:
        _, hostport = netloc.rsplit("@", 1)
        netloc = f"***@{hostport}"
    query = parsed.query
    if query:
        pairs = urllib.parse.parse_qsl(query, keep_blank_values=True)
        redacted = [
            (k, "***" if any(tok in k.lower() for tok in _SENSITIVE_KEY_TOKENS) else v)
            for k, v in pairs
        ]
        query = urllib.parse.urlencode(redacted)
    return urllib.parse.urlunsplit((parsed.scheme, netloc, parsed.path, query, ""))


def _redact_text(text: str) -> str:
    def _mask_match(m: re.Match[str]) -> str:
        raw = m.group(0)
        suffix = ""
        while raw and raw[-1] in "'\"),.;":
            suffix = raw[-1] + suffix
            raw = raw[:-1]
        return _redact_url(raw) + suffix

    masked = _URL_IN_TEXT_RE.sub(_mask_match, text)
    return _SECRET_PARAM_RE.sub(r"\1***", masked)


def _http_json(url: str, headers: dict[str, str] | None = None, timeout: int = 15) -> dict[str, Any]:
    req_headers = {"User-Agent": USER_AGENT, **(headers or {})}
    req = urllib.request.Request(url, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, json.JSONDecodeError) as exc:
        raise AgentCutError(
            "E-agentcut-core-006",
            f"Network/API error fetching {_redact_url(url)}: {_redact_text(str(exc))}",
            exit_code=1,
        ) from exc


def _download_file(url: str, dest: Path, timeout: int = 60) -> Path:
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise AgentCutError("E-agentcut-core-005", f"Cannot create download directory: {exc}", exit_code=2) from exc
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            fh = None
            try:
                try:
                    fh = dest.open("wb")
                except OSError as exc:
                    raise AgentCutError(
                        "E-agentcut-core-005",
                        f"Cannot open download destination {dest}: {exc}",
                        exit_code=2,
                    ) from exc
                while True:
                    try:
                        chunk = resp.read(65536)
                    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
                        raise AgentCutError(
                            "E-agentcut-core-006",
                            f"Download read failed for {_redact_url(url)}: {_redact_text(str(exc))}",
                            exit_code=1,
                        ) from exc
                    if not chunk:
                        break
                    try:
                        fh.write(chunk)
                    except OSError as exc:
                        raise AgentCutError(
                            "E-agentcut-core-005",
                            f"Cannot write download {dest}: {exc}",
                            exit_code=2,
                        ) from exc
                try:
                    fh.flush()
                    fh.close()
                    fh = None
                except OSError as exc:
                    raise AgentCutError(
                        "E-agentcut-core-005",
                        f"Cannot finalize download {dest}: {exc}",
                        exit_code=2,
                    ) from exc
            finally:
                if fh is not None:
                    try:
                        fh.close()
                    except OSError:
                        pass
    except AgentCutError:
        raise
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
        raise AgentCutError(
            "E-agentcut-core-006",
            f"Download failed for {_redact_url(url)}: {_redact_text(str(exc))}",
            exit_code=1,
        ) from exc
    return dest


def _search_wikimedia(query: str, limit: int) -> list[dict[str, Any]]:
    """Search Wikimedia Commons for CC0/CC-BY media (0 API key required)."""
    qs = urllib.parse.urlencode(
        {
            "action": "query",
            "generator": "search",
            "gsrnamespace": "6",
            "gsrsearch": f"{query} filetype:bitmap|video",
            "gsrlimit": str(max(1, min(limit * 2, 20))),
            "prop": "imageinfo",
            "iiprop": "url|mime|size|extmetadata",
            "format": "json",
        }
    )
    data = _http_json(f"https://commons.wikimedia.org/w/api.php?{qs}")
    pages = (data.get("query") or {}).get("pages") or {}
    items: list[dict[str, Any]] = []
    for page in pages.values():
        infos = page.get("imageinfo") or []
        if not infos:
            continue
        info = infos[0]
        mime = str(info.get("mime", ""))
        if not (mime.startswith("video/") or mime in ("image/jpeg", "image/png", "image/webp")):
            continue
        extmeta = info.get("extmetadata") or {}
        lic = (extmeta.get("LicenseShortName") or {}).get("value", "Wikimedia Commons")
        items.append(
            {
                "source": "wikimedia",
                "title": page.get("title", ""),
                "kind": "video" if mime.startswith("video/") else "image",
                "mime": mime,
                "width": int(info.get("width", 0)),
                "height": int(info.get("height", 0)),
                "url": info.get("url", ""),
                "license": lic,
            }
        )
        if len(items) >= limit:
            break
    return items


def _search_pexels(query: str, orientation: str, limit: int, api_key: str) -> list[dict[str, Any]]:
    qs = urllib.parse.urlencode({"query": query, "orientation": orientation, "per_page": str(limit)})
    data = _http_json(f"https://api.pexels.com/videos/search?{qs}", headers={"Authorization": api_key})
    items: list[dict[str, Any]] = []
    for vid in data.get("videos", []):
        files = sorted(vid.get("video_files", []), key=lambda f: abs(int(f.get("height", 0)) - 1920))
        if not files:
            continue
        best = files[0]
        items.append(
            {
                "source": "pexels",
                "title": f"pexels-{vid.get('id')}",
                "kind": "video",
                "mime": best.get("file_type", "video/mp4"),
                "width": int(best.get("width", 0)),
                "height": int(best.get("height", 0)),
                "duration_sec": float(vid.get("duration", 0)),
                "url": best.get("link", ""),
                "license": "Pexels License (Free)",
            }
        )
        if len(items) >= limit:
            break
    return items


def _search_pixabay(query: str, limit: int, api_key: str) -> list[dict[str, Any]]:
    qs = urllib.parse.urlencode({"key": api_key, "q": query, "per_page": str(max(3, limit))})
    data = _http_json(f"https://pixabay.com/api/videos/?{qs}")
    items: list[dict[str, Any]] = []
    for hit in data.get("hits", []):
        vids = hit.get("videos") or {}
        best = vids.get("medium") or vids.get("large") or vids.get("small")
        if not best or not best.get("url"):
            continue
        items.append(
            {
                "source": "pixabay",
                "title": f"pixabay-{hit.get('id')}",
                "kind": "video",
                "mime": "video/mp4",
                "width": int(best.get("width", 0)),
                "height": int(best.get("height", 0)),
                "duration_sec": float(hit.get("duration", 0)),
                "url": best["url"],
                "license": "Pixabay Content License (Free)",
            }
        )
        if len(items) >= limit:
            break
    return items


def search_and_download_broll(
    query: str,
    source: str = "all",
    orientation: str = "portrait",
    limit: int = 5,
    download_dir: Path | None = None,
) -> dict[str, Any]:
    """Search and optionally download free B-roll clips/images for video storytelling."""
    if not query.strip():
        raise AgentCutError("E-agentcut-core-003", "B-roll search query must not be empty.", exit_code=2)

    results: list[dict[str, Any]] = []
    notes: list[str] = []
    pexels_key = os.environ.get("PEXELS_API_KEY", "").strip()
    pixabay_key = os.environ.get("PIXABAY_API_KEY", "").strip()

    if source in ("pexels", "all"):
        if pexels_key:
            results.extend(_search_pexels(query, orientation, limit, pexels_key))
        elif source == "pexels":
            raise AgentCutError("E-agentcut-core-006", "PEXELS_API_KEY env var is required for --source pexels.", exit_code=1)
        else:
            notes.append("PEXELS_API_KEY not set; skipped Pexels (set free key for vertical HD videos).")

    if source in ("pixabay", "all") and len(results) < limit:
        if pixabay_key:
            results.extend(_search_pixabay(query, limit - len(results), pixabay_key))
        elif source == "pixabay":
            raise AgentCutError("E-agentcut-core-006", "PIXABAY_API_KEY env var is required for --source pixabay.", exit_code=1)
        else:
            notes.append("PIXABAY_API_KEY not set; skipped Pixabay.")

    if source in ("wikimedia", "all") and len(results) < limit:
        results.extend(_search_wikimedia(query, limit - len(results)))

    results = results[:limit]
    if download_dir is not None:
        dl_root = download_dir.expanduser().resolve()
        try:
            dl_root.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise AgentCutError("E-agentcut-core-005", f"Cannot create download directory: {exc}", exit_code=2) from exc
        for idx, item in enumerate(results, 1):
            url = item.get("url")
            if not url:
                continue
            ext = Path(urllib.parse.urlparse(url).path).suffix.lower()
            if ext not in (".mp4", ".webm", ".mov", ".jpg", ".jpeg", ".png", ".webp"):
                ext = ".mp4" if item["kind"] == "video" else ".jpg"
            safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", query)[:32]
            dest = dl_root / f"broll_{idx:02d}_{safe_slug}{ext}"
            _download_file(url, dest)
            item["local_path"] = str(dest)
    for item in results:
        if item.get("url"):
            item["url"] = _redact_url(str(item["url"]))
    if download_dir is not None:
        manifest = download_dir.expanduser().resolve() / "broll-results.json"
        safe_write_text(manifest, json.dumps({"query": query, "items": results}, indent=2, ensure_ascii=False) + "\n")

    return {
        "ok": True,
        "command": "broll",
        "query": query,
        "source": source,
        "orientation": orientation,
        "count": len(results),
        "notes": notes,
        "items": results,
    }


def _split_sentences(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?。\n])\s+", text.strip()) if p.strip()]
    return parts if parts else [text.strip()]


def generate_voiceover(
    text: str,
    out_path: Path,
    provider: str = "auto",
    voice: str = "vi-VN-HoaiMyNeural",
    rate: str = "+0%",
    protected_sources: list[Path | None] | None = None,
) -> dict[str, Any]:
    """Generate voiceover MP3 + synchronized SRT captions using edge-tts (or offline say/espeak-ng)."""
    clean_text = text.strip()
    if not clean_text:
        raise AgentCutError("E-agentcut-core-003", "Voiceover text must not be empty.", exit_code=2)

    ffmpeg, _ = require_ffmpeg()
    protected = [p for p in (protected_sources or []) if p is not None]
    resolved_out = guard_not_overwrite_source(out_path, *protected)
    srt_out = guard_not_overwrite_source(resolved_out.with_suffix(".srt"), *protected)
    json_out = guard_not_overwrite_source(resolved_out.with_suffix(".json"), *protected)

    edge_bin = shutil.which("edge-tts")
    say_bin = shutil.which("say")
    espeak_bin = shutil.which("espeak-ng")

    chosen = provider
    if chosen == "auto":
        chosen = "edge" if edge_bin else ("say" if say_bin else ("espeak" if espeak_bin else "none"))

    used_provider = chosen
    segments: list[dict[str, Any]] = []

    if chosen == "edge":
        if not edge_bin:
            raise AgentCutError("E-agentcut-core-001", "edge-tts not found in PATH.", exit_code=2)
        with tempfile.TemporaryDirectory(prefix="agentcut_tts_") as td:
            vtt_tmp = Path(td) / "sub.vtt"
            proc = run_cmd(
                [
                    edge_bin,
                    "--voice",
                    voice,
                    "--rate",
                    rate,
                    "--text",
                    clean_text,
                    "--write-media",
                    str(resolved_out),
                    "--write-subtitles",
                    str(vtt_tmp),
                ],
                timeout=90,
            )
            if proc.returncode == 0 and resolved_out.is_file() and resolved_out.stat().st_size > 0:
                if vtt_tmp.is_file():
                    segments = parse_srt_or_vtt(vtt_tmp)
            elif provider == "auto" and (say_bin or espeak_bin):
                chosen = "say" if say_bin else "espeak"
                used_provider = chosen
            else:
                raise AgentCutError("E-agentcut-core-006", "edge-tts synthesis failed.", exit_code=1, detail=proc.stderr)

    if chosen == "say":
        if not say_bin:
            raise AgentCutError("E-agentcut-core-001", "macOS say command not found.", exit_code=2)
        with tempfile.TemporaryDirectory(prefix="agentcut_say_") as td:
            aiff = Path(td) / "voice.aiff"
            say_voice = "Linh" if voice.lower().startswith("vi") else "Samantha"
            sproc = run_cmd([say_bin, "-v", say_voice, "-o", str(aiff), clean_text], timeout=90)
            if sproc.returncode != 0:
                sproc = run_cmd([say_bin, "-o", str(aiff), clean_text], timeout=90)
            if sproc.returncode != 0 or not aiff.is_file():
                raise AgentCutError("E-agentcut-core-004", "macOS say synthesis failed.", exit_code=1, detail=sproc.stderr)
            fproc = run_cmd([ffmpeg, "-y", "-i", str(aiff), "-c:a", "libmp3lame", "-b:a", "192k", str(resolved_out)], timeout=60)
            if fproc.returncode != 0:
                raise AgentCutError("E-agentcut-core-004", "Failed converting say audio to mp3.", exit_code=1, detail=fproc.stderr)
    elif chosen == "espeak":
        if not espeak_bin:
            raise AgentCutError("E-agentcut-core-001", "espeak-ng not found in PATH.", exit_code=2)
        with tempfile.TemporaryDirectory(prefix="agentcut_esp_") as td:
            wav = Path(td) / "voice.wav"
            lang_code = "vi" if voice.lower().startswith("vi") else "en"
            eproc = run_cmd([espeak_bin, "-v", lang_code, "-w", str(wav), clean_text], timeout=90)
            if eproc.returncode != 0 or not wav.is_file():
                raise AgentCutError("E-agentcut-core-004", "espeak-ng synthesis failed.", exit_code=1, detail=eproc.stderr)
            fproc = run_cmd([ffmpeg, "-y", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "192k", str(resolved_out)], timeout=60)
            if fproc.returncode != 0:
                raise AgentCutError("E-agentcut-core-004", "Failed converting espeak audio to mp3.", exit_code=1, detail=fproc.stderr)
    elif chosen not in ("edge",):
        raise AgentCutError("E-agentcut-core-001", "No TTS engine available (install edge-tts or use macOS say / espeak-ng).", exit_code=2)

    meta = probe_media(resolved_out)
    total_dur = max(meta["duration_sec"], 0.5)
    if not segments:
        sents = _split_sentences(clean_text)
        total_chars = sum(max(1, len(s)) for s in sents)
        cursor = 0.0
        for s in sents:
            span = total_dur * (max(1, len(s)) / total_chars)
            segments.append({"start": round(cursor, 3), "end": round(cursor + span, 3), "text": s})
            cursor += span

    write_srt(segments, srt_out, *protected)
    payload = {
        "ok": True,
        "command": "voice",
        "provider": used_provider,
        "voice": voice,
        "audio_path": str(resolved_out),
        "srt_path": str(srt_out),
        "duration_sec": meta["duration_sec"],
        "segment_count": len(segments),
        "segments": segments,
    }
    safe_write_text(json_out, json.dumps(payload, indent=2, ensure_ascii=False) + "\n", *protected)
    return payload
