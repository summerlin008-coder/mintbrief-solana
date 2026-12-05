# MintBrief — Design Specification (`DESIGN_SPEC.md`)

## 1. Visual Direction
**Forensic Editorial Terminal**: Dark graphite surfaces with crisp hairline structure (`1px solid`), tabular monospace numerals, and verified mint-teal evidence accents. Zero decorative gradients, zero shadowed SaaS card walls, zero ALL-CAPS eyebrow clutter.

## 2. Color Tokens (6 Core Tokens)
| Token | Hex | Role |
|---|---|---|
| `--bg-canvas` | `#0A0D10` | Application canvas background |
| `--bg-surface` | `#11161C` | Primary panels, brief container, right provenance rail |
| `--bg-well` | `#0D1116` | Recessed inputs, JSON payload viewer, candidate rows |
| `--border-hairline` | `#1E2732` | Structural 1px dividers (replaces drop shadows) |
| `--accent-mint` | `#14B8A6` | Verified evidence pills, primary CTA (`Inspect`), active focus |
| `--semantic-warn` / `--semantic-refusal` | `#F59E0B` / `#EF4444` | Ambiguity Disambiguation Gate / Missing-Evidence Refusal Gate |

Supporting text hierarchy: `#F1F5F9` (primary ink), `#94A3B8` (secondary label), `#64748B` (quiet metadata).

## 3. Typography
- **UI & Brief Prose**: `'Inter', -apple-system, BlinkMacSystemFont, sans-serif` (readable `< 78ch` line length, sentence case).
- **Addresses, Numbers, JSONPaths, Slots**: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`.
- **Mandatory Rule**: `font-variant-numeric: tabular-nums` on every price, liquidity reserve, volume, market cap, percentage delta, timestamp, Solana slot, and eval metric.

## 4. Layout & Wireframe
- **Top Bar (`height: 52px`)**: Left MintBrief hexagonal seal (`28x28`, fixed `flex: 0 0 28px`) + wordmark + 3 workspace tabs (`Workbench`, `Eval Harness`, `Transport & MCP`); right data-mode status pill + CoinGecko API Key popover button + `Data by CoinGecko API` attribution link.
- **Desktop Main Grid (`>= 1024px`)**: `grid-template-columns: minmax(0, 1fr) 360px` (`min-width: 0` on left column to prevent table/address overflow).
- **Focal Point**: Center left column hosts the deterministic state machine (`Query Bar` -> `Disambiguation Gate` OR `Verified Brief + Pool Depth SVG + Audited Claims & Refusals`). Sticky `360px` right rail renders the interactive Field-Level Provenance Drawer on click.
- **Mobile (`390x844`)**: Single column stack; clicking any cited metric opens a clean full-width bottom/slide-over Provenance Sheet with explicit close button.

```text
+---------------------------------------------------------------------------------+
| [Seal] MintBrief | Workbench | Eval Harness | Transport    [LIVE API] [CG Key]  |
|                                                            Data by CoinGecko API|
+------------------------------------------------------+--------------------------+
| Query: [ TRUMP / BONK / Mint Address ] [Inspect]     | PROVENANCE INSPECTOR     |
| Mode:  (x) Live CoinGecko + Solana  ( ) Eval Sandbox | Claim: Pool Liquidity    |
|------------------------------------------------------| Value: $2,956,156.83     |
| [!] DISAMBIGUATION GATE (2+ Solana mints match)      | Source: GeckoTerminal v2 |
|   Candidate Mint A | Reserve | Vol 24h | [Lock Mint] | Endpoint: /onchain/...   |
|------------------------------------------------------| Path: data.attributes... |
| VERIFIED BRIEF: Bonk (DezX...B263)                   | Raw: "2956156.8281"      |
|  [Price*] [Mcap/Refusal*] [Reserve*] [24h Vol*]      | Slot / UTC / SHA-256     |
|  [Pool Depth SVG Chart]  [Claims & Refusals Ledger]  | [Copy Proof JSON]        |
+------------------------------------------------------+--------------------------+
```

## 5. Anti-AI-Slop Checklist
- No uniform rounded shadow cards (`box-shadow` used only for popover/modal overlay).
- No purple/cyan neon gradients.
- No ALL-CAPS eyebrow labels above every card title.
- No `→` suffixes on buttons; action labels use plain verbs (`Inspect`, `Lock Mint`, `Compare Selected`, `Retry Live Fetch`).
- No `A · B · C` jammed metadata strings or literal markdown backticks in UI text.
