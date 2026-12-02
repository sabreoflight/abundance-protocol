#!/usr/bin/env bash
# Mix "The Weight": narration (voice/the-weight/NN.wav, +1 semitone like every Abundance piece) placed at
# the line starts used by production/animations/the_weight.html, over the soundtrack, music ducked under
# the voice (same treatment as tools/mix_teaser_voice.sh). Then muxes the mix onto a silent video.
# Usage: tools/mix_the_weight.sh <soundtrack.wav> <silent.mp4> <out.mp4>
set -euo pipefail
cd "$(dirname "$0")/.."
MUSIC_LEVEL=0.62
PITCH=1.059463   # 2^(1/12), +1 semitone
STARTS=(0.5 3.4 8.6 13.6 17.8 24.6 27.6 33.0)   # must match VO in the_weight.html
music="${1:?soundtrack.wav}"; video="${2:?silent.mp4}"; out="${3:?out.mp4}"
inputs=(-i "$video" -i "$music"); filters=""; labels=""
for i in "${!STARTS[@]}"; do
  n=$((i+1)); f=$(printf "voice/the-weight/%02d.wav" "$n"); [ -f "$f" ] || { echo "missing $f"; exit 1; }
  ms=$(node -e "console.log(Math.round(${STARTS[$i]}*1000))")
  inputs+=(-i "$f"); idx=$((i+2))
  filters+="[$idx:a]rubberband=pitch=${PITCH},aformat=sample_rates=44100:channel_layouts=stereo,adelay=${ms}|${ms}[v$n];"
  labels+="[v$n]"
done
filters+="${labels}amix=inputs=${#STARTS[@]}:normalize=0:duration=longest,dynaudnorm=f=250:g=15,apad,asplit=2[vo][key];"
filters+="[1:a]volume=${MUSIC_LEVEL}[mus];[mus][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[duck];"
# loudness for social feeds (TikTok/Reels/Shorts play around -14 LUFS): -15 integrated, -1.5 dB true peak
filters+="[duck][vo]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95,loudnorm=I=-15:TP=-1.5:LRA=9,aresample=44100[mix]"
ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "$filters" -map 0:v -map "[mix]" -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart "$out"
echo "  -> $out"
