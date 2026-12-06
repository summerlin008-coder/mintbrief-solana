# MintBrief — Zero-Hallucination Solana Research Agent

> **Data by CoinGecko API** ([coingecko.com/en/api](https://www.coingecko.com/en/api)) · On-chain DEX liquidity data via [GeckoTerminal](https://www.geckoterminal.com) · Built for Superteam Earn Long Tail Hackathon (Track 2: AI Agents) · Live Demo: [summerlin008-coder.github.io/mintbrief-solana](https://summerlin008-coder.github.io/mintbrief-solana/) · Demo Video: [youtu.be/seEUCxoqB8Q](https://youtu.be/seEUCxoqB8Q)

MintBrief is a deterministic, citation-bound Solana token research workbench designed to eliminate the three failure modes of generic crypto AI agents: guessing the wrong token mint on ticker collisions, emitting ungrounded numeric claims, and fabricating missing long-tail metrics.

---

## Key Capabilities

1. **Explicit Mint Address Disambiguation Gate (`EXACT_SYMBOL` / `NAME_CONTAINS` + Pre-Lock Preview)**
   When a user searches by ticker or natural prompt (e.g., `TRUMP`, `SOL`, `PENGU`) and multiple Solana SPL mints match, MintBrief refuses to guess and opens an interactive verification table displaying each candidate's exact Base58 Mint Address, CoinGecko ID mapping status, pool reserve USD, 24h DEX volume, `Vol/Res` turnover signals, and DEX venue with candidate provenance `Preview` until the user explicitly locks 1 or 2 mints.
2. **Run-Scoped Agent Execution Trace & Formula-Bound Derived Insights**
   Every run instruments each query-parse, CoinGecko Onchain/v3 REST or optional Streamable HTTP MCP bridge call, and Solana RPC step with latency, cache status, and MCP SDK parity snippets, alongside formula-bound derived insights (`Reserve/MCap Proxy`, `24h DEX Turnover` gated to `SOLANA_DEX` scope, `Implied Float & Overhang`, deduplicated `Sampled Venue HHI`, and `Authority & Depth Posture`).
3. **Field-Level Clickable Provenance Inspector & Strict Missing-Data Refusal Gate**
   Every numeric claim, metric tile, pool depth SVG bar, and SPL authority badge binds to an immutable `EvidenceSpan` displaying source transport, sanitized endpoint URL, exact JSONPath / operands, raw extracted payload value (`Expand / Copy`), UTC fetch timestamp, Solana RPC slot, and redacted request summary. Missing Market Cap (`market_cap_usd: null`), RPC failures, or MCP tool errors never fabricate values or misattribute REST prices to MCP — emitting explicit structured `RefusalItem` codes (`UNVERIFIED_MARKET_CAP`, `ASYMMETRIC_COMPARISON`, `RPC_UNAVAILABLE`, `UPSTREAM_RATE_LIMIT`, `SCOPE_MISMATCH_OR_ZERO_DENOM`).
4. **Deterministic 14-Case Adversarial Eval Harness (`src/engine/evalHarness.ts` + 14 Vitest Suites)**
   Benchmarks MintBrief against a deterministic simulated ticker-guessing heuristic across 14 adversarial scenarios (with 14/14 faithful offline Replay in the browser):
   - Numeric Claim Evidence Coverage: **`100.0%`** (vs `0.0%` Simulated Heuristic)
   - Ambiguous Ticker Mis-Selections: **`0`** (vs `4` Simulated Heuristic)
   - Missing-Data / Unsupported Fabrications: **`0`** (vs `8` Simulated Heuristic)

---

## Screenshots

| Mint Disambiguation Gate (`TRUMP`) | Verified Brief & Field Provenance (`BONK`) |
|---|---|
| ![Mint Disambiguation Gate](./docs/screenshots/disambiguation.png) | ![Verified Brief and Provenance](./docs/screenshots/verified_brief.png) |

| 14-Case Eval Harness | Mobile Responsive Workbench (`390x844`) |
|---|---|
| ![Eval Harness](./docs/screenshots/eval_harness.png) | ![Mobile View](./docs/screenshots/mobile_view.png) |

---

## How CoinGecko API Is Used

- **Disambiguation Search**: Queries `/search/pools?query={ticker}&network=solana&include=base_token,quote_token,dex` via CORS-enabled GeckoTerminal CoinGecko Onchain v2 (or `/api/v3/onchain/search/pools` when the user configures an optional CoinGecko Demo/Pro API key).
- **Deep Token & Pool Valuation**: Queries `/networks/solana/tokens/{mint}?include=top_pools` and `/api/v3/simple/token_price/solana` for spot price, circulating market cap (nullable), FDV, total pool reserve USD, 24h DEX volume, and pool breakdown.
- **CoinGecko MCP Server Support**: MintBrief includes `npm run mcp:probe` (`scripts/mcp_probe.mjs`), verifying live `Mcp-Session-Id` Streamable HTTP handshake and `execute` tool queries against `https://mcp.api.coingecko.com/mcp` for CLI/agent runtimes, while browser sessions use CORS-enabled REST endpoints directly and display MCP SDK parity code per field.
- **Mandatory Attribution**: Prominently displays **Data by CoinGecko API** linking to `https://www.coingecko.com/en/api` in the top navigation bar, footer, and exported Markdown/JSON briefs.

## How Solana Is Used

- **Strict Base58 Mint Verification**: Validates 32–44 character Base58 Solana Mint Addresses (`src/engine/solanaAddress.ts`) and parses multi-mint comparison prompts.
- **Live Solana Mainnet RPC (`getAccountInfo` `jsonParsed`)**: Directly inspects SPL Mint Accounts on-chain to verify `mintAuthority`, `freezeAuthority`, `decimals`, `supply`, and the live `context.slot` without relying on centralized third-party risk scores.
- **Read-Only Wallet Holding Proof (`getTokenAccountsByOwner`)**: Connects Phantom/Solflare (`window.solana`) or accepts any Base58 wallet address to verify live SPL holdings of the locked mint at the current Solana slot.

---

## Quick Start

```bash
npm install
cp .env.example .env   # optional: add VITE_COINGECKO_API_KEY or custom VITE_SOLANA_RPC_URL
npm run test           # runs 14 Vitest tests including all 14 deterministic eval cases & async guards
npm run verify:truth   # scans src/ & tests/ for leaked keys, placeholders, and provenance compliance
npm run mcp:probe      # verifies live CoinGecko Streamable HTTP MCP endpoint in Node
npm run dev            # starts local Vite dev server
npm run build          # static GitHub Pages-compatible build (base: './') in dist/
```

---

## Audit & Media Tooling

- [Cross-Model Review Log (`GPT-6.2 Astra × Gemini 4 Neon`, V3 -> V4 -> V5)](./docs/CROSS_MODEL_REVIEW.md)
- [Media Studio Spec (Google Flow Music + Google AI Studio Prompts)](./docs/MEDIA_STUDIO_SPEC.md)
- `./scripts/remux_flow_bgm.sh <flow_bgm.mp3|wav>` — non-destructively duck-mixes a custom soundtrack underneath voiceover in `mintbrief_demo.mp4` while preserving the closing 5s end card.
- `./scripts/upgrade_with_gemini_media.sh` — optional Gemini API CLI media pipeline helper (`lyria-3.5`, `gemini-3.8-flash-tts`, `gemini-nano-banana-2.1`, `gemini-omni-1.2-flash`).
