import { describe, expect, it } from 'vitest';
import { buildResearchBrief, formatCompactUsd, formatUsdPrice } from '../src/engine/briefGuard';
import {
  computePoolChartLayout,
  valueUsdToYCoord,
  yCoordToValueUsd,
} from '../src/engine/chartGeometry';
import { resolveQueryCandidates } from '../src/engine/disambiguator';
import { EVAL_CASES, runEvaluationSuite } from '../src/engine/evalHarness';
import {
  computeDeterministicProofDigest,
  isValidSolanaAddress,
  parseResearchQuery,
  redactRequestSummary,
  shortAddress,
} from '../src/engine/solanaAddress';
import type { FieldObservation, NormalizedTokenSnapshot, PoolLiquidityEntry } from '../src/engine/types';

function makeObs<T>(
  value: T | null,
  path: string,
  errorNote?: string,
  sourceTransport: FieldObservation<T>['sourceTransport'] = 'GECKOTERMINAL_ONCHAIN_V2'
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
  };
}

describe('solanaAddress & query parsing', () => {
  it('validates canonical Solana Base58 mint addresses and rejects malformed strings', () => {
    expect(isValidSolanaAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe(true);
    expect(isValidSolanaAddress('6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN')).toBe(true);
    expect(isValidSolanaAddress('0OIl_InvalidBase58_Mint')).toBe(false);
    expect(isValidSolanaAddress('BONK')).toBe(false);
  });

  it('extracts comparison intent and mints cleanly from natural prompts', () => {
    const parsed = parseResearchQuery(
      'Compare DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 vs TRUMP liquidity'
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

describe('briefGuard provenance & missing-data refusal', () => {
  it('never substitutes FDV for missing Market Cap and achieves 100% EvidenceSpan coverage', () => {
    const snap: NormalizedTokenSnapshot = {
      mintAddress: '7xTaikMint1111111111111111111111111111111111',
      symbol: 'TAIL',
      name: 'LongTail Token',
      coingeckoCoinId: null,
      imageUrl: null,
      decimals: makeObs(6, 'decimals'),
      priceUsd: makeObs(0.00421, 'data.attributes.price_usd'),
      change24hPct: makeObs(12.4, 'included[0].attributes.price_change_percentage.h24'),
      marketCapUsd: makeObs<number>(null, 'data.attributes.market_cap_usd'),
      fdvUsd: makeObs(4_210_000, 'data.attributes.fdv_usd'),
      reserveUsd: makeObs(28_400, 'data.attributes.total_reserve_in_usd'),
      volume24hUsd: makeObs(19_200, 'data.attributes.volume_usd.h24'),
      totalSupplyUi: makeObs(1_000_000_000, 'result.value.uiAmount', undefined, 'SOLANA_MAINNET_RPC'),
      mintAuthority: makeObs<string | null>(null, 'mintAuthority', undefined, 'SOLANA_MAINNET_RPC'),
      freezeAuthority: makeObs<string | null>(null, 'freezeAuthority', undefined, 'SOLANA_MAINNET_RPC'),
      top10ConcentrationPct: makeObs<number>(null, 'top10', 'RPC 429 on getTokenLargestAccounts', 'SOLANA_MAINNET_RPC'),
      topPools: [],
    };

    const brief = buildResearchBrief([snap], 'LIVE_API', snap.mintAddress, [snap.mintAddress]);
    expect(brief.metrics.evidenceCoveragePct).toBe(100);
    expect(brief.claims.some((c) => c.label === 'Market Cap')).toBe(false);
    expect(brief.refusals.some((r) => r.reasonCode === 'UNVERIFIED_MARKET_CAP')).toBe(true);
    expect(brief.refusals.some((r) => r.reasonCode === 'RPC_UNAVAILABLE')).toBe(true);
    expect(formatCompactUsd(4_210_000)).toBe('$4.21M');
    expect(formatUsdPrice(0.00000163)).toBe('$0.00000163');
  });
});

describe('chartGeometry coordinate invariants', () => {
  it('maintains round-trip pixel-to-USD coordinate accuracy and handles empty pools', () => {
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
      },
      {
        poolAddress: 'PoolB',
        pairName: 'TRUMP / SOL',
        dexName: 'Raydium',
        reserveUsd: 820_000,
        volume24hUsd: 450_000,
        priceChange24hPct: -15.9,
        poolCreatedAt: '2025-01-18T07:10:00Z',
        endpoint: 'https://api.geckoterminal.com/...',
        fetchedAtIso: '2026-12-05T13:00:00Z',
      },
    ];
    const layout = computePoolChartLayout(pools, 640, 220);
    expect(layout.bars.length).toBe(2);
    expect(layout.bars[0].reserveUsd).toBe(2_956_156);

    const sampleVal = 1_548_542;
    const y = valueUsdToYCoord(sampleVal, layout);
    const recovered = yCoordToValueUsd(y, layout);
    expect(Math.abs(recovered - sampleVal)).toBeLessThan(1e-4);
  });
});

describe('deterministic 14-case anti-hallucination eval harness', () => {
  it('passes all 14 adversarial cases with 100% coverage, 0 ambiguous guesses, and 0 unsupported claims', () => {
    const report = runEvaluationSuite();
    expect(report.totalCases).toBe(EVAL_CASES.length);
    expect(report.passedCases).toBe(14);
    expect(report.numericClaimCoveragePct).toBe(100);
    expect(report.ambiguousGuessCount).toBe(0);
    expect(report.unsupportedClaimCount).toBe(0);
    expect(report.baselineAmbiguousGuesses).toBeGreaterThan(0);
    expect(report.baselineUnsupportedClaims).toBeGreaterThan(0);
  });
});
