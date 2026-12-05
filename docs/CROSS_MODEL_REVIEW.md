# Cross-Model Adversarial Review Log (`GPT-6.2 Astra × Gemini 4 Neon`)

> Target Track: **Superteam Earn — Long Tail Hackathon (Track 2: AI Agents)**
> Judging Pillars: **Usefulness**, **CoinGecko Data at Work**, **Execution**, **Solana Integration**, **Design & Demo (≤ 3 min)**
> Target Bar: **Both models `>= 93/100`** across Round 1 (`V3 → V4`) and Round 2 (`V4 → V5`).

---

## Round 1 — V3 Audit & V4 Upgrade (`V3 → V4`)

### 1. GPT-6.2 Astra Audit of `V3`
- **Model**: `gpt-6.2-astra` (`reasoning_effort="low"`)
- **Verified Response ID**: `resp_0b8ccb15626c47f1006b141b5ed1b887d19750cc534de34a43`
- **Usage**: `in=34,356 | out=1,783 | latency=50.91s`

| Official Pillar | V3 Score | GPT-6.2 Astra Verdict |
|---|---:|---|
| Usefulness | 83 | Preventing wrong-mint research is valuable, but gate makes 9 candidates hard to separate and brief merely restates numbers rather than synthesizing insights. |
| CoinGecko Data at Work | 85 | Live GeckoTerminal + v3 enrichment + CLI `mcp:probe` are substantive, but Workbench lacks live tool-call transparency and fallback paths can misattribute v3 values to GeckoTerminal endpoints. |
| Execution | 80 | 9/9 tests & 14/14 eval cases pass, yet 7/14 Replay buttons fall back to `'TRUMP'`, `baselineCoveragePct: 38.5` is hardcoded, and pool index/authority presence have edge bugs. |
| Solana Integration | 89 | Real `getAccountInfo` slot/authority + `getTokenAccountsByOwner` checks, though absent authority fields could look revoked and multi-account `rawAmount` overwrote instead of summing `BigInt`. |
| Design & Demo ≤ 3 min | 73 | At `1280×800`, comparison table sits below fold, MCP snippet in right rail is clipped by 90-digit raw wraps, and right rail sits empty during Disambiguation. |
| **Overall V3** | **82 / 100** | **410 / 500** |

### 2. Gemini 4 Neon Visual & Mobbin Benchmark Audit of `V3` (`v3_*.png`)
- **Visual Reference**: `benchmark_mobbin.png`, `benchmark_geckoterminal.png`, `benchmark_linear.png`
- **Score**: **80 / 100**
- **Key Defects Observed**:
  1. Right `Provenance Inspector` clips `CoinGecko MCP Execute Parity` and export buttons at `1280×800` due to unwrapped 80+ character raw decimals (`v3_brief_live.png`).
  2. `DisambiguationGate` sits above an empty right rail (`v3_disambiguation.png`), lacks filter/sort/turnover signals, and silently drops Slot 1 checkbox when picking a 3rd candidate.
  3. `Compare: BONK vs TRUMP` (`v3_compare_live.png`) pushes Pairwise Comparison matrix off-screen below two full token cards.
  4. Mobile `390×844` (`v3_mobile.png`) wraps 44-char mint awkwardly across lines; `PoolDepthChart` shows duplicate `Bonk / USDC` labels without pool-level summary pills.
  5. `buildResearchBrief` lacks genuine analytical ratios (`Reserve/MCap`, `24h Turnover`, `FDV Overhang`, `Venue HHI`, `Authority Posture`).

### 3. Implemented `V4` Fixes (`v4.0.0`)
1. **Run-Scoped Agent Execution Trace (`src/components/AgentTraceBar.tsx`, `src/services/coingeckoLive.ts`)**: Instrumented `parse_query_intent`, `coingecko_onchain.search_pools`, `gate.disambiguation_check`, `coingecko_onchain.tokens.get_address`, `coingecko_v3.simple_token_price`, `solana_rpc.getAccountInfo`, and `brief_guard.derive_insights` with cache-hit tracking, duration ms, call IDs, and honest MCP parity labeling + optional CORS MCP bridge support.
2. **Deterministic Formula-Bound `deriveInsights` (`src/engine/briefGuard.ts`)**: Added `RESERVE_TO_MCAP_RATIO`, `DEX_TURNOVER_24H` (enforcing `SOLANA_DEX` scope), `FDV_OVERHANG_AND_FLOAT`, `SAMPLED_VENUE_HHI` (deduplicated by pool address), `AUTHORITY_AND_DEPTH_POSTURE`, and `PAIRWISE_DEPTH_VERDICT` with full `EvidenceSpan` formula & operand linkage.
3. **Whole-Observation & Solana RPC Correctness (`src/services/coingeckoLive.ts`, `src/engine/chartGeometry.ts`)**: Fixed fallback provenance mismatch, retained `rawPoolIndex` prior to reserve sorting, preserved null pool reserves, distinguished explicit `null` SPL authorities from absent keys (`authorityFieldsPresent`), and summed multi-account SPL raw balances via `BigInt`.
4. **Disambiguation Gate V4 (`src/components/DisambiguationGate.tsx`)**: Added search/filter/mapped-only/sort controls, `Fuzzy` & `Vol/Res` turnover & `Thin <$50K` factual tags, 2-slot Selection Tray (`Deselect one to replace`), and `Preview` action populating the sticky right Provenance Inspector before locking.
5. **14/14 Faithful Eval Replay & Empirical Naive Baseline (`src/engine/evalHarness.ts`, `src/components/EvalHarnessView.tsx`)**: Extracted `runEvalCase(spec)` and `evaluateNaiveBaselineOnCase(spec)` — verified all 14 Replay buttons work with external network blocked (`0` console errors, `10/10` Vitest suites, `0` horizontal overflow at `1280×800`, `1440×900`, `390×844`).
6. **Compare-First Viewport & Compact Provenance Rail (`src/components/BriefView.tsx`, `src/components/ProvenanceRail.tsx`)**: Lifted Pairwise Comparison matrix & Lead Verdict above token cards; added single-line raw decimal truncation with `Expand / Copy`; added clickable operand chips on derived insights.
