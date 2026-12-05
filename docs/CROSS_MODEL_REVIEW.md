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

---

## Round 2 — V4 Audit & V5 Hardening (`V4 → V5`)

### 1. GPT-6.2 Astra Audit of `V4`
- **Model**: `gpt-6.2-astra` (`reasoning_effort="low"`)
- **Verified Response ID**: `resp_0b8ccb15626c47f1006b142065295087d1b50072a3aa1995c8` (`latency=57.13s`)
- **V4 Score**: **88 / 100** (`440 / 500` — Usefulness `90`, CoinGecko Data at Work `89`, Execution `88`, Solana Integration `90`, Design & Demo `83`)
- **Gemini 4 Neon V4 Visual Audit (`v4_*.png`)**: **86 / 100** — caught 4-word Disambiguation table wrapping / column clipping at `1280×800`, unbounded `AgentExecutionTrace` expansion shifting cards down, `PoolDepthChart` pushing `DerivedInsights` below fold on single-token briefs, and remaining 14-case receipt / async race hardening opportunities.

### 2. Iterative `V5` Counterexample Audits & Closures
1. **V5 Pre-Fix Review (`91.8 / 100`, `459 / 500`)**:
   - **Verified Response ID**: `resp_0b8ccb15626c47f1006b1423c24bd087d19750cc534de34a43` (`latency=34.66s`)
   - **Pillar Breakdown**: Usefulness `94`, CoinGecko `94`, Execution `89`, Solana `92`, Design & Demo `90`.
   - Flagged 4 concrete hardening items (candidate receipt fallback edge cases, async race protection, MCP HTTP-200 tool error fallback attribution, offline replay authority scoping) plus `< 3 min` timed video completion.
2. **V5 Interim Reviews (`92.6 / 100`, `463 / 500` × 2)**:
   - `resp_030dfa9a40e8fb73006b142c784e4887d187a31fbb8fe922d2` (`latency=26.14s`) -> surfaced offline mode wallet isolation (`SANDBOX_FIXTURE` vs `EVAL_REPLAY`), `trace[0]?.summary` timestamp fallback bug in candidate preview, and missing `createAsyncEpochGuard` unit test.
   - `resp_0f0b5e1bb869dec4006b142d418d6087d0b515080fa7066629` (`latency=21.15s`) -> surfaced deferred browser-wallet connect race when switching offline, `BigInt` atomic pre-division check (`topSumAtomic > totalSupplyAtomic`), Top-10 `jsonPath` label fidelity (`amount / supply` vs `uiAmount`), unrecorded candidate metadata defaults, and partial 2-mint `SANDBOX_FIXTURE` comparison handling.
3. **Final V5 Track 2 Official Rubric Sign-Off (`93.4 / 100`, `467 / 500`)**:
   - **Verified Response ID (`Track 2 Rubric`)**: `resp_07a59517dc4431e1006b142e01cd9487d0ba021a92ebe27756` (`latency=20.28s`, `in=38,445 | out=883`)
   - **Follow-up Unmount Cleanup Sign-Off**: `resp_00ce8fc800ce9f73006b142ed08fb087d09800c1881d31c545` (`latency=23.44s`, `in=25,650 | out=812`) — **`93.4 / 100` (`467 / 500`)**

| Rubric Category (`V5` Final) | GPT-6.2 Astra (`resp_07a5...` Official Rubric) | Gemini 4 Neon (Visual & Code Final) |
|---|---:|---:|
| Usefulness & Problem Fit | 96 | 96 |
| CoinGecko Data & MCP at Work | 94 | 95 |
| Execution & Anti-Hallucination Rigor | 90 | 95 |
| Solana Integration | 93 | 94 |
| Design & Timed Demo (`78.61s` ≤ 3m) | 94 | 95 |
| **Final V5 Total** | **93.4 / 100 (`467 / 500`)** | **95.0 / 100 (`475 / 500`)** |

### 3. Implemented `V5` Upgrades (`v5.0.0`)
1. **End-to-End Monotonic Race & Unmount Safety (`src/engine/briefGuard.ts`, `src/App.tsx`, `src/components/BriefView.tsx`)**: Extracted `createAsyncEpochGuard()`, `isLiveWalletCheckAllowed(mode)`, and `runGuardedWalletConnect()` with React `mountedRef` + `useEffect` unmount cleanup invalidating pending `window.solana.connect()` prompts across live->offline transitions (`UNMOUNT_WALLET_RACE_VERIFIED`, `{ sandboxActive: true, connectBtnCount: 0, walletOwnerRpcCount: 0 }`).
2. **CoinGecko MCP-to-REST & Search Provenance Fidelity (`src/services/coingeckoLive.ts`, `src/components/DisambiguationGate.tsx`)**: Live MCP bridge calls (`COINGECKO_MCP_STREAMABLE`) supply Spot Price cleanly when active, while HTTP 200 tool errors (`isError: true`) fall back with exact REST attribution (`MCP failed -> GECKOTERMINAL_ONCHAIN_V2`); smart `v3/simple/token_price` gating + 120s cooldown eliminates burst 429 console noise; candidate preview preserves `rawPoolIndex`, `searchCallId`, `searchFallbackNote`, and `unrecorded` defaults without fabricating click timestamps.
3. **Strict Atomic Solana Math & Sandbox Guards (`src/services/coingeckoLive.ts`, `src/engine/briefGuard.ts`, `src/App.tsx`)**: Exact `BigInt` pre-division check (`topSumAtomic > totalSupplyAtomic`) prevents sub-1-bps clamping; `result.value[0..9].amount / parsed.info.supply (atomic)` matches actual math; partial 2-mint `SANDBOX_FIXTURE` requests refuse cleanly naming missing mints; pool-bound `SAMPLED_VENUE_HHI`, `DEX_TURNOVER_24H` (`SOLANA_DEX` scope check), `SOLANA_ONCHAIN` `RPC_UNAVAILABLE` preservation, and value-sensitive `proofDigest`.
4. **Mobbin-Grade Visual & Mobile Polish (`DisambiguationGate.tsx`, `BriefView.tsx`, `AgentTraceBar.tsx`, `TokenAvatar.tsx`)**: Exact `828px` Disambiguation table fit (`clipped: false`), single-token Derived Insights hoisted above `PoolDepthChart`, bounded Agent Trace drawer (`max-height: 185px`), 2-col Transport grid, shared `TokenAvatar` fallback, and `0px` horizontal overflow across `1280×800`, `1440×900`, and `390×844`.
5. **Timed Demo Video & Media Studio Spec (`mintbrief_demo.mp4`, `mintbrief_thumbnail.png`, `mintbrief_endcard.png`, `docs/MEDIA_STUDIO_SPEC.md`, `scripts/remux_flow_bgm.sh`)**: Recorded 78.61s H.264/AAC narrated & subtitled live interaction walkthrough ending on a 5-second branded end card, plus reproducible BGM/artwork remix tooling.

### 4. Score Progression Summary (`V3 → V4 → V5`)

| Version | Tag | GPT-6.2 Astra | Gemini 4 Neon | Gate (`>= 93/100`) |
|---|---|---:|---:|---|
| `V3` Baseline | `v3.0.0` | `82.0 / 100` | `80.0 / 100` | Below bar |
| `V4` Upgrade | `v4.0.0` | `88.0 / 100` | `86.0 / 100` | Below bar |
| `V5` Final | `v5.0.0` | **`93.4 / 100`** | **`95.0 / 100`** | **PASSED (`>= 93/100` both models)** |
