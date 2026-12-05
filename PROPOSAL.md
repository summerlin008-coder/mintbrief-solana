# MintBrief — Sprint Proposal (Superteam Earn Long Tail: Track 2 AI Agents)

## 1. Target & Judging Alignment
- **Hackathon**: Superteam Earn — Long Tail Hackathon (`https://superteam.fun/earn/hackathon/long-tail`)
- **Track**: Track 2 — AI Agents (`$3,000 / $2,000 / $1,250 USDC` + CoinGecko API Annual Plan, Deadline: `2026-12-15 23:59 UTC`)
- **Judging Pillars**: Usefulness, CoinGecko Data at Work, Execution (end-to-end testable), Solana Integration, Design & Demo (`<= 3 min`).
- **Mandatory Attribution**: Prominent `Data by CoinGecko API` + GeckoTerminal Onchain attribution linking to `https://www.coingecko.com/en/api`.

## 2. Core Product Angle (Anti-Hallucination Solana Research Agent)
Generic crypto AI agents fail on long-tail Solana tokens in three predictable ways:
1. Guessing the wrong mint address when multiple tokens share a ticker (`TRUMP`, `PENGU`, `SOL`, lookalike clones).
2. Emitting unverified numbers without source paths or timestamps.
3. Inventing market caps, reserves, or comparison rankings when long-tail API fields return `null` or hit rate limits.

**MintBrief** solves all three deterministically:
- **Explicit Mint Disambiguation Gate**: Refuses to synthesize a brief on ambiguous tickers until the user locks exact Base58 Solana Mint Address(es).
- **Field-Level Clickable Provenance Rail**: Every numeric claim binds to an `EvidenceSpan` showing exact CoinGecko/GeckoTerminal/Solana RPC endpoint, JSONPath, raw value, timestamp, Solana slot, sanitized request summary, and CoinGecko MCP SDK parity snippet.
- **Honest Missing-Data Refusal**: Missing/null fields emit explicit `RefusalItem` blocks with reason codes instead of `0`, FDV substitution, or fabricated text.
- **Deterministic Eval Harness**: 14-case fixed adversarial suite comparing MintBrief vs a naive ticker-guessing baseline on Evidence Coverage (`100%`), Ambiguous Mis-Selections (`0`), and Missing-Data Fabrications (`0`).

## 3. Empirical Live API Probe Results (Verified 2026-12-05)
- `api.coingecko.com/api/v3/search?query=BONK`: HTTP 200, `Access-Control-Allow-Origin: *`.
- `api.coingecko.com/api/v3/simple/token_price/solana`: HTTP 200, `Access-Control-Allow-Origin: *`.
- `api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}?include=top_pools`: HTTP 200, `Access-Control-Allow-Origin: *`, returns `price_usd`, `fdv_usd`, `market_cap_usd` (nullable), `total_reserve_in_usd`, `volume_usd.h24`, `decimals`, `total_supply`.
- `api.geckoterminal.com/api/v2/search/pools?query={ticker}&network=solana&include=base_token,quote_token,dex`: HTTP 200, `Access-Control-Allow-Origin: *`, surfaces multi-mint ambiguity.
- `api.coingecko.com/api/v3/onchain/...`: HTTP 401 without API key; supported dynamically whenever user configures optional `x-cg-demo-api-key` or `x-cg-pro-api-key` in browser storage.
- `mcp.api.coingecko.com/mcp`: Streamable HTTP MCP works server/CLI-side (`Mcp-Session-Id` + `execute`), lacks browser CORS (`OPTIONS 404`), documented transparently in Transport Inspector + CLI probe `npm run mcp:probe`.
- `api.mainnet-beta.solana.com`: HTTP 200 CORS-enabled for `getAccountInfo` (`jsonParsed`) and `getTokenSupply` (`mintAuthority`, `freezeAuthority`, `decimals`, `slot`); `getTokenLargestAccounts` triggers RPC 429 on high-holder tokens and is handled gracefully via explicit refusal.

## 4. Visual Benchmark Plan
Benchmarked against **Mobbin** (`mobbin.com` public web spacing/header restraint), **GeckoTerminal** (`geckoterminal.com/solana/pools` tabular numeric density & CoinGecko attribution), and **Linear** (`linear.app` dark obsidian hierarchy).

## 5. V1 -> V2 -> V3 Evolution Plan
- **V1**: Pure TypeScript engines (`src/engine/`), 14-case Vitest eval suite, live CoinGecko/GeckoTerminal/Solana RPC fetcher with rate-limit handling, working Disambiguation Gate + Brief + Provenance Rail, `verify:truth`.
- **V2**: Aesthetic & IA elevation against Mobbin/GeckoTerminal benchmarks — SVG Pool Reserve Depth chart with clickable bar provenance, side-by-side Two-Mint Head-to-Head Comparison with asymmetric missing-data refusal, Wallet/Holder SPL balance live RPC check, mobile slide-over inspector.
- **V3**: 3-pass headless Chrome geometry (`1280x800`, `1440x900`, `390x844`), domain expert polish (negative deltas, JSON proof download + SHA-256 digest, zero console errors), clean build + tags + demo video + thumbnail + submission pack.
