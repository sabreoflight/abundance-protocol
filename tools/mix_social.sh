#!/usr/bin/env bash
# Mix a Mission Abundance social video: narration voice/<slug>/NN.wav (+1 semitone, the brand narrator) placed
# at the "starts" in production/social/<slug>.json, over the soundtrack, music ducked under the voice, loudness
# for social feeds; then muxed onto the silent video. Same treatment as tools/mix_the_weight.sh.
# Usage: tools/mix_social.sh <slug> <soundtrack.wav> <silent.mp4> <out.mp4>
set -euo pipefail
cd "$(dirname "$0")/.."
MUSIC_LEVEL=0.62
PITCH=1.059463
slug="${1:?slug}"; music="${2:?soundtrack.wav}"; video="${3:?silent.mp4}"; out="${4:?out.mp4}"
mapfile -t STARTS < <(node -e "for (const s of require('./production/social/$slug.json').starts) console.log(Math.round(s*1000))")
inputs=(-i "$video" -i "$music"); filters=""; labels=""
for i in "${!STARTS[@]}"; do
  n=$((i+1)); f=$(printf "voice/%s/%02d.wav" "$slug" "$n"); [ -f "$f" ] || { echo "missing $f"; exit 1; }
  inputs+=(-i "$f"); idx=$((i+2)); ms=${STARTS[$i]}
  filters+="[$idx:a]rubberband=pitch=${PITCH},aformat=sample_rates=44100:channel_layouts=stereo,adelay=${ms}|${ms}[v$n];"
  labels+="[v$n]"
done
filters+="${labels}amix=inputs=${#STARTS[@]}:normalize=0:duration=longest,dynaudnorm=f=250:g=15,apad,asplit=2[vo][key];"
filters+="[1:a]volume=${MUSIC_LEVEL}[mus];[mus][key]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[duck];"
filters+="[duck][vo]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95,loudnorm=I=-15:TP=-1.5:LRA=9,aresample=44100[mix]"
ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "$filters" -map 0:v -map "[mix]" -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart "$out"
echo "  -> $out"
