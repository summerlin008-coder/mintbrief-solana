# MintBrief Media Studio Specification (`Google Flow Music.app` & `Google AI Studio.app`)

> Use this specification once desktop GUI (`cua-driver`) is idle to optionally replace synthetic/screen-captured audio & keyframes with studio-generated assets without touching source code.

---

## 1. Original BGM Prompt (`Google Flow Music.app`)
- **Target File Export**: `mintbrief_flow_bgm.wav` (or `.mp3`)
- **Mood / Style**: Precision dark-obsidian forensic terminal ambient electronica — understated, clean, non-fatiguing behind English voiceover.
- **Tempo / Key**: `94 BPM`, `D minor`, steady subtle pulse.
- **Prompt to Paste**:
  > Minimalist precision dark-terminal ambient electronica at 94 BPM in D minor. Clean muted sub-bass pulse, delicate glass marimba/synth plucks, crisp micro-percussion ticks evoking cryptographic verification and live Solana telemetry. Zero vocals, zero heavy drops, transparent mid-range leaving clear room for technical voiceover narration. Duration ~125 seconds.
- **One-Click Audio Remux Command** (ducks BGM gently under existing narration & preserves H.264 video stream without quality loss):
  ```bash
  ./scripts/remux_flow_bgm.sh /path/to/mintbrief_flow_bgm.wav
  ```

---

## 2. Visual Assets (`Google AI Studio.app`)

### A. Cover Thumbnail (`1280×720` — `../mintbrief_thumbnail.png`)
- **Prompt to Paste**:
  > Ultra-crisp dark graphite (`#0A0D10`) 16:9 product showcase banner for "MintBrief — Zero-Hallucination Solana Research Agent". Left side: clean hexagonal teal verification seal (`#14B8A6`), bold Inter white headline "Zero-Hallucination Token Briefs", tabular monospace metric pills (`100% Coverage`, `0 Mint Guesses`, `14/14 Eval`), and crisp "Data by CoinGecko API" badge. Right side: angled sharp obsidian UI frame showing verified Solana DEX liquidity bars and JSONPath provenance inspector. Minimalist Linear-grade hairline borders (`#1E2732`), zero neon gradients.

### B. Closing 5s Branded End Card (`1280×720` — `../mintbrief_endcard.png`)
- **Prompt to Paste**:
  > Minimalist dark obsidian (`#0A0D10`) 16:9 closing end card with centered MintBrief hexagonal teal seal (`#14B8A6`), crisp white wordmark "MintBrief", subtitle "Lock the Mint. Check the Evidence.", three monospace verification chips (`100% Claim Coverage`, `14/14 Adversarial Eval`, `CoinGecko + Solana RPC`), clean repository & live demo plain-text labels (`summerlin008-coder/mintbrief-solana` · `v5.0.0`), and prominent "Data by CoinGecko API" attribution.

### C. Optional Scene Transition Illustration (`1280×720`)
- **Prompt to Paste**:
  > Architectural technical illustration of cryptographic data provenance: three parallel translucent slate-glass telemetry planes (Token Identity Gate, CoinGecko Onchain JSONPath, Solana Slot Proof) snapping cleanly into alignment over a `#0A0D10` obsidian surface with `#14B8A6` teal hairline connectors, no cluttered text.
