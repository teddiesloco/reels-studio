# Reels Studio v2.1 Production Playbook (MIT)

Concise end-to-end recipes for AI coding agents (Claude Code, Codex, Antigravity, DSH).

## Recipe 1: 1-Command Auto-Edit + CapCut Desktop Export (0 API Keys)
```bash
# List all 8 viral concepts (podcast-2face, text-reel-6s, dictionary-series, receipt-story, three-levels, tiny-text-zoom, motion-comic, illustrated-explainer)
reels-studio concept ls

# Run full local edit on a folder of raw clips/images: DSP bed+SFX -> compose (-14 LUFS) -> deliver (12-frame contact sheet) -> QC -> CapCut draft
reels-studio auto-edit ./raw-clips \
  --out ./work/auto-ep01 \
  --concept illustrated-explainer \
  --title "3 STEPS TO SHIP FASTER" \
  --bpm 116 --duration 12 --aspect 9:16 --capcut

# Or scaffold a concept HTML/SRT/timeline workspace first
reels-studio concept scaffold dictionary-series --topic "Vibe Coding" --out ./work/dict-01 --episode 1 --lang vi
```

## Recipe 2: Multi-Model AI Storyboard + Image/Video Hub
```bash
# 1. Generate deterministic storyboard.json + character-sheet.json
reels-studio storyboard --topic "AI Video Crew" --out ./work/sb --scenes 5 --aspect 9:16 --lang vi

# 2. Check available swappable providers (pollinations = free 0-key; openai-compat/gemini/fal/openrouter = BYOK)
reels-studio image ls
reels-studio video-ai ls

# 3. Preview request cleanly with --dry-run, then generate plates
reels-studio image create --prompt "Editorial studio shot, cyan rim light" --out ./work/plate-01.png --provider pollinations --aspect 9:16 --dry-run
reels-studio video-ai create --prompt "Smooth dolly reveal of desk studio" --out ./work/shot-01.mp4 --provider veo --duration 5 --dry-run
```

## Recipe 3: Podcast 2-Face Viral Shorts (16:9 -> 9:16)
```bash
reels-studio inspect podcast.mp4 --out-dir ./work/qc
reels-studio transcribe podcast.mp4 --out ./work/stt --srt-in podcast.srt
reels-studio viral-score ./work/stt/transcript.json --top 3 --min-sec 15 --max-sec 60 --out ./work/picks.json

reels-studio split-podcast podcast.mp4 \
  --out ./work/short-01.mp4 --start 12 --end 45 --layout split-2face \
  --subs ./work/stt/transcript.srt --style hormozi --highlight "secret,mistake,free" \
  --title "3 MISTAKES KILLING RETENTION"

reels-studio check ./work/short-01.mp4 --size 1080x1920 --fps 30 --lufs -14
reels-studio deliver ./work/short-01.mp4 --out ./work/final-01.mp4
```

## Recipe 4: B-Roll + Offline DSP Synth Reels + CapCut Export
```bash
reels-studio broll "tokyo night street" --source wikimedia --limit 4 --download ./work/broll
reels-studio synth bed --out ./work/bed.wav --duration 20 --bpm 116 --seed reel-tokyo --key Am
reels-studio synth sfx --name whoosh --out ./work/whoosh.wav --duration 0.6
reels-studio mix --plan ./work/mix.json --out ./work/master.wav
reels-studio compose --plan ./work/timeline.json --out ./work/reel.mp4 --aspect 9:16
reels-studio capcut export --plan ./work/timeline.json --out ./work/capcut-draft --name "TokyoReel"
```

## Recipe 5: Privacy Redaction, SHA-256 Review Gates, Local Studio & VPS Offload
```bash
reels-studio redact apply --input ./work/demo.mp4 --regions 40,40,300,120 --out ./work/demo-clean.mp4 --project ./work
reels-studio redact gate --project ./work --files ./work/demo-clean.mp4
reels-studio review stamp --project ./work --gate B --author editor --reviewer producer --files ./work/final-01.mp4
reels-studio studio --project ./work --port 7717

# Offload heavy renders to Linux VPS
reels-studio remote --host vps-cloud --upload ./raw-podcast.mp4 \
  --remote-workdir reels-studio-jobs/ep01 \
  --cmd "split-podcast raw-podcast.mp4 --out short.mp4 --layout split-2face" \
  --pull short.mp4 --pull-dir ./out
```
