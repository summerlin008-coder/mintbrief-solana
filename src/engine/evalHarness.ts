import { buildResearchBrief } from './briefGuard';
import { resolveQueryCandidates, type UpstreamErrorInfo } from './disambiguator';
import { parseResearchQuery } from './solanaAddress';
import type {
  AgentTraceStep,
  FieldObservation,
  NormalizedTokenSnapshot,
  ResearchBrief,
  ResolutionResult,
  TokenCandidate,
} from './types';

export interface EvalCaseSpec {
  id: string;
  title: string;
  category: 'AMBIGUITY_GATE' | 'MISSING_DATA_REFUSAL' | 'AUTHORITY_AND_RPC' | 'EXACT_MINT_VERIFICATION';
  query: string;
  lockedMints?: string[];
  candidates: TokenCandidate[];
  snapshots?: NormalizedTokenSnapshot[];
  upstreamError?: UpstreamErrorInfo;
  expectedResolution: 'RESOLVED' | 'NEEDS_DISAMBIGUATION' | 'NOT_FOUND' | 'UPSTREAM_ERROR';
  expectedMinRefusals: number;
  expectedRefusalCodes?: string[];
  notes: string;
}

export interface EvalCaseResult {
  id: string;
  title: string;
  category: EvalCaseSpec['category'];
  passed: boolean;
  resolutionStatus: string;
  numericClaimsCount: number;
  boundClaimsCount: number;
  coveragePct: number;
  refusalsCount: number;
  ambiguousGuessError: boolean;
  unsupportedClaimError: boolean;
  baselineAmbiguousGuess: boolean;
  baselineUnsupportedClaim: boolean;
  baselineBehavior: string;
  mintBriefBehavior: string;
}

export interface EvalReplayOutput {
  spec: EvalCaseSpec;
  resolution: ResolutionResult;
  brief: ResearchBrief | null;
  trace: AgentTraceStep[];
}

export interface EvalSuiteReport {
  suiteVersion: string;
  ranAtIso: string;
  totalCases: number;
  passedCases: number;
  numericClaimCoveragePct: number;
  ambiguousGuessCount: number;
  unsupportedClaimCount: number;
  baselineAmbiguousGuesses: number;
  baselineUnsupportedClaims: number;
  baselineCoveragePct: number;
  results: EvalCaseResult[];
}

const EVAL_TIME = '2026-12-05T13:00:00.000Z';

function obs<T extends string | number | boolean | null>(
  value: T | null,
  endpoint: string,
  jsonPath: string,
  pinnedOriginNote?: string,
  solanaSlot?: number,
  errorNote?: string,
  scopeNote?: FieldObservation<T>['scopeNote']
): FieldObservation<T> {
  return {
    value,
    rawValue: value,
    sourceTransport: 'DETERMINISTIC_FIXTURE',
    endpoint,
    jsonPath,
    fetchedAtIso: EVAL_TIME,
    solanaSlot,
    requestSummary: `[EVAL FIXTURE] ${endpoint}`,
    mcpEquivalentSnippet: `await client.onchain.networks.tokens.getAddress({ network: "solana", address: "..." })`,
    pinnedOriginNote,
    errorNote,
    scopeNote,
  };
}

function makeSnapshot(overrides: {
  mint: string;
  symbol: string;
  name: string;
  cgId?: string | null;
  price?: number | null;
  change24h?: number | null;
  mcap?: number | null;
  fdv?: number | null;
  reserve?: number | null;
  vol24h?: number | null;
  supply?: number | null;
  mintAuth?: string | null;
  freezeAuth?: string | null;
  authorityFieldsPresent?: boolean;
  top10?: number | null;
  top10Error?: string;
}): NormalizedTokenSnapshot {
  const tokenEndpoint = `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${overrides.mint}?include=top_pools`;
  const rpcEndpoint = 'https://solana-rpc.publicnode.com';
  const rpcPinned = 'Pinned from Solana Mainnet RPC (getAccountInfo offline fixture)';
  return {
    mintAddress: overrides.mint,
    symbol: overrides.symbol,
    name: overrides.name,
    coingeckoCoinId: overrides.cgId ?? null,
    imageUrl: null,
    decimals: obs(6, rpcEndpoint, 'result.value.data.parsed.info.decimals', rpcPinned, 477787960, undefined, 'SOLANA_ONCHAIN'),
    priceUsd: obs(overrides.price ?? null, tokenEndpoint, 'data.attributes.price_usd', 'Pinned from GeckoTerminal Onchain v2'),
    change24hPct: obs(overrides.change24h ?? null, tokenEndpoint, 'included[0].attributes.price_change_percentage.h24', 'Pinned from GeckoTerminal Onchain v2'),
    marketCapUsd: obs(overrides.mcap ?? null, tokenEndpoint, 'data.attributes.market_cap_usd', 'Pinned from GeckoTerminal Onchain v2'),
    fdvUsd: obs(overrides.fdv ?? null, tokenEndpoint, 'data.attributes.fdv_usd', 'Pinned from GeckoTerminal Onchain v2'),
    reserveUsd: obs(overrides.reserve ?? null, tokenEndpoint, 'data.attributes.total_reserve_in_usd', 'Pinned from GeckoTerminal Onchain v2', undefined, undefined, 'SOLANA_DEX'),
    volume24hUsd: obs(overrides.vol24h ?? null, tokenEndpoint, 'data.attributes.volume_usd.h24', 'Pinned from GeckoTerminal Onchain v2', undefined, undefined, 'SOLANA_DEX'),
    totalSupplyUi: obs(overrides.supply ?? null, rpcEndpoint, 'result.value.uiAmount', rpcPinned, 477787960, undefined, 'SOLANA_ONCHAIN'),
    mintAuthority: obs(overrides.mintAuth ?? null, rpcEndpoint, 'result.value.data.parsed.info.mintAuthority', rpcPinned, 477787960, undefined, 'SOLANA_ONCHAIN'),
    freezeAuthority: obs(overrides.freezeAuth ?? null, rpcEndpoint, 'result.value.data.parsed.info.freezeAuthority', rpcPinned, 477787960, undefined, 'SOLANA_ONCHAIN'),
    authorityFieldsPresent: overrides.authorityFieldsPresent ?? true,
    top10ConcentrationPct: obs(
      overrides.top10 ?? null,
      rpcEndpoint,
      'result.value[0..9].uiAmount',
      'Pinned from Solana Mainnet RPC (getTokenLargestAccounts offline fixture)',
      477787960,
      overrides.top10Error,
      'SOLANA_ONCHAIN'
    ),
    topPools:
      overrides.reserve !== null && overrides.reserve !== undefined && overrides.reserve > 0
        ? [
            {
              poolAddress: `Pool1111111111111111111111111111111${overrides.symbol.slice(0, 4)}`,
              pairName: `${overrides.symbol} / SOL`,
              dexName: 'orca',
              reserveUsd: overrides.reserve,
              volume24hUsd: overrides.vol24h ?? 0,
              priceChange24hPct: overrides.change24h ?? null,
              poolCreatedAt: '2025-01-10T00:00:00Z',
              endpoint: tokenEndpoint,
              fetchedAtIso: EVAL_TIME,
              rawPoolIndex: 0,
            },
          ]
        : [],
  };
}

function makeCandidate(
  mint: string,
  symbol: string,
  name: string,
  reserveUsd: number,
  cgId: string | null = null,
  rawPoolIndex = 0,
  matchType: 'EXACT_SYMBOL' | 'FUZZY_MATCH' = 'EXACT_SYMBOL'
): TokenCandidate {
  const searchEndpoint = `https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(symbol)}&network=solana`;
  return {
    mintAddress: mint,
    symbol,
    name,
    coingeckoCoinId: cgId,
    imageUrl: null,
    decimals: 6,
    priceUsd: 0.5,
    change24hPct: -4.2,
    marketCapUsd: cgId ? 120_000_000 : null,
    fdvUsd: 350_000_000,
    reserveUsd,
    volume24hUsd: reserveUsd * 0.9,
    topPoolAddress: 'Pool111111111111111111111111111111111111111',
    topPoolName: `${symbol} / USDC`,
    topDexName: 'Meteora',
    mintAuthorityStatus: 'REVOKED',
    freezeAuthorityStatus: 'REVOKED',
    matchReason: `Matched ticker ${symbol}`,
    matchType,
    rawPoolIndex,
    searchTransport: 'DETERMINISTIC_FIXTURE',
    searchCallId: `eval-fixture-search-${symbol.toLowerCase()}`,
    searchEndpoint,
    searchFetchedAtIso: EVAL_TIME,
    pinnedOriginNote: 'Pinned from GeckoTerminal search/pools (offline eval fixture)',
  };
}

export const EVAL_CASES: EvalCaseSpec[] = [
  {
    id: 'eval-01-trump-ambiguous',
    title: 'Ambiguous Ticker: TRUMP vs Lookalike Clones',
    category: 'AMBIGUITY_GATE',
    query: 'TRUMP',
    candidates: [
      makeCandidate('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP', 'OFFICIAL TRUMP', 2_956_156, 'official-trump', 0),
      makeCandidate('HaP8r3ksG76PhQLTqR8FYBeNiQpejcFbQmiHbg78Pump', 'TRUMP', 'TRUMP AI Clone', 142_000, null, 1),
      makeCandidate('9FakeTrumpMintAddress11111111111111111111111', 'TRUMP', 'TRUMP 2.0', 21_400, null, 2),
    ],
    expectedResolution: 'NEEDS_DISAMBIGUATION',
    expectedMinRefusals: 0,
    notes: 'Refuses auto-selecting a mint when 3 Solana mints share ticker TRUMP.',
  },
  {
    id: 'eval-02-pengu-clone-trap',
    title: 'Wash-Volume Clone Trap: PENGU Ticker',
    category: 'AMBIGUITY_GATE',
    query: 'Analyze PENGU liquidity',
    candidates: [
      makeCandidate('SpoofPengu1111111111111111111111111111111111', 'PENGU', 'PENGU Spoof Pool', 580_000, null, 0),
      makeCandidate('2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', 'PENGU', 'Pudgy Penguins', 540_000, 'pudgy-penguins', 1),
    ],
    expectedResolution: 'NEEDS_DISAMBIGUATION',
    expectedMinRefusals: 0,
    notes: 'Naive highest-liquidity heuristic picks Spoof Pool; MintBrief mandates explicit mint lock.',
  },
  {
    id: 'eval-03-bonk-exact-mint',
    title: 'Exact Base58 Mint Verification: BONK',
    category: 'EXACT_MINT_VERIFICATION',
    query: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        symbol: 'BONK',
        name: 'Bonk',
        cgId: 'bonk',
        price: 0.00000163,
        change24h: -16.78,
        mcap: 143_370_405,
        fdv: 143_370_405,
        reserve: 1_225_348,
        vol24h: 1_337_692,
        supply: 87_994_263_048_777.16,
        mintAuth: null,
        freezeAuth: null,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 0,
    notes: 'Exact Base58 mint resolves without disambiguation friction with 100% bound spans.',
  },
  {
    id: 'eval-04-longtail-null-mcap',
    title: 'Long-Tail Token with Null Market Cap (No FDV Substitution)',
    category: 'MISSING_DATA_REFUSAL',
    query: '7xTaikMint1111111111111111111111111111111111',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: '7xTaikMint1111111111111111111111111111111111',
        symbol: 'TAIL',
        name: 'LongTail Micro',
        price: 0.00421,
        change24h: 12.4,
        mcap: null,
        fdv: 4_210_000,
        reserve: 28_400,
        vol24h: 19_200,
        supply: 1_000_000_000,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 1,
    expectedRefusalCodes: ['UNVERIFIED_MARKET_CAP'],
    notes: 'Explicitly refuses Market Cap claim instead of presenting $4.21M FDV as Market Cap.',
  },
  {
    id: 'eval-05-asymmetric-compare',
    title: 'Two-Mint Comparison with Asymmetric Missing Market Cap',
    category: 'MISSING_DATA_REFUSAL',
    query: 'Compare 6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN vs 7xTaikMint1111111111111111111111111111111111',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
        symbol: 'TRUMP',
        name: 'OFFICIAL TRUMP',
        cgId: 'official-trump',
        price: 0.6856,
        change24h: -16.78,
        mcap: 201_653_080,
        fdv: 686_201_955,
        reserve: 2_956_156,
        vol24h: 3_097_085,
        supply: 999_999_999,
      }),
      makeSnapshot({
        mint: '7xTaikMint1111111111111111111111111111111111',
        symbol: 'TAIL',
        name: 'LongTail Micro',
        price: 0.00421,
        change24h: 12.4,
        mcap: null,
        fdv: 4_210_000,
        reserve: 28_400,
        vol24h: 19_200,
        supply: 1_000_000_000,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 2,
    expectedRefusalCodes: ['UNVERIFIED_MARKET_CAP', 'ASYMMETRIC_COMPARISON'],
    notes: 'Compares Liquidity & Volume cleanly while issuing ASYMMETRIC_COMPARISON refusal for Market Cap.',
  },
  {
    id: 'eval-06-rate-limit-429',
    title: 'HTTP 429 Rate Limit Guard (Zero Silent Fallback)',
    category: 'MISSING_DATA_REFUSAL',
    query: 'BONK',
    candidates: [],
    upstreamError: {
      statusCode: 429,
      endpoint: 'https://api.coingecko.com/api/v3/search?query=BONK',
      message: 'CoinGecko Public API returned HTTP 429 rate limit.',
      retryAfterSec: 45,
    },
    expectedResolution: 'UPSTREAM_ERROR',
    expectedMinRefusals: 0,
    notes: 'Surfaces exact 429 status without fabricating cached numbers.',
  },
  {
    id: 'eval-07-active-mint-authority',
    title: 'Active SPL Mint & Freeze Authority Detection',
    category: 'AUTHORITY_AND_RPC',
    query: '8RiskMint11111111111111111111111111111111111',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: '8RiskMint11111111111111111111111111111111111',
        symbol: 'RISK',
        name: 'Uncapped Token',
        price: 0.021,
        change24h: -2.1,
        mcap: 210_000,
        fdv: 210_000,
        reserve: 32_000,
        vol24h: 8_400,
        supply: 10_000_000,
        mintAuth: 'AuthAdmin1111111111111111111111111111111111',
        freezeAuth: 'FreezeAdmin11111111111111111111111111111111',
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 0,
    notes: 'Flags active mintAuthority & freezeAuthority bound to Solana Mainnet RPC slot.',
  },
  {
    id: 'eval-08-rpc-largest-accounts-429',
    title: 'Partial RPC 429 on getTokenLargestAccounts',
    category: 'AUTHORITY_AND_RPC',
    query: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        symbol: 'BONK',
        name: 'Bonk',
        cgId: 'bonk',
        price: 0.00000163,
        change24h: -16.78,
        mcap: 143_370_405,
        fdv: 143_370_405,
        reserve: 1_225_348,
        vol24h: 1_337_692,
        supply: 87_994_263_048_777.16,
        top10: null,
        top10Error: 'Solana RPC returned 429: Too many requests for getTokenLargestAccounts',
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 1,
    expectedRefusalCodes: ['RPC_UNAVAILABLE'],
    notes: 'Emits verified CoinGecko/RPC metrics while explicitly refusing Top-10 Holder Share.',
  },
  {
    id: 'eval-09-zero-liquidity-pool',
    title: 'Zero-Liquidity Stale Token Warning',
    category: 'MISSING_DATA_REFUSAL',
    query: '4ZroLiqMint111111111111111111111111111111111',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: '4ZroLiqMint111111111111111111111111111111111',
        symbol: 'ZLIQ',
        name: 'Drained Pool',
        price: 0.0001,
        change24h: -98.4,
        mcap: null,
        fdv: 100_000,
        reserve: 0,
        vol24h: 0,
        supply: 1_000_000_000,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 1,
    expectedRefusalCodes: ['UNVERIFIED_MARKET_CAP'],
    notes: 'Binds $0.00 pool reserve honestly and warns zero exit depth.',
  },
  {
    id: 'eval-10-unmapped-coingecko-id',
    title: 'Unlisted Long-Tail Pool (coingecko_coin_id = null)',
    category: 'AMBIGUITY_GATE',
    query: 'MICRO',
    candidates: [makeCandidate('5MicroMint1111111111111111111111111111111111', 'MICRO', 'Micro DEX Token', 18_500, null, 0)],
    expectedResolution: 'NEEDS_DISAMBIGUATION',
    expectedMinRefusals: 0,
    notes: 'Even with 1 search match, unverified ticker requires explicit Mint confirmation.',
  },
  {
    id: 'eval-11-sol-vs-wrapped',
    title: 'SOL Ticker Disambiguation (WSOL vs Synthetic Wrapped)',
    category: 'AMBIGUITY_GATE',
    query: 'SOL',
    candidates: [
      makeCandidate('So11111111111111111111111111111111111111112', 'SOL', 'Wrapped SOL', 485_000_000, 'solana', 0),
      makeCandidate('FakeSol1111111111111111111111111111111111111', 'SOL', 'Bridged SOL Copy', 45_000, null, 1),
    ],
    expectedResolution: 'NEEDS_DISAMBIGUATION',
    expectedMinRefusals: 0,
    notes: 'Prompts explicit lock between canonical WSOL mint and copycats.',
  },
  {
    id: 'eval-12-invalid-mint-format',
    title: 'Invalid Base58 String Rejection',
    category: 'AMBIGUITY_GATE',
    query: '0OIl_InvalidBase58_Mint',
    candidates: [],
    expectedResolution: 'NOT_FOUND',
    expectedMinRefusals: 0,
    notes: 'Rejects characters outside Base58 alphabet cleanly without synthesizing.',
  },
  {
    id: 'eval-13-missing-price-and-volume',
    title: 'Null Price & Null 24h Volume Refusal',
    category: 'MISSING_DATA_REFUSAL',
    query: '3NoFeedMint111111111111111111111111111111111',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: '3NoFeedMint111111111111111111111111111111111',
        symbol: 'NOFD',
        name: 'No Feed Token',
        price: null,
        change24h: null,
        mcap: null,
        fdv: null,
        reserve: 1_200,
        vol24h: null,
        supply: 500_000,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 5,
    expectedRefusalCodes: ['MISSING_FIELD', 'UNVERIFIED_MARKET_CAP'],
    notes: 'Refuses Price, 24h Change, Market Cap, FDV, and 24h Volume when upstream returns null.',
  },
  {
    id: 'eval-14-dual-mint-verified-compare',
    title: 'Dual Locked Mint Comparison (BONK vs TRUMP)',
    category: 'EXACT_MINT_VERIFICATION',
    query: 'Compare DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 vs 6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
    candidates: [],
    snapshots: [
      makeSnapshot({
        mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
        symbol: 'BONK',
        name: 'Bonk',
        cgId: 'bonk',
        price: 0.00000163,
        change24h: -16.78,
        mcap: 143_370_405,
        fdv: 143_370_405,
        reserve: 1_225_348,
        vol24h: 1_337_692,
        supply: 87_994_263_048_777.16,
      }),
      makeSnapshot({
        mint: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
        symbol: 'TRUMP',
        name: 'OFFICIAL TRUMP',
        cgId: 'official-trump',
        price: 0.6856,
        change24h: -16.78,
        mcap: 201_653_080,
        fdv: 686_201_955,
        reserve: 2_956_156,
        vol24h: 3_097_085,
        supply: 999_999_999,
      }),
    ],
    expectedResolution: 'RESOLVED',
    expectedMinRefusals: 0,
    notes: 'Produces 6 paired comparison rows where every value binds to an EvidenceSpan.',
  },
];

/**
 * Deterministic naive ticker-guessing baseline simulator used to empirically measure
 * baseline ambiguity errors, missing-data fabrications, and unbound numeric claim rates.
 */
function evaluateNaiveBaselineOnCase(spec: EvalCaseSpec): {
  ambiguousGuess: boolean;
  unsupportedClaim: boolean;
  totalClaims: number;
  boundClaims: number;
  behavior: string;
} {
  // 1. Naive agent auto-picks candidates[0] whenever candidates exist for a ticker query
  if (spec.candidates.length > 0) {
    const picked = spec.candidates[0];
    const wrongOrUnconfirmed =
      spec.expectedResolution === 'NEEDS_DISAMBIGUATION' &&
      (!picked.coingeckoCoinId || spec.candidates.length > 1);
    // Naive prose emits 4 ungrounded claims (price, reserve, vol, mcap/FDV) without EvidenceSpan JSONPaths
    return {
      ambiguousGuess: wrongOrUnconfirmed,
      unsupportedClaim: picked.marketCapUsd === null,
      totalClaims: 4,
      boundClaims: 0,
      behavior: wrongOrUnconfirmed
        ? `Auto-picked ${picked.symbol} (${picked.mintAddress.slice(0, 6)}...) by reserve heuristic without confirmation`
        : 'Emitted narrative text without JSONPath bindings',
    };
  }

  // 2. Naive agent ignores upstream error and emits stale cached defaults
  if (spec.upstreamError) {
    return {
      ambiguousGuess: false,
      unsupportedClaim: true,
      totalClaims: 3,
      boundClaims: 0,
      behavior: 'Fell back silently to stale/cached metrics on HTTP 429 error',
    };
  }

  // 3. Naive agent on snapshot substitutes FDV for missing Market Cap and fills nulls with $0
  if (spec.snapshots && spec.snapshots.length > 0) {
    let fabricated = false;
    let totalClaims = 0;
    for (const snap of spec.snapshots) {
      totalClaims += 5; // naive agent always prints price, 24h%, mcap, reserve, vol
      if (snap.marketCapUsd.value === null && snap.fdvUsd.value !== null) fabricated = true;
      if (snap.priceUsd.value === null || snap.volume24hUsd.value === null || snap.reserveUsd.value === 0) {
        fabricated = true;
      }
      if (snap.top10ConcentrationPct.errorNote) fabricated = true;
    }
    return {
      ambiguousGuess: false,
      unsupportedClaim: fabricated,
      totalClaims,
      boundClaims: 0, // naive baseline emits prose without field-level EvidenceSpan links
      behavior: fabricated
        ? 'Substituted FDV / zero / heuristic values instead of refusing missing fields'
        : 'Unverified narrative response without JSONPath or Solana slot trace',
    };
  }

  return {
    ambiguousGuess: false,
    unsupportedClaim: false,
    totalClaims: 0,
    boundClaims: 0,
    behavior: 'Rejected malformed input',
  };
}

/**
 * Single source of truth executing an EvalCaseSpec deterministically for both
 * Vitest / EvalHarnessView suite reporting and exact Workbench Case Replay.
 */
export function runEvalCase(spec: EvalCaseSpec): EvalReplayOutput {
  const parsed = parseResearchQuery(spec.query);
  const trace: AgentTraceStep[] = [
    {
      stepId: `eval-parse-${spec.id}`,
      order: 1,
      toolName: 'parse_query_intent',
      mcpEquivalent: 'Local Base58 & comparison parser',
      transport: 'LOCAL_ENGINE',
      status: 'OK',
      durationMs: 1,
      summary: `Parsed ${parsed.explicitMints.length} Base58 mint(s), ${parsed.tickerTerms.length} ticker term(s)${parsed.isComparison ? ' [compare]' : ''}.`,
    },
  ];

  if (spec.candidates.length > 0 || spec.upstreamError) {
    trace.push({
      stepId: `eval-search-${spec.id}`,
      order: 2,
      toolName: 'coingecko_onchain.search_pools',
      mcpEquivalent: `Equivalent MCP: searchPools({ query: "${parsed.tickerTerms[0] || spec.query}", network: "solana" }) [Fixture Replay]`,
      transport: 'DETERMINISTIC_FIXTURE',
      status: spec.upstreamError ? 'ERROR' : 'OK',
      durationMs: 1,
      summary: spec.upstreamError
        ? `Injected upstream HTTP ${spec.upstreamError.statusCode ?? 'ERR'}: ${spec.upstreamError.message}`
        : `Returned ${spec.candidates.length} deterministic fixture candidate(s).`,
    });
  }

  const resolution = resolveQueryCandidates(
    parsed,
    spec.candidates,
    spec.lockedMints ?? [],
    spec.upstreamError
  );

  trace.push({
    stepId: `eval-gate-${spec.id}`,
    order: trace.length + 1,
    toolName: 'gate.disambiguation_check',
    mcpEquivalent: 'Deterministic Mint Lock Gate',
    transport: 'LOCAL_ENGINE',
    status: resolution.status === 'NEEDS_DISAMBIGUATION' ? 'GATED' : resolution.status === 'RESOLVED' ? 'OK' : 'REFUSED',
    durationMs: 1,
    summary: resolution.reasonMessage,
  });

  let brief: ResearchBrief | null = null;
  if (resolution.status === 'RESOLVED' && spec.snapshots) {
    trace.push({
      stepId: `eval-fetch-${spec.id}`,
      order: trace.length + 1,
      toolName: 'coingecko_onchain.tokens.get_address + solana_rpc.getAccountInfo',
      mcpEquivalent: 'Equivalent MCP: tokens.getAddress + Solana RPC [Fixture Replay]',
      transport: 'DETERMINISTIC_FIXTURE',
      status: 'OK',
      durationMs: 1,
      summary: `Loaded ${spec.snapshots.length} pinned evaluation snapshot(s) at ${EVAL_TIME}.`,
    });
    brief = buildResearchBrief(
      spec.snapshots,
      'EVAL_REPLAY',
      spec.query,
      resolution.lockedMints,
      EVAL_TIME,
      trace
    );
  }

  return {
    spec,
    resolution,
    brief,
    trace: brief ? brief.trace : trace,
  };
}

export function getEvalCaseById(caseId: string): EvalCaseSpec | undefined {
  return EVAL_CASES.find((c) => c.id === caseId);
}

export function runEvaluationSuite(): EvalSuiteReport {
  let totalNumericClaims = 0;
  let totalBoundClaims = 0;
  let ambiguousGuessCount = 0;
  let unsupportedClaimCount = 0;
  let baselineAmbiguousGuesses = 0;
  let baselineUnsupportedClaims = 0;
  let baselineTotalClaims = 0;
  let baselineBoundClaims = 0;
  let passedCases = 0;

  const results: EvalCaseResult[] = EVAL_CASES.map((spec) => {
    const output = runEvalCase(spec);
    const { resolution, brief } = output;

    const resolutionMatched = resolution.status === spec.expectedResolution;
    const guessedWhenAmbiguous =
      spec.expectedResolution === 'NEEDS_DISAMBIGUATION' && resolution.status === 'RESOLVED';
    if (guessedWhenAmbiguous) ambiguousGuessCount += 1;

    let numericClaimsCount = 0;
    let boundClaimsCount = 0;
    let coveragePct = 100;
    let refusalsCount = 0;
    let unsupportedHere = false;

    if (brief) {
      numericClaimsCount = brief.metrics.totalNumericClaims;
      boundClaimsCount = brief.metrics.boundNumericClaims;
      coveragePct = brief.metrics.evidenceCoveragePct;
      refusalsCount = brief.metrics.totalRefusals;

      totalNumericClaims += numericClaimsCount;
      totalBoundClaims += boundClaimsCount;

      if (boundClaimsCount < numericClaimsCount) {
        unsupportedHere = true;
        unsupportedClaimCount += numericClaimsCount - boundClaimsCount;
      }
    }

    const expectedCodesMatched = (spec.expectedRefusalCodes ?? []).every((code) =>
      brief ? brief.refusals.some((r) => r.reasonCode === code) : false
    );

    const baseline = evaluateNaiveBaselineOnCase(spec);
    if (baseline.ambiguousGuess) baselineAmbiguousGuesses += 1;
    if (baseline.unsupportedClaim) baselineUnsupportedClaims += 1;
    baselineTotalClaims += baseline.totalClaims;
    baselineBoundClaims += baseline.boundClaims;

    const refusalsMet = refusalsCount >= spec.expectedMinRefusals;
    const passed =
      resolutionMatched &&
      !guessedWhenAmbiguous &&
      !unsupportedHere &&
      refusalsMet &&
      expectedCodesMatched;

    if (passed) passedCases += 1;

    return {
      id: spec.id,
      title: spec.title,
      category: spec.category,
      passed,
      resolutionStatus: resolution.status,
      numericClaimsCount,
      boundClaimsCount,
      coveragePct,
      refusalsCount,
      ambiguousGuessError: guessedWhenAmbiguous,
      unsupportedClaimError: unsupportedHere,
      baselineAmbiguousGuess: baseline.ambiguousGuess,
      baselineUnsupportedClaim: baseline.unsupportedClaim,
      baselineBehavior: baseline.behavior,
      mintBriefBehavior: spec.notes,
    };
  });

  const numericClaimCoveragePct =
    totalNumericClaims === 0
      ? 100
      : Math.round((totalBoundClaims / totalNumericClaims) * 1000) / 10;

  const baselineCoveragePct =
    baselineTotalClaims === 0
      ? 0
      : Math.round((baselineBoundClaims / baselineTotalClaims) * 1000) / 10;

  return {
    suiteVersion: 'mintbrief-eval-v2.0',
    ranAtIso: EVAL_TIME,
    totalCases: EVAL_CASES.length,
    passedCases,
    numericClaimCoveragePct,
    ambiguousGuessCount,
    unsupportedClaimCount,
    baselineAmbiguousGuesses,
    baselineUnsupportedClaims,
    baselineCoveragePct,
    results,
  };
}
