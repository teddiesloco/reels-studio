"""End-to-end contract tests for AgentCut CLI using real FFmpeg/FFprobe renders."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from agentcut.cli import main


def _run_cli(argv: list[str], capsys: pytest.CaptureFixture[str]) -> tuple[int, dict]:
    rc = main(argv)
    captured = capsys.readouterr()
    lines = [l for l in captured.out.splitlines() if l.strip()]
    assert len(lines) == 1, f"Expected single-line JSON stdout per AMP-001, got {len(lines)} lines"
    data = json.loads(lines[0])
    return rc, data


@pytest.fixture(scope="module")
def sample_media(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    """Generate real dual-speaker horizontal 1920x1080 podcast video, image, audio, and SRT via FFmpeg."""
    root = tmp_path_factory.mktemp("agentcut_media")
    podcast = root / "podcast_2face.mp4"
    # Left half royal blue (#1D4ED8), right half warm amber (#D97706), with sine voice audio
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=#1D4ED8:s=960x1080:d=4:r=30",
            "-f",
            "lavfi",
            "-i",
            "color=c=#D97706:s=960x1080:d=4:r=30",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=4:sample_rate=48000",
            "-filter_complex",
            "[0:v][1:v]hstack=inputs=2[v]",
            "-map",
            "[v]",
            "-map",
            "2:a",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            str(podcast),
        ],
        check=True,
        capture_output=True,
    )

    still = root / "scene.png"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=#0F766E:s=1080x1920:d=1",
            "-frames:v",
            "1",
            str(still),
        ],
        check=True,
        capture_output=True,
    )

    bgm = root / "bgm.mp3"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=220:duration=3:sample_rate=48000",
            "-c:a",
            "libmp3lame",
            str(bgm),
        ],
        check=True,
        capture_output=True,
    )

    srt = root / "podcast.srt"
    srt.write_text(
        "1\n00:00:00,000 --> 00:00:01,800\nTại sao 90% kênh Shorts thất bại?\n\n"
        "2\n00:00:01,800 --> 00:00:03,800\nBí mật là chia 2 mặt podcast giữ mắt xem 10x!\n",
        encoding="utf-8",
    )

    return {"root": root, "podcast": podcast, "still": still, "bgm": bgm, "srt": srt}


def test_doctor_and_probe(sample_media: dict[str, Path], capsys: pytest.CaptureFixture[str]) -> None:
    rc, doc = _run_cli(["doctor"], capsys)
    assert rc == 0 and doc["ok"] is True
    assert doc["capabilities"]["core_render"] is True

    rc, pr = _run_cli(["probe", str(sample_media["podcast"])], capsys)
    assert rc == 0 and pr["ok"] is True
    assert pr["video"]["width"] == 1920 and pr["video"]["height"] == 1080

    rc_err, err = _run_cli(["probe", str(sample_media["root"] / "missing.mp4")], capsys)
    assert rc_err == 2 and err["error"] == "E-agentcut-core-002"


def test_ingest_transcribe_and_viral_score(
    sample_media: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    work = tmp_path / "work"
    rc, ing = _run_cli(["ingest", str(sample_media["podcast"]), "--out", str(work), "--frames", "2"], capsys)
    assert rc == 0 and ing["ok"] is True and ing["count"] == 1
    assert Path(ing["index_path"]).is_file()
    assert len(ing["items"][0]["sample_frames"]) == 2

    rc, tr = _run_cli(
        ["transcribe", str(sample_media["podcast"]), "--out", str(work), "--srt-in", str(sample_media["srt"])],
        capsys,
    )
    assert rc == 0 and tr["ok"] is True and tr["segment_count"] == 2

    # Build longer synthetic transcript for ranking test
    long_tr = work / "long_transcript.json"
    long_tr.write_text(
        json.dumps(
            {
                "segments": [
                    {"start": 0.0, "end": 12.0, "text": "Chào mọi người hôm nay thời tiết khá ổn."},
                    {"start": 12.0, "end": 26.0, "text": "Tại sao 90% người làm AI thất bại? Bí mật 10x nằm ở đây!"},
                    {"start": 26.0, "end": 40.0, "text": "Đừng bao giờ bỏ qua 3 sai lầm đốt triệu đô này."},
                ]
            }
        ),
        encoding="utf-8",
    )
    cand_out = work / "candidates.json"
    rc, vs = _run_cli(
        ["viral-score", str(long_tr), "--out", str(cand_out), "--top", "2", "--min-sec", "10", "--max-sec", "30"],
        capsys,
    )
    assert rc == 0 and vs["ok"] is True and vs["count"] >= 1
    # Top candidate must beat the plain greeting
    assert vs["candidates"][0]["start"] >= 12.0
    assert cand_out.is_file()

    rc_bad, bad = _run_cli(["viral-score", str(long_tr), "--min-sec", "60", "--max-sec", "10"], capsys)
    assert rc_bad == 2 and bad["error"] == "E-agentcut-core-003"


def test_split_podcast_2face_real_render_and_qc(
    sample_media: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    out_mp4 = tmp_path / "podcast_short.mp4"
    rc, res = _run_cli(
        [
            "split-podcast",
            str(sample_media["podcast"]),
            "--start",
            "0",
            "--end",
            "3.5",
            "--layout",
            "split-2face",
            "--subs",
            str(sample_media["srt"]),
            "--style",
            "hormozi",
            "--highlight",
            "90%,10x",
            "--title",
            "BI MAT PODCAST",
            "--out",
            str(out_mp4),
        ],
        capsys,
    )
    assert rc == 0 and res["ok"] is True
    assert out_mp4.is_file() and Path(res["provenance"]).is_file()
    assert isinstance(res["face_tracking"], str)
    assert res["face_tracking"] in ("opencv-haar", "fallback")
    assert isinstance(res["face_tracking_detail"], dict)
    assert res["video"]["width"] == 1080 and res["video"]["height"] == 1920
    assert res["video"]["video_codec"] == "h264" and res["video"]["has_audio"] is True

    # Pixel proof: top half (y=480) must be blue-dominant (Speaker 1 left), bottom half (y=1440) red/amber-dominant (Speaker 2 right)
    raw_rgb = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            "0.5",
            "-i",
            str(out_mp4),
            "-frames:v",
            "1",
            "-vf",
            "format=rgb24",
            "-f",
            "rawvideo",
            "-",
        ],
        check=True,
        capture_output=True,
    ).stdout
    assert len(raw_rgb) == 1080 * 1920 * 3
    top_off = (480 * 1080 + 540) * 3
    bot_off = (1440 * 1080 + 540) * 3
    tr, tg, tb = raw_rgb[top_off], raw_rgb[top_off + 1], raw_rgb[top_off + 2]
    br, bg, bb = raw_rgb[bot_off], raw_rgb[bot_off + 1], raw_rgb[bot_off + 2]
    assert tb > tr + 80, f"Expected blue-dominant top half, got RGB=({tr},{tg},{tb})"
    assert br > bb + 80, f"Expected amber-dominant bottom half, got RGB=({br},{bg},{bb})"

    # QC + 12-frame contact sheet
    sheet = tmp_path / "sheet.jpg"
    rc_qc, qc = _run_cli(["qc", str(out_mp4), "--contact-sheet", str(sheet)], capsys)
    assert rc_qc == 0 and qc["passed"] is True
    assert qc["checks"]["is_vertical_9_16"] is True
    assert sheet.is_file() and sheet.stat().st_size > 1000


def test_split_podcast_error_guards(
    sample_media: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    rc_bad, err_bad = _run_cli(
        ["split-podcast", str(sample_media["podcast"]), "--start", "3", "--end", "1", "--out", str(tmp_path / "x.mp4")],
        capsys,
    )
    assert rc_bad == 2 and err_bad["error"] == "E-agentcut-core-003"

    rc_ov, err_ov = _run_cli(
        ["split-podcast", str(sample_media["podcast"]), "--start", "0", "--end", "2", "--out", str(sample_media["podcast"])],
        capsys,
    )
    assert rc_ov == 2 and err_ov["error"] == "E-agentcut-core-005"


def test_compose_sub_and_watermark_rejection(
    sample_media: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    bad_plan = tmp_path / "bad_plan.json"
    bad_plan.write_text(
        json.dumps({"watermark": True, "clips": [{"source": str(sample_media["still"]), "duration": 2}]}),
        encoding="utf-8",
    )
    rc_wm, err_wm = _run_cli(["compose", "--plan", str(bad_plan), "--out", str(tmp_path / "wm.mp4")], capsys)
    assert rc_wm == 2 and err_wm["error"] == "E-agentcut-core-003"

    plan = tmp_path / "edit_plan.json"
    plan.write_text(
        json.dumps(
            {
                "title": "DEMO COMPOSE",
                "subtitle_style": "karaoke",
                "highlight_words": ["Shorts"],
                "voiceover": str(sample_media["bgm"]),
                "music": str(sample_media["bgm"]),
                "music_volume": 0.15,
                "subtitles": str(sample_media["srt"]),
                "clips": [
                    {"source": str(sample_media["podcast"]), "in": 0.0, "out": 1.5, "reason": "hook"},
                    {"source": str(sample_media["still"]), "duration": 1.5, "reason": "b-roll"},
                ],
            }
        ),
        encoding="utf-8",
    )
    out_mp4 = tmp_path / "composed.mp4"
    rc, comp = _run_cli(["compose", "--plan", str(plan), "--aspect", "9:16", "--concept", "broll-story", "--out", str(out_mp4)], capsys)
    assert rc == 0 and comp["ok"] is True
    assert comp["video"]["width"] == 1080 and comp["video"]["height"] == 1920 and comp["video"]["has_audio"] is True

    # Standalone subtitle burn
    sub_out = tmp_path / "subbed.mp4"
    rc_s, sres = _run_cli(["sub", str(out_mp4), "--srt", str(sample_media["srt"]), "--style", "editorial", "--out", str(sub_out)], capsys)
    assert rc_s == 0 and sres["ok"] is True and sub_out.is_file()


def test_remotion_install_skills_and_remote_fail_closed(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    rem_dir = tmp_path / "motion"
    rc, rem = _run_cli(["remotion-init", str(rem_dir), "--template", "hook-intro"], capsys)
    assert rc == 0 and rem["ok"] is True
    assert (rem_dir / "src" / "MainOverlay.tsx").is_file()

    fake_home = tmp_path / "fake_home"
    rc1, inst1 = _run_cli(["install-skills", "--target", "all", "--base-home", str(fake_home)], capsys)
    assert rc1 == 0 and inst1["ok"] is True
    expected_dirs = [
        fake_home / ".claude/skills/agentcut/SKILL.md",
        fake_home / ".codex/skills/agentcut/SKILL.md",
        fake_home / ".agents/skills/agentcut/SKILL.md",
        fake_home / ".gemini/skills/agentcut/SKILL.md",
        fake_home / ".dsh/skills/agentcut/SKILL.md",
    ]
    for p in expected_dirs:
        assert p.is_file()
        assert p.stat().st_size <= 4096  # NFR-agentcut-core-001: <= 4 KB lean skill

    # Idempotent second install
    rc2, inst2 = _run_cli(["install-skills", "--target", "all", "--base-home", str(fake_home)], capsys)
    assert rc2 == 0 and inst2["ok"] is True

    # Remote fail-closed on invalid SSH host -> E-agentcut-core-006
    rc_rem, err_rem = _run_cli(["remote", "--host", "nonexistent-invalid-host-xyz.local", "--cmd", "doctor"], capsys)
    assert rc_rem == 1 and err_rem["error"] == "E-agentcut-core-006"

    # P0 security: reject SSH option injection and remote shell metacharacters
    rc_opt, err_opt = _run_cli(["remote", "--host=-oProxyCommand=id", "--cmd", "doctor"], capsys)
    assert rc_opt == 1 and err_opt["error"] == "E-agentcut-core-006"

    rc_doc_opt, err_doc_opt = _run_cli(["doctor", "--remote=-oProxyCommand=id"], capsys)
    assert rc_doc_opt == 1 and err_doc_opt["error"] == "E-agentcut-core-006"

    rc_cmd, err_cmd = _run_cli(["remote", "--host", "vps-cloud", "--cmd", "sh -c id"], capsys)
    assert rc_cmd == 2 and err_cmd["error"] == "E-agentcut-core-003"

    # P0 security: reject unsafe remote_workdir and pull_remote_path for legacy SCP safety
    rc_wd, err_wd = _run_cli(
        ["remote", "--host", "vps-cloud", "--cmd", "doctor", "--remote-workdir", "/tmp/a;id"],
        capsys,
    )
    assert rc_wd == 2 and err_wd["error"] == "E-agentcut-core-005"

    rc_pl, err_pl = _run_cli(
        ["remote", "--host", "vps-cloud", "--cmd", "doctor", "--pull", "$(id).mp4"],
        capsys,
    )
    assert rc_pl == 2 and err_pl["error"] == "E-agentcut-core-005"

    rc_trv, err_trv = _run_cli(
        ["remote", "--host", "vps-cloud", "--cmd", "doctor", "--pull", "../secret.mp4"],
        capsys,
    )
    assert rc_trv == 2 and err_trv["error"] == "E-agentcut-core-005"

    # P1 security: symlink escape AND hardlink overwrite in install-skills refused with E-agentcut-core-005
    sym_home = tmp_path / "sym_home"
    escape_dir = tmp_path / "outside"
    escape_dir.mkdir()
    (sym_home / ".claude" / "skills").mkdir(parents=True)
    (sym_home / ".claude" / "skills" / "agentcut").symlink_to(escape_dir)
    rc_sym, err_sym = _run_cli(["install-skills", "--target", "claude", "--base-home", str(sym_home)], capsys)
    assert rc_sym == 2 and err_sym["error"] == "E-agentcut-core-005"

    hl_home = tmp_path / "hl_home"
    victim = tmp_path / "victim.txt"
    victim.write_text("KEEP-ME", encoding="utf-8")
    hl_dir = hl_home / ".claude" / "skills" / "agentcut"
    hl_dir.mkdir(parents=True)
    import os as _os

    _os.link(victim, hl_dir / "SKILL.md")
    rc_hl_sk, err_hl_sk = _run_cli(["install-skills", "--target", "claude", "--base-home", str(hl_home)], capsys)
    assert rc_hl_sk == 2 and err_hl_sk["error"] == "E-agentcut-core-005"
    assert victim.read_text(encoding="utf-8") == "KEEP-ME"


def test_security_hardlink_apostrophe_highlight_and_json_parse_errors(
    sample_media: dict[str, Path], tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    import os
    import tempfile
    import urllib.request
    from agentcut import AgentCutError
    from agentcut.assets import _download_file, _redact_text, _redact_url, search_and_download_broll

    # Hardlink overwrite protection (P1)
    hardlink = tmp_path / "hardlink.mp4"
    os.link(sample_media["podcast"], hardlink)
    rc_hl, err_hl = _run_cli(
        ["split-podcast", str(sample_media["podcast"]), "--start", "0", "--end", "2", "--out", str(hardlink)],
        capsys,
    )
    assert rc_hl == 2 and err_hl["error"] == "E-agentcut-core-005"

    # Voice @script input overwrite protection (P1)
    script_file = tmp_path / "my_voice.srt"
    script_file.write_text("Xin chao dai ca.", encoding="utf-8")
    rc_vs, err_vs = _run_cli(
        ["voice", "--text", f"@{script_file}", "--out", str(tmp_path / "my_voice.mp3")],
        capsys,
    )
    assert rc_vs == 2 and err_vs["error"] == "E-agentcut-core-005"
    assert script_file.read_text(encoding="utf-8") == "Xin chao dai ca."

    # Apostrophe in BOTH output path AND TMPDIR + punctuation-bearing highlight keyword '90%' (P1/P2)
    apos_tmp = tmp_path / "it's_tmp"
    apos_tmp.mkdir()
    monkeypatch.setenv("TMPDIR", str(apos_tmp))
    monkeypatch.setattr(tempfile, "tempdir", None)
    apos_out = tmp_path / "it's_podcast.mp4"
    rc_ap, res_ap = _run_cli(
        [
            "split-podcast",
            str(sample_media["podcast"]),
            "--start",
            "0",
            "--end",
            "2",
            "--subs",
            str(sample_media["srt"]),
            "--highlight",
            "90%,10x",
            "--out",
            str(apos_out),
        ],
        capsys,
    )
    assert rc_ap == 0 and res_ap["ok"] is True and apos_out.is_file()
    ass_text = Path(res_ap["ass_path"]).read_text(encoding="utf-8")
    assert r"\c&H0022EEFF&}90%" in ass_text

    # Non-object plan, non-string clip source, and invalid CLI args return structured JSON E-agentcut-core-003 (P1)
    list_plan = tmp_path / "list_plan.json"
    list_plan.write_text("[]", encoding="utf-8")
    rc_lp, err_lp = _run_cli(["compose", "--plan", str(list_plan), "--out", str(tmp_path / "o.mp4")], capsys)
    assert rc_lp == 2 and err_lp["error"] == "E-agentcut-core-003"

    bad_src_plan = tmp_path / "bad_src_plan.json"
    bad_src_plan.write_text(json.dumps({"clips": [{"source": 12345}]}), encoding="utf-8")
    rc_bs, err_bs = _run_cli(["compose", "--plan", str(bad_src_plan), "--out", str(tmp_path / "o2.mp4")], capsys)
    assert rc_bs == 2 and err_bs["error"] == "E-agentcut-core-003"

    bad_hl_plan = tmp_path / "bad_hl_plan.json"
    bad_hl_plan.write_text(
        json.dumps({"highlight_words": False, "clips": [{"source": str(sample_media["still"]), "duration": 1}]}),
        encoding="utf-8",
    )
    rc_bhl, err_bhl = _run_cli(["compose", "--plan", str(bad_hl_plan), "--out", str(tmp_path / "o3.mp4")], capsys)
    assert rc_bhl == 2 and err_bhl["error"] == "E-agentcut-core-003"

    rc_arg, err_arg = _run_cli(["split-podcast"], capsys)
    assert rc_arg == 2 and err_arg["error"] == "E-agentcut-core-003"

    # Compose audio duration must match actual video duration even if clip asks for longer duration (P1)
    short_plan = tmp_path / "short_clip_plan.json"
    short_plan.write_text(
        json.dumps(
            {
                "voiceover": str(sample_media["bgm"]),
                "music": str(sample_media["bgm"]),
                "clips": [{"source": str(sample_media["podcast"]), "in": 2.5, "duration": 9.0}],
            }
        ),
        encoding="utf-8",
    )
    short_out = tmp_path / "short_composed.mp4"
    rc_sc, res_sc = _run_cli(["compose", "--plan", str(short_plan), "--out", str(short_out)], capsys)
    assert rc_sc == 0 and res_sc["ok"] is True
    assert res_sc["video"]["duration_sec"] <= 2.3
    prov_data = json.loads(Path(res_sc["provenance"]).read_text(encoding="utf-8"))
    assert str(sample_media["bgm"].resolve()) in prov_data["inputs"]

    # API key redaction in URLs (userinfo + uppercase HTTPS + apostrophe + access_token + key), IncompleteRead -> 006, close OSError -> 005
    import http.client

    redacted = _redact_url("https://alice:pw123@pixabay.com/api/videos/?key=SECRET123&access_token=TOK999&q=coffee")
    assert "SECRET123" not in redacted and "TOK999" not in redacted and "pw123" not in redacted and "q=coffee" in redacted
    assert "TOK999" not in _redact_text("HTTP Error 403 for HTTPS://u:pw99@ex.test/?q=it's&access_token=TOK999")
    assert "pw99" not in _redact_text("HTTP Error 403 for HTTPS://u:pw99@ex.test/?q=it's&access_token=TOK999")
    adj = _redact_text("'https://one.test/path','HTTPS://o'neil:dummy99@two.test/?token=SEC88'")
    assert "dummy99" not in adj and "SEC88" not in adj

    class _IncompleteResp:
        def __enter__(self) -> "_IncompleteResp":
            return self

        def __exit__(self, *args: object) -> bool:
            return False

        def read(self, _n: int = -1) -> bytes:
            raise http.client.IncompleteRead(b"part", 10)

    monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=60: _IncompleteResp())
    with pytest.raises(AgentCutError) as exc_ir:
        _download_file("https://pixabay.com/api/?key=SECRET123", tmp_path / "dl_ir.mp4")
    assert exc_ir.value.code == "E-agentcut-core-006"
    assert "SECRET123" not in exc_ir.value.message

    class _TimeoutResp:
        def __enter__(self) -> "_TimeoutResp":
            return self

        def __exit__(self, *args: object) -> bool:
            return False

        def read(self, _n: int = -1) -> bytes:
            raise TimeoutError("timed out at https://pixabay.com/api/?key=SECRET123")

    monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=60: _TimeoutResp())
    with pytest.raises(AgentCutError) as exc_info:
        _download_file("https://pixabay.com/api/?key=SECRET123", tmp_path / "dl.mp4")
    assert exc_info.value.code == "E-agentcut-core-006"
    assert "SECRET123" not in exc_info.value.message

    class _OkResp:
        def __init__(self) -> None:
            self.sent = False

        def __enter__(self) -> "_OkResp":
            return self

        def __exit__(self, *args: object) -> bool:
            return False

        def read(self, _n: int = -1) -> bytes:
            if not self.sent:
                self.sent = True
                return b"data"
            return b""

    class _CloseFailFile:
        def write(self, _b: bytes) -> int:
            return len(_b)

        def flush(self) -> None:
            pass

        def close(self) -> None:
            raise OSError("ENOSPC on close")

    monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=60: _OkResp())
    dest_cf = tmp_path / "close_fail.mp4"
    orig_open = Path.open

    def _fake_open(self_p: Path, *a: object, **kw: object) -> object:
        if self_p == dest_cf:
            return _CloseFailFile()
        return orig_open(self_p, *a, **kw)  # type: ignore[arg-type]

    monkeypatch.setattr(Path, "open", _fake_open)
    with pytest.raises(AgentCutError) as exc_cf:
        _download_file("https://ex.test/file.mp4", dest_cf)
    assert exc_cf.value.code == "E-agentcut-core-005"

    monkeypatch.setattr(
        "agentcut.assets._search_wikimedia",
        lambda q, lim: [{"source": "wikimedia", "title": "t", "kind": "image", "url": "https://ex.test/v?token=TOPSECRET"}],
    )
    broll_res = search_and_download_broll("coffee", source="wikimedia", limit=1)
    assert "TOPSECRET" not in broll_res["items"][0]["url"]
