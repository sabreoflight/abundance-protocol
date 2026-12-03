#!/usr/bin/env python3
"""Narration for a Mission Abundance social video, from production/social/<slug>.json ("lines").
Brand narrator settings (lessons, teasers, The Weight): Kokoro am_michael, 0.95x; +1 semitone happens in the mix.
Writes voice/<slug>/NN.wav and voice/<slug>/durations.json (the animation timeline is built from it).
Usage: python tools/gen_social_voice.py <slug>
"""
import json, sys
from pathlib import Path

import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = Path(__file__).resolve().parent.parent
slug = sys.argv[1]
spec = json.loads((ROOT / "production" / "social" / f"{slug}.json").read_text(encoding="utf-8"))
out = ROOT / "voice" / slug
out.mkdir(parents=True, exist_ok=True)
kokoro = Kokoro(str(ROOT / "tools" / ".models" / "kokoro-v1.0.int8.onnx"), str(ROOT / "tools" / ".models" / "voices-v1.0.bin"))
durs = []
for i, text in enumerate(spec["lines"], 1):
    audio, sr = kokoro.create(text, voice="am_michael", speed=spec.get("speed", 0.95), lang="en-us")  # meditations run a touch slower
    sf.write(out / f"{i:02d}.wav", audio, sr)
    durs.append(round(len(audio) / sr, 3))
    print(f"{i:02d}.wav {durs[-1]:.2f}s  {text}")
(out / "durations.json").write_text(json.dumps({"lines": spec["lines"], "durations": durs}, indent=1))
