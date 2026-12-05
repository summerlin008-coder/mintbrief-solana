#!/usr/bin/env bash
set -euo pipefail

# One-click upgrade script to swap fallback TTS/visuals with Gemini Multimodal Media
# (Lyria 3.5 original music, Gemini 3.8 Flash TTS, and Gemini Omni 1.2 Flash motion clips)
# once GEMINI_API_KEY is configured in the user's environment or `gemini-api configure`.

if ! command -v gemini-api >/dev/null 2>&1; then
  echo "Error: gemini-api CLI not found in PATH." >&2
  exit 1
fi

if ! gemini-api whoami -o json 2>/dev/null | grep -q '"api_key"'; then
  if [ -z "${GEMINI_API_KEY:-}" ]; then
    echo "GEMINI_API_KEY is unset. Run: export GEMINI_API_KEY=... or gemini-api configure --api-key ..." >&2
    exit 1
  fi
fi

OUT_DIR="${1:-./media_gemini_upgrade}"
mkdir -p "$OUT_DIR"

echo "1/4 Generating Lyria 3.5 minimal ambient score..."
gemini-api music "Minimalist precision dark-terminal ambient synth pulse at 96 BPM, crisp muted sub-bass and clean glass plucks, no vocals, suitable behind technical product narration" \
  -m lyria-3.5 --out "$OUT_DIR/mintbrief_score.wav"

echo "2/4 Generating Gemini 3.8 Flash TTS narration..."
gemini-api tts "MintBrief is a zero-hallucination Solana research agent powered by CoinGecko API and Solana RPC. Ambiguous tickers never trigger guesswork. Every metric opens exact JSONPath and slot provenance, and missing data yields an explicit refusal." \
  -m gemini-3.8-flash-tts --voice Kore --out "$OUT_DIR/mintbrief_vo.wav"

echo "3/4 Generating Gemini Nano Banana 2.1 upgraded keyframe..."
gemini-api image "Sleek dark obsidian fintech terminal monitor showcasing crisp teal hexagonal blockchain verification seal and clean tabular data ledger, ultra-sharp minimalist studio lighting, 16:9" \
  -m gemini-nano-banana-2.1 --aspect-ratio 16:9 --image-size 2K --out "$OUT_DIR/mintbrief_keyframe.png"

echo "4/4 Generating Gemini Omni 1.2 Flash 16:9 intro clip..."
gemini-api video "Smooth architectural camera glide over an obsidian dark cryptographic ledger surface with crisp teal hexagonal verification seal snapping into focus, subtle volumetric depth, no text" \
  -m gemini-omni-1.2-flash --aspect-ratio 16:9 --resolution 1080p --out "$OUT_DIR/mintbrief_intro.mp4"

echo "Gemini media assets generated in $OUT_DIR. Re-mux with mintbrief_demo.mp4 using ffmpeg."
