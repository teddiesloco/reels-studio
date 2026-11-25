# Reels Studio v2.0 Production Playbook (MIT)

Concise end-to-end recipes for AI coding agents (Claude Code, Codex, Antigravity, DSH).

## Recipe 1: Podcast 2-Face Viral Shorts (16:9 -> 9:16)
```bash
# 1. Inspect source & import/generate transcript
reels-studio inspect podcast.mp4 --out-dir ./work/qc
reels-studio transcribe podcast.mp4 --out ./work/stt --srt-in podcast.srt

# 2. Rank non-overlapping high-hook windows (15–60s)
reels-studio viral-score ./work/stt/transcript.json --top 3 --min-sec 15 --max-sec 60 --out ./work/picks.json

# 3. Split 2 speakers top/bottom (1080x960 + 1080x960) with center-seam subs & -14 LUFS
reels-studio split-podcast podcast.mp4 \
  --out ./work/short-01.mp4 \
  --start 12 --end 45 \
  --layout split-2face \
  --subs ./work/stt/transcript.srt \
  --style hormozi \
  --highlight "secret,mistake,free" \
  --title "3 MISTAKES KILLING RETENTION"

# 4. Deep QC + final delivery with 12-frame contact sheet
reels-studio check ./work/short-01.mp4 --size 1080x1920 --fps 30 --lufs -14
reels-studio deliver ./work/short-01.mp4 --out ./work/final-01.mp4
```

## Recipe 2: B-Roll + Offline DSP Synth Reels (0 API Keys)
```bash
# 1. Pull free Wikimedia B-roll with automatic credits.json
reels-studio broll "tokyo night street" --source wikimedia --limit 4 --download ./work/broll

# 2. Synthesize deterministic offline music bed + transition SFX
reels-studio synth bed --out ./work/bed.wav --duration 20 --bpm 116 --seed reel-tokyo --key Am
reels-studio synth sfx --name whoosh --out ./work/whoosh.wav --duration 0.6

# 3. Mix voiceover + sidechain-ducked bed + SFX cues
reels-studio mix --plan ./work/mix.json --out ./work/master.wav

# 4. Compose vertical Reel from timeline.json (2-pass linear -14 LUFS, 0 watermark)
reels-studio compose --plan ./work/timeline.json --out ./work/reel.mp4 --aspect 9:16
```

## Recipe 3: Headless Chrome HTML Scenes & Safe-Zones
```bash
# 1. Scaffold transparent 1080x1920 overlay starter
reels-studio motion-init ./work/overlay --template stat-card

# 2. Validate overlay bounding boxes against TikTok/Reels/Shorts danger zones
reels-studio safe-zones --width 1080 --height 1920 --platform universal --boxes ./work/boxes.json

# 3. Capture transparent PNG via Headless Chrome
reels-studio render ./work/overlay/scene.html --out ./work/overlay.png --width 1080 --height 1920
```

## Recipe 4: Privacy Redaction, SHA-256 Review Gates & Local Studio
```bash
# 1. Blur QR/credentials on screen recordings and verify redaction gate
reels-studio redact apply --input ./work/demo.mp4 --regions 40,40,300,120 --out ./work/demo-clean.mp4 --project ./work
reels-studio redact gate --project ./work --files ./work/demo-clean.mp4

# 2. Stamp content-addressed review gates (reviewer must differ from author)
reels-studio review stamp --project ./work --gate B --author editor --reviewer producer --files ./work/final-01.mp4
reels-studio review status --project ./work

# 3. Open local-only Studio (127.0.0.1 + session token) to inspect video & pin comments
reels-studio studio --project ./work --port 7717
```

## Recipe 5: Heavy Render Offload to Linux VPS
```bash
# Upload input, run allowlisted Reels Studio subcommand on VPS, and pull final MP4 back
reels-studio remote \
  --host vps-cloud \
  --upload ./raw-podcast.mp4 \
  --remote-workdir reels-studio-jobs/ep01 \
  --cmd "split-podcast raw-podcast.mp4 --out short.mp4 --layout split-2face" \
  --pull short.mp4 \
  --pull-dir ./out
```
