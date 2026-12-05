# Changelog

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
