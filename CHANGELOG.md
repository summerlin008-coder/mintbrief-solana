# Changelog

## v4.0.0 (2026-12-05)
- Added run-scoped **Agent Execution Trace** (`AgentTraceBar.tsx`) instrumenting query parsing, CoinGecko Onchain/v3 REST + cache hits, Solana RPC calls, optional Streamable HTTP MCP bridge calls, and derived insight synthesis.
- Added deterministic formula-bound **`deriveInsights`** (`briefGuard.ts`): Reserve/MCap depth proxy, same-scope 24h DEX turnover, Implied Float / FDV overhang, deduplicated Sampled Venue HHI, factual Authority & Depth flags, and Pairwise Depth Lead Verdict.
- Fixed whole-observation provenance selection on v3 fallback, retained `rawPoolIndex` pre-sort for exact `included[idx]` paths, preserved `null` pool reserves, distinguished explicit `null` SPL authorities from absent fields (`authorityFieldsPresent`), and summed multi-account SPL holdings using `BigInt`.
- Upgraded **Disambiguation Gate** with exact/fuzzy separation, search/mapped-only/sort toolbar, factual `Vol/Res` turnover & `Thin <$50K` tags, 2-slot Selection Tray, and pre-lock `Preview` into the Provenance Inspector.
- Implemented empirical **`evaluateNaiveBaselineOnCase`** (replacing hardcoded baseline constant) and unified **`runEvalCase`** across Vitest and all 14 Workbench Replay buttons (verified 14/14 offline with network blocked).
- Lifted Pairwise Comparison table above the `1280x800` fold and added `Expand / Copy` truncation for long raw decimals in the Provenance Rail.

## v3.0.0 (2026-12-05)
- Unified header `<nav>` DOM into a single responsive flex bar resolving mobile (`390x844`) overlap and Playwright strict-mode duplicate controls.
- Decoded HTML entities (`&amp;`, `&quot;`, `&#39;`) on CoinGecko/GeckoTerminal token names (e.g., `DJT`).
- Added polite single retry on transient `Failed to fetch` network drops while preserving strict zero-fallback guarantees on `429` or persistent errors.
- Added `docs/screenshots/`, `README.md`, `CHANGELOG.md`, and completed 3-pass headless Chrome geometry, domain-expert, and truth verification (`0` console errors across `1280x800`, `1440x900`, and `390x844`).

## v2.0.0 (2026-12-05)
- Switched default Solana RPC to CORS-enabled `https://solana-rpc.publicnode.com` eliminating unprompted `403` browser console noise.
- Fixed Disambiguation Gate table width (`826px` exact fit inside `1280x800` desktop workspace without horizontal clipping).
- Added active chart bar highlighting, Markdown brief export, URL query permalink sync (`?q=...&mode=...`), and live `BONK vs TRUMP` comparison preset.

## v1.0.0 (2026-12-05)
- Built pure TypeScript engine (`src/engine/`): Base58 validator, explicit Disambiguation Gate, `EvidenceSpan` claim guard, SVG `chartGeometry` with round-trip tests, and 14-case deterministic Eval Harness.
- Integrated live CoinGecko v3, GeckoTerminal Onchain v2, Solana RPC `getAccountInfo` / `getTokenAccountsByOwner`, and `scripts/mcp_probe.mjs` for CoinGecko Streamable HTTP MCP.
