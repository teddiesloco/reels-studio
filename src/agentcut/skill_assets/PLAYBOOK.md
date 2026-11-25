# AgentCut Editing Playbook

## 1. `edit-plan.json` Schema
```json
{
  "title": "3 BI MAT DUNG SHORTS",
  "subtitle_style": "karaoke",
  "highlight_words": ["AI", "viral", "Shorts", "free"],
  "voiceover": "./work/voice.mp3",
  "music": "./work/bgm.mp3",
  "music_volume": 0.14,
  "subtitles": "./work/voice.srt",
  "overlay": null,
  "clips": [
    { "source": "./work/broll/clip_01.mp4", "in": 0.0, "out": 4.0, "reason": "Strong visual hook" },
    { "source": "./work/broll/img_02.jpg", "duration": 3.5, "reason": "Ken Burns explain beat" }
  ]
}
```

## 2. Viral Podcast 2-Face Checklist
- Use `--layout split-2face` for 2-person horizontal podcasts (`16:9` -> top `1080x960` + bottom `1080x960`).
- Subtitles automatically anchor to the center seam (`y=960`) so neither speaker's face is covered.
- Always open with a hook <= 8 words in `--title` and keep total clip length between 22 and 52 seconds.

## 3. Cloud Offload Pattern (`vps-cloud`)
When processing long 1-hour podcasts or batch variants from a lightweight laptop:
```bash
agentcut remote --host vps-cloud --upload ./podcast.mp4 \
  --cmd "split-podcast podcast.mp4 --start 120 --end 165 --layout split-2face --out short.mp4" \
  --pull short.mp4 --pull-dir ./out
```

## 4. Concept Guide
- `podcast-split`: High-contrast Hormozi captions centered on divider seam.
- `broll-story`: Smooth Ken Burns on images + ducked music + narrative voiceover.
- `fast-social`: Faster Ken Burns + 2–3s cuts + bold karaoke highlights.
- `cinematic`: Longer cuts (4–6s), editorial subtitle bar.
- `explainer`: Structured beats with Remotion/HyperFrames visual stat overlays.
