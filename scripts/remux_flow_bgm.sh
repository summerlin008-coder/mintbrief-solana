#!/usr/bin/env bash
set -euo pipefail

# One-click BGM remux helper for MintBrief V5 demo video.
# Mixes an original Google Flow Music track softly (-18 dB ducked under voiceover)
# into ../mintbrief_demo.mp4 without re-encoding the H.264 video stream.

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-flow-bgm.mp3|wav> [output_mp4]" >&2
  exit 1
fi

BGM_PATH="$1"
if [ ! -f "$BGM_PATH" ]; then
  echo "Error: BGM file not found: $BGM_PATH" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKSPACE_ROOT="$(cd "$REPO_ROOT/.." && pwd)"
SRC_MP4="$WORKSPACE_ROOT/mintbrief_demo.mp4"
OUT_MP4="${2:-$WORKSPACE_ROOT/mintbrief_demo.mp4}"

if [ ! -f "$SRC_MP4" ]; then
  echo "Error: Source demo video not found at $SRC_MP4" >&2
  exit 1
fi

FFMPEG_BIN="${FFMPEG_BIN:-$(command -v ffmpeg || true)}"
if [ -z "$FFMPEG_BIN" ]; then
  FFMPEG_BIN="$(node -e "try{console.log(require('ffmpeg-static'))}catch{}" 2>/dev/null || true)"
fi
if [ -z "$FFMPEG_BIN" ]; then
  FFMPEG_BIN="$(find "$HOME/.gemini/antigravity/brain" -name ffmpeg -type f 2>/dev/null | head -n 1 || true)"
fi
if [ -z "$FFMPEG_BIN" ] || [ ! -x "$FFMPEG_BIN" ]; then
  echo "Error: ffmpeg binary not found in PATH or ffmpeg-static." >&2
  exit 1
fi

TMP_OUT="${OUT_MP4%.mp4}.bgm_tmp.mp4"

# Get exact video duration in seconds
DURATION_SEC="$({ "$FFMPEG_BIN" -i "$SRC_MP4" 2>&1 || true; } | sed -n 's/.*Duration: \([0-9]*\):\([0-9]*\):\([0-9.]*\).*/\1 \2 \3/p' | head -n 1 | awk '{printf "%.2f", ($1*3600)+($2*60)+$3}')"
FADE_START="$(awk -v d="$DURATION_SEC" 'BEGIN{s=d-3.2; if(s<0)s=0; printf "%.2f", s}')"

"$FFMPEG_BIN" -y \
  -i "$SRC_MP4" \
  -stream_loop -1 -i "$BGM_PATH" \
  -filter_complex "[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=1.0,asplit=2[vo_sc][vo_mix];[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${DURATION_SEC},afade=t=in:st=0:d=1.2,afade=t=out:st=${FADE_START}:d=3.0,volume=0.14[bgm];[bgm][vo_sc]sidechaincompress=threshold=0.03:ratio=3.5:attack=40:release=350[ducked];[vo_mix][ducked]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]" \
  -map 0:v:0 \
  -map "[aout]" \
  -c:v copy \
  -c:a aac \
  -b:a 192k \
  -ar 48000 \
  -ac 2 \
  -movflags +faststart \
  "$TMP_OUT"

mv "$TMP_OUT" "$OUT_MP4"
echo "Remixed Flow BGM cleanly -> $OUT_MP4"
