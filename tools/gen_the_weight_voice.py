#!/usr/bin/env python3
"""Generate the narration for the social video "The Weight" with Kokoro TTS, using the
brand narrator settings (same as the 8 lessons and both teasers): am_michael, 0.95x speed,
then +1 semitone in the mix (rubberband).

Script approved by Kennon 2026-12-02. Writes voice/the-weight/NN.wav (one per line, in order)
and voice/the-weight/durations.json, which the animation timeline is built from.
"""
import json
from pathlib import Path

import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "tools" / ".models"
OUT = ROOT / "voice" / "the-weight"
OUT.mkdir(parents=True, exist_ok=True)

LINES = [
    "You know the feeling.",
    "That grinding, sick-to-your-stomach sense that you're falling behind.",
    "That everyone else figured something out, and nobody told you.",
    "The kids need you. Your family is counting on you.",
    "So you push harder. And the harder you push, the harder it gets.",
    "What if it isn't more effort?",
    "Let go of the fight. Your shoulders drop. You can finally breathe.",
    "Five minutes a morning.",
]


def main():
    kokoro = Kokoro(str(MODELS / "kokoro-v1.0.int8.onnx"), str(MODELS / "voices-v1.0.bin"))
    durs = []
    for i, text in enumerate(LINES, 1):
        audio, sr = kokoro.create(text, voice="am_michael", speed=0.95, lang="en-us")
        path = OUT / f"{i:02d}.wav"
        sf.write(path, audio, sr)
        durs.append(round(len(audio) / sr, 3))
        print(f"{path.name} {durs[-1]:.2f}s  {text}")
    (OUT / "durations.json").write_text(json.dumps({"lines": LINES, "durations": durs}, indent=1))


if __name__ == "__main__":
    main()
