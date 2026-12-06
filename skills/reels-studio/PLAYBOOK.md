# Reels Studio v3.0 Production Playbook (MIT)

Concise end-to-end recipes for AI coding agents (**Antigravity, Codex, Claude Code, DSH**) across all **24 active modules (66 CLI commands, 42 MCP tools)**.

## Recipe V3: Multi-Format, Voice B-Roll, Zero-Token Editor, Vault/Secret-Guard & Agent Bridge
```bash
# 1. Bind Skill + MCP natively into Antigravity, Codex and Claude Code
reels agent bind --target all
reels agent status

# 2. Export 5 aspect ratios + mp4/webm/srt/ass/capcut/zip in one pass
reels export-multi ./master.mp4 --out-dir ./work/multi --ratios 9:16,16:9,1:1,4:5 --fit pad-blur --formats mp4,srt,capcut,zip

# 3. Insert B-roll anchored to spoken Vietnamese phrase (accent-insensitive, no manual timestamps)
reels insert-broll ./talk.mp4 --subs ./talk.srt --phrase "ba buoc tang don" --broll ./broll.mp4 --mode full --out ./work/with-broll.mp4

# 4. Conservative stutter/silence trim preserving uncertain speech (--cut-confidence 0.85)
reels safe-cut ./talk.mp4 --subs ./talk.srt --cut-confidence 0.85 --out ./work/safe.mp4

# 5. Zero-Token Live Param Studio (0 LLM tokens, 0 prompts) + 132 FX + 35 Explainer Styles
reels fx ls --category data_charts
reels styles ls
reels theme-swap --project ./work --theme coral-gradient --title "3 BƯỚC TĂNG ĐƠN" --text-x 50 --text-y 18 --apply-video ./work/safe.mp4 --out ./work/themed.mp4

# 6. Specialized Pipelines: Product A/B/C, Prompt-Injection-Safe Doc Video, Privacy Screen-Edit, Podcast Viz, Dub, Channel, 6-Criteria Score
reels product-video --name "Gói AI Agent" --price "990k" --framework pas --variants 3 --out ./work/product-plan.json
reels doc-video --input ./article.md --out ./work/doc-sb.json
reels screen-edit --screen ./demo.mp4 --webcam ./cam.mp4 --aspect 9:16 --auto-mask-corners --out ./work/screen-clean.mp4
reels podcast-viz ./episode.wav --style waves --aspect 9:16 --out ./work/podcast-viz.mp4
reels dub ./master.mp4 --dub-audio ./en-dub.wav --duck-orig 0.15 --out ./work/en-master.mp4
reels channel --niche "AI tự động hóa" --days 7 --out ./work/channel
reels score ./work/themed.mp4 --target-sec 30

# 7. AES-256-GCM Key Vault (0600, rotating slots), BudgetGuard, Secret-Guard & Resumable Batch
printf '%s' "$API_KEY" | reels vault set OPENAI_API_KEY
reels vault rotate OPENAI_API_KEY
reels budget set --monthly 50 --per-video 5
reels budget check --estimated 1.5
reels secret-scan . --fail-on-hit
reels batch-resume --manifest ./work/batch.json --state ./work/state.json --resume

# 8. Open Local Studio (16 Workspaces: Zero-Token Editor + 1-Click Agent Dispatch)
reels studio --project ./work --port 7717
```

## Recipe 0: Talking-Head Pro, Livestream GTA Split-Screen & Remotion/HyperFrames Hybrid (v2.4)
```bash
# 1. Talking-Head auto jump-cut + alternating 1.12x punch-in zoom + SDR color grade + -14 LUFS
reels talking-head ./raw-talk.mp4 --out ./work/talk-pro.mp4 --mode punch --punch-zoom 1.12 --lut crisp --hook "3 BƯỚC DỰNG NHANH"

# 2. Detect top high-energy viral moments from a long video/livestream (no transcript needed)
reels highlight-peaks ./livestream.mp4 --top 3 --clip-sec 30 --out ./work/peaks.json

# 3. Viral GTA / Gameplay split-screen 9:16 (loops bottom gameplay automatically, or generates ambient motion if omitted)
reels split-gta ./livestream.mp4 --bottom ./gta-parkour.mp4 --top-crop facecam-tl --ratio 50/50 --start 120 --end 155 --title "PHA XỬ LÝ KHÓ TIN" --out ./work/gta-short.mp4

# 4. 1-command Long-to-Shorts Factory (extract + reframe top 3 clips)
reels atomize ./livestream.mp4 --out-dir ./work/shorts --top 3 --clip-sec 25 --layout gta --bottom ./gta-parkour.mp4

# 5. Generate 10 Vietnamese 3s A/B hooks + 7-day 40/30/20/10 calendar + 6 industry templates + Remotion/HyperFrames export
reels hooks --topic "Bán hàng bằng AI Agent" --niche "chủ shop online" --out ./work/hooks.json
reels marketing-kit ls
reels marketing-kit scaffold san-pham-ads --topic "Combo Cà Phê" --out ./work/ads-01
reels remotion-bridge --plan ./work/sb/storyboard.json --out ./work/remotion-app --format remotion
```

## Recipe 1: Fast Talking-Head Post-Production (Cut Silence -> Voice Enhance -> Mobile Copy)
```bash
# 1. Validate Vietnamese script before recording (hook <= 8 words, caption length, claim guard)
reels vi-script --text @script.txt --target-sec 45

# 2. Trim dead air cleanly without re-recording
reels cut-silence ./raw-talk.mp4 --out ./work/tight.mp4 --noise -35 --min-silence 0.45 --pad 0.08

# 3. Studio voice chain (highpass + compressor + EQ + 2-pass linear -14 LUFS, preserves video stream)
reels audio-enhance ./work/tight.mp4 --out ./work/clean.mp4 --preset podcast --lufs -14

# 4. Export lightweight <20 MB mobile copy for Zalo/Telegram/AirDrop preview
reels mobile-copy ./work/clean.mp4 --out ./work/preview-zalo.mp4 --max-mb 20 --max-width 720
```

## Recipe 2: 1-Command Auto-Edit + CapCut Desktop Export (0 API Keys)
```bash
# List all 8 viral concepts (podcast-2face, text-reel-6s, dictionary-series, receipt-story, three-levels, tiny-text-zoom, motion-comic, illustrated-explainer)
reels concept ls

# Run full local edit on a folder of raw clips/images: DSP bed+SFX -> compose (-14 LUFS) -> deliver (12-frame contact sheet) -> QC -> CapCut draft
reels auto-edit ./raw-clips \
  --out ./work/auto-ep01 \
  --concept illustrated-explainer \
  --title "3 STEPS TO SHIP FASTER" \
  --bpm 116 --duration 12 --aspect 9:16 --capcut

# Or scaffold a concept HTML/SRT/timeline workspace first
reels concept scaffold dictionary-series --topic "Vibe Coding" --out ./work/dict-01 --episode 1 --lang vi
```

## Recipe 3: Bounded-Concurrency Batch Pipeline (RAM-Safe for 8 GB Laptops)
```bash
# Preview job queue without running FFmpeg
reels batch --manifest ./work/batch.json --concurrency 2 --dry-run

# Execute manifest with bounded concurrency (1..4, default 2) and per-job error isolation
reels batch --manifest ./work/batch.json --concurrency 2
```

## Recipe 4: Multi-Model AI Storyboard + Image/Video Hub
```bash
# 1. Generate deterministic storyboard.json + character-sheet.json
reels storyboard --topic "AI Video Crew" --out ./work/sb --scenes 5 --aspect 9:16 --lang vi

# 2. Check available swappable providers (pollinations = free 0-key; openai-compat/gemini/fal/openrouter = BYOK)
reels image ls
reels video-ai ls

# 3. Preview request cleanly with --dry-run, then generate plates
reels image create --prompt "Editorial studio shot, warm rim light" --out ./work/plate-01.png --provider pollinations --aspect 9:16 --dry-run
reels video-ai create --prompt "Smooth dolly reveal of desk studio" --out ./work/shot-01.mp4 --provider veo --duration 5 --dry-run
```

## Recipe 5: Podcast 2-Face Viral Shorts (16:9 -> 9:16)
```bash
reels inspect podcast.mp4 --out-dir ./work/qc
reels transcribe podcast.mp4 --out ./work/stt --srt-in podcast.srt
reels viral-score ./work/stt/transcript.json --top 3 --min-sec 15 --max-sec 60 --out ./work/picks.json

reels split-podcast podcast.mp4 \
  --out ./work/short-01.mp4 --start 12 --end 45 --layout split-2face \
  --subs ./work/stt/transcript.srt --style hormozi --highlight "secret,mistake,free" \
  --title "3 MISTAKES KILLING RETENTION"

reels check ./work/short-01.mp4 --size 1080x1920 --fps 30 --lufs -14
reels deliver ./work/short-01.mp4 --out ./work/final-01.mp4
```

## Recipe 6: B-Roll + Offline DSP Synth Reels + Privacy Redaction + Local Studio + VPS Offload
```bash
reels broll "tokyo night street" --source wikimedia --limit 4 --download ./work/broll
reels synth bed --out ./work/bed.wav --duration 20 --bpm 116 --seed reel-tokyo --key Am
reels synth sfx --name whoosh --out ./work/whoosh.wav --duration 0.6
reels mix --plan ./work/mix.json --out ./work/master.wav
reels compose --plan ./work/timeline.json --out ./work/reel.mp4 --aspect 9:16
reels capcut export --plan ./work/timeline.json --out ./work/capcut-draft --name "TokyoReel"

reels redact apply --input ./work/demo.mp4 --regions 40,40,300,120 --out ./work/demo-clean.mp4 --project ./work
reels redact gate --project ./work --files ./work/demo-clean.mp4
reels review stamp --project ./work --gate B --author editor --reviewer producer --files ./work/final-01.mp4

# Open Local Review Studio (127.0.0.1 + token, Safe-Zone 9:16 HUD, Pin Scrubber, Space/Arrows/P shortcuts)
reels studio --project ./work --port 7717

# Offload heavy renders to Linux VPS
reels remote --host vps-cloud --upload ./raw-podcast.mp4 \
  --remote-workdir reels-studio-jobs/ep01 \
  --cmd "split-podcast raw-podcast.mp4 --out short.mp4 --layout split-2face" \
  --pull short.mp4 --pull-dir ./out
```
