import { describe, expect, it } from 'vitest';
import {
  buildResearchBrief,
  createAsyncEpochGuard,
  formatCompactUsd,
  formatUsdPrice,
  getAuthorityStates,
  isLiveWalletCheckAllowed,
  runGuardedWalletConnect,
} from '../src/engine/briefGuard';
import {
  computePoolChartLayout,
  valueUsdToYCoord,
  yCoordToValueUsd,
} from '../src/engine/chartGeometry';
import { resolveQueryCandidates } from '../src/engine/disambiguator';
import { EVAL_CASES, runEvalCase, runEvaluationSuite } from '../src/engine/evalHarness';
import {
  computeDeterministicProofDigest,
  isValidSolanaAddress,
  parseResearchQuery,
  redactRequestSummary,
  shortAddress,
} from '../src/engine/solanaAddress';
import type { DataMode, FieldObservation, NormalizedTokenSnapshot, PoolLiquidityEntry } from '../src/engine/types';
import { parseMcpTokenPricePayload } from '../src/services/coingeckoLive';

function makeObs<T>(
  value: T | null,
  path: string,
  errorNote?: string,
  sourceTransport: FieldObservation<T>['sourceTransport'] = 'GECKOTERMINAL_ONCHAIN_V2',
  scopeNote?: FieldObservation<T>['scopeNote']
): FieldObservation<T> {
  return {
    value,
    rawValue: value as string | number | boolean | null,
    sourceTransport,
    endpoint: 'https://api.geckoterminal.com/api/v2/networks/solana/tokens/test',
    jsonPath: path,
    fetchedAtIso: '2026-12-05T13:00:00.000Z',
    requestSummary: 'GET /api/v2/networks/solana/tokens/test',
    mcpEquivalentSnippet: 'await client.onchain.networks.tokens.getAddress(...)',
    errorNote,
    scopeNote,
  };
}

function baseSnap(mint: string, symbol: string, reserve: number, vol: number): NormalizedTokenSnapshot {
  return {
    mintAddress: mint,
    symbol,
    name: symbol,
    coingeckoCoinId: symbol.toLowerCase(),
    imageUrl: null,
    decimals: makeObs(6, 'decimals', undefined, 'SOLANA_MAINNET_RPC', 'SOLANA_ONCHAIN'),
    priceUsd: makeObs(0.5, 'data.attributes.price_usd'),
    change24hPct: makeObs(-5.0, 'h24'),
    marketCapUsd: makeObs(200_000_000, 'data.attributes.market_cap_usd'),
    fdvUsd: makeObs(680_000_000, 'data.attributes.fdv_usd'),
    reserveUsd: makeObs(reserve, 'data.attributes.total_reserve_in_usd', undefined, 'GECKOTERMINAL_ONCHAIN_V2', 'SOLANA_DEX'),
    volume24hUsd: makeObs(vol, 'data.attributes.volume_usd.h24', undefined, 'GECKOTERMINAL_ONCHAIN_V2', 'SOLANA_DEX'),
    totalSupplyUi: makeObs(1_000_000_000, 'supply', undefined, 'SOLANA_MAINNET_RPC', 'SOLANA_ONCHAIN'),
    mintAuthority: makeObs<string | null>(null, 'mintAuthority', undefined, 'SOLANA_MAINNET_RPC', 'SOLANA_ONCHAIN'),
    freezeAuthority: makeObs<string | null>(null, 'freezeAuthority', undefined, 'SOLANA_MAINNET_RPC', 'SOLANA_ONCHAIN'),
    authorityFieldsPresent: true,
    top10ConcentrationPct: makeObs<number>(null, 'top10', undefined, 'SOLANA_MAINNET_RPC', 'SOLANA_ONCHAIN'),
    topPools: [
      {
        poolAddress: `${symbol}Pool1`,
        pairName: `${symbol} / USDC`,
        dexName: 'meteora',
        reserveUsd: reserve * 0.6,
        volume24hUsd: vol * 0.6,
        priceChange24hPct: -5,
        poolCreatedAt: null,
        endpoint: 'https://api.geckoterminal.com/test',
        fetchedAtIso: '2026-12-05T13:00:00Z',
        rawPoolIndex: 2,
      },
      {
        poolAddress: `${symbol}Pool2`,
        pairName: `${symbol} / SOL`,
        dexName: 'raydium',
        reserveUsd: reserve * 0.4,
        volume24hUsd: vol * 0.4,
        priceChange24hPct: -5,
        poolCreatedAt: null,
        endpoint: 'https://api.geckoterminal.com/test',
        fetchedAtIso: '2026-12-05T13:00:00Z',
        rawPoolIndex: 4,
      },
    ],
  };
}

describe('solanaAddress & query parsing', () => {
  it('validates canonical Solana Base58 mint addresses and rejects malformed strings', () => {
    expect(isValidSolanaAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe(true);
    expect(isValidSolanaAddress('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN')).toBe(true);
    expect(isValidSolanaAddress('0OIl_InvalidBase58_Mint')).toBe(false);
    expect(isValidSolanaAddress('BONK')).toBe(false);
  });

  it('extracts comparison intent, strips punctuation, and parses mints cleanly', () => {
    const parsed = parseResearchQuery(
      'Is TRUMP safe? Compare DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 vs TRUMP liquidity!'
    );
    expect(parsed.isComparison).toBe(true);
    expect(parsed.explicitMints).toEqual(['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263']);
    expect(parsed.tickerTerms).toEqual(['TRUMP']);
  });

  it('redacts CoinGecko keys from request summaries', () => {
    const fakeDemoVal = ['CG', 'TestRedactionFixture987654'].join('-');
    const raw = `GET /api/v3/onchain?x-cg-demo-api-key=${fakeDemoVal}`;
    const clean = redactRequestSummary(raw);
    expect(clean).not.toContain(fakeDemoVal);
    expect(clean).toContain('[REDACTED]');
  });

  it('formats shortAddress and deterministic proof digests consistently', () => {
    expect(shortAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe('DezX...B263');
    const d1 = computeDeterministicProofDigest({ mint: 'DezX', val: 123 });
    const d2 = computeDeterministicProofDigest({ mint: 'DezX', val: 123 });
    expect(d1).toBe(d2);
    expect(d1.startsWith('mb-')).toBe(true);
  });
});

describe('MCP SSE / JSON-RPC parser', () => {
  it('parses valid SSE data lines and rejects JSON-RPC errors, wrong-case mints, or booleans', () => {
    const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
    const sseOk = `event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"result\\":{\\"${mint}\\":{\\"usd\\":0.00000171}}}"}]}}`;
    const parsed = parseMcpTokenPricePayload(sseOk, mint);
    expect(parsed.ok).toBe(true);
    expect(parsed.priceUsd).toBe(0.00000171);

    // Wrong-case Solana mint MUST fail (Base58 is case-sensitive)
    const sseWrongCase = `data: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"result\\":{\\"${mint.toLowerCase()}\\":{\\"usd\\":0.00000171}}}"}]}}`;
    expect(parseMcpTokenPricePayload(sseWrongCase, mint).ok).toBe(false);

    // Boolean false MUST NOT coerce to 0
    const sseBool = `data: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"result\\":{\\"${mint}\\":{\\"usd\\":false}}}"}]}}`;
    expect(parseMcpTokenPricePayload(sseBool, mint).ok).toBe(false);

    // Blank string MUST NOT coerce to 0
    const sseBlank = `data: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"result\\":{\\"${mint}\\":{\\"usd\\":\\"   \\"}}}"}]}}`;
    expect(parseMcpTokenPricePayload(sseBlank, mint).ok).toBe(false);

    const sseToolErr = `data: {"jsonrpc":"2.0","id":2,"result":{"isError":true,"content":[{"type":"text","text":"upstream 429"}]}}`;
    const errRes = parseMcpTokenPricePayload(sseToolErr, mint);
    expect(errRes.ok).toBe(false);
    expect(errRes.error).toContain('upstream 429');
  });
});

describe('disambiguator gate', () => {
  it('refuses to auto-select when multiple Solana mints match a ticker', () => {
    const parsed = parseResearchQuery('TRUMP');
    const res = resolveQueryCandidates(
      parsed,
      [
        {
          mintAddress: '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
          symbol: 'TRUMP',
          name: 'OFFICIAL TRUMP',
          coingeckoCoinId: 'official-trump',
          imageUrl: null,
          decimals: 6,
          priceUsd: 0.68,
          change24hPct: -16,
          marketCapUsd: 201_000_000,
          fdvUsd: 686_000_000,
          reserveUsd: 2_950_000,
          volume24hUsd: 3_090_000,
          topPoolAddress: null,
          topPoolName: 'TRUMP / USDC',
          topDexName: 'Meteora',
          mintAuthorityStatus: 'REVOKED',
          freezeAuthorityStatus: 'REVOKED',
          matchReason: 'Symbol TRUMP',
          matchType: 'EXACT_SYMBOL',
        },
        {
          mintAddress: 'CloneMint11111111111111111111111111111111111',
          symbol: 'TRUMP',
          name: 'TRUMP AI',
          coingeckoCoinId: null,
          imageUrl: null,
          decimals: 6,
          priceUsd: 0.01,
          change24hPct: 4,
          marketCapUsd: null,
          fdvUsd: 100_000,
          reserveUsd: 14_000,
          volume24hUsd: 2_000,
          topPoolAddress: null,
          topPoolName: 'TRUMP / SOL',
          topDexName: 'Raydium',
          mintAuthorityStatus: 'UNKNOWN',
          freezeAuthorityStatus: 'UNKNOWN',
          matchReason: 'Symbol TRUMP',
          matchType: 'EXACT_SYMBOL',
        },
      ],
      []
    );
    expect(res.status).toBe('NEEDS_DISAMBIGUATION');
    expect(res.lockedMints).toEqual([]);
  });

  it('surfaces upstream 429 error cleanly without mocking candidates', () => {
    const parsed = parseResearchQuery('BONK');
    const res = resolveQueryCandidates(parsed, [], [], {
      statusCode: 429,
      endpoint: 'https://api.coingecko.com/api/v3/search',
      message: 'Rate limit exceeded',
      retryAfterSec: 30,
    });
    expect(res.status).toBe('UPSTREAM_ERROR');
    expect(res.errorDetail?.statusCode).toBe(429);
    expect(res.candidates).toEqual([]);
  });
});

describe('briefGuard provenance, derived insights, recomputability & value-sensitive digest', () => {
  it('blocks FDV substitution, unknown-scope turnover, valuation anomalies, and keeps authority unknown when fields missing', () => {
    const snap = baseSnap('7xTaikMint1111111111111111111111111111111111', 'TAIL', 28_400, 19_200);
    snap.marketCapUsd = makeObs<number>(null, 'data.attributes.market_cap_usd');
    // Unverified/undefined scope must ALSO refuse 24h DEX turnover
    snap.volume24hUsd = makeObs(19_200, 'volume', undefined, 'GECKOTERMINAL_ONCHAIN_V2', undefined);
    snap.authorityFieldsPresent = false;
    snap.top10ConcentrationPct = makeObs<number>(null, 'top10', 'RPC 429', 'SOLANA_MAINNET_RPC');

    const auth = getAuthorityStates(snap);
    expect(auth.mint).toBe('UNKNOWN');
    expect(auth.freeze).toBe('UNKNOWN');

    const brief = buildResearchBrief([snap], 'LIVE_API', snap.mintAddress, [snap.mintAddress]);
    expect(brief.metrics.evidenceCoveragePct).toBe(100);
    expect(brief.claims.some((c) => c.label === 'Market Cap')).toBe(false);
    expect(brief.refusals.some((r) => r.reasonCode === 'UNVERIFIED_MARKET_CAP')).toBe(true);
    expect(brief.refusals.some((r) => r.reasonCode === 'RPC_UNAVAILABLE')).toBe(true);
    expect(brief.insights.find((i) => i.formulaId === 'DEX_TURNOVER_24H')?.status).toBe('REFUSED');
    expect(brief.insights.find((i) => i.formulaId === 'RESERVE_TO_MCAP_RATIO')?.status).toBe('REFUSED');
    expect(brief.insights.find((i) => i.formulaId === 'AUTHORITY_AND_DEPTH_POSTURE')?.status).toBe('CAUTION');

    // Verify >100% MCap/FDV valuation anomaly is flagged, never silently clamped to 100%
    const anomSnap = baseSnap('AnomMint11111111111111111111111111111111111', 'ANOM', 100_000, 50_000);
    anomSnap.marketCapUsd = makeObs(120_000_000, 'mcap');
    anomSnap.fdvUsd = makeObs(100_000_000, 'fdv');
    const anomBrief = buildResearchBrief([anomSnap], 'LIVE_API', anomSnap.mintAddress, [anomSnap.mintAddress]);
    const floatIns = anomBrief.insights.find((i) => i.formulaId === 'FDV_OVERHANG_AND_FLOAT');
    expect(floatIns?.status).toBe('CAUTION');
    expect(floatIns?.formattedValue).toContain('120.0%');

    expect(formatCompactUsd(4_210_000)).toBe('$4.21M');
    expect(formatUsdPrice(0.00000163)).toBe('$0.00000163');
  });

  it('exports independently recomputable HHI pool operands and updates proofDigest when numeric values change', () => {
    const snap1 = baseSnap('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP', 3_000_000, 3_000_000);
    const brief1 = buildResearchBrief([snap1], 'LIVE_API', snap1.mintAddress, [snap1.mintAddress], '2026-12-05T13:00:00Z');

    const hhiIns = brief1.insights.find((i) => i.formulaId === 'SAMPLED_VENUE_HHI');
    expect(hhiIns).toBeDefined();
    const hhiSpan = brief1.evidenceMap[hhiIns!.insightId];
    expect(hhiSpan).toBeDefined();
    expect(hhiSpan.jsonPath).toContain('included[2]');
    expect(hhiSpan.jsonPath).toContain('included[4]');

    // Independently recompute HHI strictly from exported rawValue JSON!
    const parsedBreakdown = JSON.parse(String(hhiSpan.rawValue)) as {
      contributingPools: number;
      sampledTotalUsd: number;
      pools: Array<{ dexName: string; reserveUsd: number }>;
    };
    const byDex = new Map<string, number>();
    for (const p of parsedBreakdown.pools) {
      byDex.set(p.dexName, (byDex.get(p.dexName) || 0) + p.reserveUsd);
    }
    let recomputedHhi = 0;
    for (const val of byDex.values()) {
      recomputedHhi += Math.pow((val / parsedBreakdown.sampledTotalUsd) * 100, 2);
    }
    // 60%^2 + 40%^2 = 3600 + 1600 = 5200
    expect(Math.round(recomputedHhi)).toBe(5200);
    expect(hhiIns!.formattedValue).toContain('5,200');
    expect(hhiIns!.formattedValue).toContain('2/2 pools');

    // Mutate reserve numeric value ONLY (IDs & statuses unchanged) -> proofDigest MUST change!
    const snap2 = baseSnap('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP', 4_000_000, 3_000_000);
    const brief2 = buildResearchBrief([snap2], 'LIVE_API', snap2.mintAddress, [snap2.mintAddress], '2026-12-05T13:00:00Z');
    expect(brief2.proofDigest).not.toBe(brief1.proofDigest);
  });

  it('handles exact reserve tie cleanly and refuses 24h DEX volume ranking when both sides are GLOBAL_AGGREGATE', () => {
    const a = baseSnap('MintA11111111111111111111111111111111111111', 'TOKA', 1_000_000, 500_000);
    const b = baseSnap('MintB11111111111111111111111111111111111111', 'TOKB', 1_000_000, 750_000);
    // Both fall back to GLOBAL_AGGREGATE -> must refuse ranking under 24h DEX Volume!
    a.volume24hUsd = makeObs(500_000, "['MintA'].usd_24h_vol", undefined, 'COINGECKO_API_V3', 'GLOBAL_AGGREGATE');
    b.volume24hUsd = makeObs(750_000, "['MintB'].usd_24h_vol", undefined, 'COINGECKO_API_V3', 'GLOBAL_AGGREGATE');

    const brief = buildResearchBrief([a, b], 'LIVE_API', 'compare', [a.mintAddress, b.mintAddress]);
    const pairVerdict = brief.insights.find((i) => i.formulaId === 'PAIRWISE_DEPTH_VERDICT');
    expect(pairVerdict?.formattedValue).toBe('Equal tracked pool reserve');

    const volRow = brief.comparisons.find((r) => r.metricKey === 'volume24hUsd');
    expect(volRow?.refusal?.reasonCode).toBe('SCOPE_MISMATCH_OR_ZERO_DENOM');
    expect(volRow?.deltaSummary).toBe('Refused (non-DEX scope)');
  });
});

describe('chartGeometry coordinate invariants', () => {
  it('maintains round-trip pixel-to-USD accuracy, preserves rawPoolIndex, and handles empty pools', () => {
    const emptyLayout = computePoolChartLayout([]);
    expect(emptyLayout.bars).toEqual([]);
    expect(emptyLayout.maxValueUsd).toBe(0);

    const pools: PoolLiquidityEntry[] = [
      {
        poolAddress: 'PoolA',
        pairName: 'TRUMP / USDC',
        dexName: 'Meteora',
        reserveUsd: 2_956_156,
        volume24hUsd: 3_097_085,
        priceChange24hPct: -16.78,
        poolCreatedAt: '2025-01-18T06:53:58Z',
        endpoint: 'https://api.geckoterminal.com/...',
        fetchedAtIso: '2026-12-05T13:00:00Z',
        rawPoolIndex: 2,
      },
      {
        poolAddress: 'PoolB',
        pairName: 'TRUMP / SOL',
        dexName: 'Raydium',
        reserveUsd: null,
        volume24hUsd: 450_000,
        priceChange24hPct: -15.9,
        poolCreatedAt: '2025-01-18T07:10:00Z',
        endpoint: 'https://api.geckoterminal.com/...',
        fetchedAtIso: '2026-12-05T13:00:00Z',
        rawPoolIndex: 5,
      },
    ];
    const layout = computePoolChartLayout(pools, 640, 220);
    expect(layout.bars.length).toBe(2);
    expect(layout.bars[0].rawPoolIndex).toBe(2);
    expect(layout.bars[1].reserveUsd).toBeNull();
    expect(layout.bars[1].barHeight).toBe(0);

    const sampleVal = 1_548_542;
    const y = valueUsdToYCoord(sampleVal, layout);
    const recovered = yCoordToValueUsd(y, layout);
    expect(Math.abs(recovered - sampleVal)).toBeLessThan(1e-4);
  });
});

describe('deterministic 14-case anti-hallucination eval harness', () => {
  it('passes all 14 adversarial cases with 100% coverage, empirically measured baseline, and faithful replay', () => {
    const report = runEvaluationSuite();
    expect(report.totalCases).toBe(EVAL_CASES.length);
    expect(report.passedCases).toBe(14);
    expect(report.numericClaimCoveragePct).toBe(100);
    expect(report.ambiguousGuessCount).toBe(0);
    expect(report.unsupportedClaimCount).toBe(0);
    expect(report.baselineCoveragePct).toBe(0);
    expect(report.baselineAmbiguousGuesses).toBeGreaterThan(0);
    expect(report.baselineUnsupportedClaims).toBeGreaterThan(0);

    for (const spec of EVAL_CASES) {
      const replayed = runEvalCase(spec);
      expect(replayed.resolution.status).toBe(spec.expectedResolution);
      for (const cand of replayed.resolution.candidates) {
        expect(cand.searchTransport).toBe('DETERMINISTIC_FIXTURE');
      }
      if (replayed.brief) {
        for (const span of Object.values(replayed.brief.evidenceMap)) {
          expect(
            span.sourceTransport === 'DETERMINISTIC_FIXTURE' || span.sourceTransport === 'DERIVED_ENGINE'
          ).toBe(true);
        }
      }
      if (spec.expectedRefusalCodes) {
        for (const code of spec.expectedRefusalCodes) {
          expect(replayed.brief?.refusals.some((r) => r.reasonCode === code)).toBe(true);
        }
      }
    }
  });

  it('prevents stale out-of-order async completion commits and isolates both offline modes from live wallet RPC', async () => {
    const guard = createAsyncEpochGuard();
    const committed: string[] = [];

    const firstIsStale = guard.nextEpoch();
    const secondIsStale = guard.nextEpoch();

    // Even if the older request settles AFTER the newer request, it cannot commit
    await Promise.all([
      new Promise<void>((resolve) =>
        setTimeout(() => {
          if (!firstIsStale()) committed.push('stale-first');
          resolve();
        }, 25)
      ),
      new Promise<void>((resolve) =>
        setTimeout(() => {
          if (!secondIsStale()) committed.push('fresh-second');
          resolve();
        }, 5)
      ),
    ]);

    // Invalidation (e.g., jumping to Eval Replay) blocks any in-flight request
    const thirdIsStale = guard.nextEpoch();
    guard.invalidate();
    if (!thirdIsStale()) committed.push('invalidated-third');

    expect(committed).toEqual(['fresh-second']);
    expect(isLiveWalletCheckAllowed('LIVE_API')).toBe(true);
    expect(isLiveWalletCheckAllowed('SANDBOX_FIXTURE')).toBe(false);
    expect(isLiveWalletCheckAllowed('EVAL_REPLAY')).toBe(false);

    // Decisive async wallet regression test: start connect in LIVE_API, switch to SANDBOX_FIXTURE
    // and EVAL_REPLAY before wallet extension resolves -> zero wallet RPC calls allowed.
    for (const targetOffline of ['SANDBOX_FIXTURE', 'EVAL_REPLAY'] as DataMode[]) {
      const walletGuard = createAsyncEpochGuard();
      let currentMode: DataMode = 'LIVE_API';
      let rpcCallCount = 0;
      let releaseConnect!: (pk: string | null) => void;

      const connectPromise = runGuardedWalletConnect({
        guard: walletGuard,
        getCurrentMode: () => currentMode,
        connectWallet: () =>
          new Promise<string | null>((resolve) => {
            releaseConnect = resolve;
          }),
        fetchWalletHolding: async () => {
          rpcCallCount += 1;
        },
      });

      currentMode = targetOffline;
      walletGuard.invalidate();
      releaseConnect('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');

      const outcome = await connectPromise;
      expect(outcome).toBe('ABORTED_STALE_OR_OFFLINE');
      expect(rpcCallCount).toBe(0);
    }
  });

  it('preserves deterministic candidate search metadata and offline RPC authority receipts across replay cases', () => {
    const trumpSpec = EVAL_CASES.find((c) => c.id === 'eval-01-trump-ambiguous');
    expect(trumpSpec).toBeDefined();
    const trumpOut = runEvalCase(trumpSpec!);
    expect(trumpOut.resolution.candidates.length).toBe(3);
    for (const c of trumpOut.resolution.candidates) {
      expect(c.searchTransport).toBe('DETERMINISTIC_FIXTURE');
      expect(c.searchCallId).toBe('eval-fixture-search-trump');
      expect(c.searchFetchedAtIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(c.pinnedOriginNote).toContain('GeckoTerminal');
    }

    const rpc429Spec = EVAL_CASES.find((c) => c.id === 'eval-08-rpc-largest-accounts-429');
    expect(rpc429Spec).toBeDefined();
    const rpcOut = runEvalCase(rpc429Spec!);
    expect(rpcOut.brief?.refusals.some((r) => r.reasonCode === 'RPC_UNAVAILABLE')).toBe(true);
    const mintKey = `claim-${rpcOut.brief!.lockedMints[0]}-mintAuthority`;
    const mintSpan = rpcOut.brief?.evidenceMap[mintKey];
    expect(mintSpan).toBeDefined();
    expect(mintSpan?.sourceTransport).toBe('DETERMINISTIC_FIXTURE');
    expect(mintSpan?.solanaSlot).toBeTypeOf('number');
  });
});
