# MintBrief — Zero-Hallucination Solana Research Agent

> **Data by CoinGecko API** ([coingecko.com/en/api](https://www.coingecko.com/en/api)) · On-chain DEX liquidity data via [GeckoTerminal](https://www.geckoterminal.com) · Built for Superteam Earn Long Tail Hackathon (Track 2: AI Agents)

MintBrief is a deterministic, citation-bound Solana token research workbench designed to eliminate the three failure modes of generic crypto AI agents: guessing the wrong token mint on ticker collisions, emitting ungrounded numeric claims, and fabricating missing long-tail metrics.

---

## Key Capabilities

1. **Explicit Mint Address Disambiguation Gate**
   When a user searches by ticker or natural prompt (e.g., `TRUMP`, `SOL`, `PENGU`) and multiple Solana SPL mints match, MintBrief refuses to guess and opens a verification table displaying each candidate's exact Base58 Mint Address, CoinGecko ID mapping status, pool reserve USD, 24h DEX volume, and DEX venue until the user explicitly locks 1 or 2 mints.
2. **Field-Level Clickable Provenance Inspector**
   Every numeric claim, metric tile, pool depth SVG bar, and SPL authority badge binds to an immutable `EvidenceSpan` displaying the source transport, sanitized endpoint URL, exact JSON field path, raw extracted payload value, UTC fetch timestamp, Solana RPC slot, redacted request summary, and CoinGecko MCP SDK parity snippet.
3. **Strict Missing-Data Refusal Gate**
   Long-tail tokens frequently return `market_cap_usd: null` or hit upstream `429` limits. MintBrief never substitutes FDV for Market Cap and never falls back silently to mock fixtures — missing values produce explicit `RefusalItem` blocks with structured reason codes (`UNVERIFIED_MARKET_CAP`, `ASYMMETRIC_COMPARISON`, `RPC_UNAVAILABLE`, `UPSTREAM_RATE_LIMIT`).
4. **Deterministic 14-Case Adversarial Eval Harness (`src/engine/evalHarness.ts` + Vitest)**
   Benchmarks MintBrief against a naive ticker-guessing baseline across 14 adversarial scenarios:
   - Numeric Claim Evidence Coverage: **`100.0%`** (vs `38.5%` baseline)
   - Ambiguous Ticker Mis-Selections: **`0`** (vs `4` baseline)
   - Missing-Data / Unsupported Fabrications: **`0`** (vs `6` baseline)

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
npm run test           # runs 9 Vitest suites including all 14 deterministic eval cases
npm run verify:truth   # scans src/ & tests/ for leaked keys, placeholders, and provenance compliance
npm run mcp:probe      # verifies live CoinGecko Streamable HTTP MCP endpoint in Node
npm run dev            # starts local Vite dev server
npm run build          # static GitHub Pages-compatible build (base: './') in dist/
```

---

## Media Upgrade Helper

If you configure `GEMINI_API_KEY` for `gemini-api` CLI (`lyria-3.5`, `gemini-3.8-flash-tts`, `gemini-nano-banana-2.1`, `gemini-omni-1.2-flash`), run:

```bash
./scripts/upgrade_with_gemini_media.sh
```
