import { computeDeterministicProofDigest, shortAddress } from './solanaAddress';
import type {
  BriefClaim,
  ComparisonRow,
  DataMode,
  EvidenceSpan,
  FieldObservation,
  NormalizedTokenSnapshot,
  RefusalItem,
  ResearchBrief,
} from './types';

export function formatUsdPrice(value: number): string {
  if (!Number.isFinite(value)) return 'N/A';
  if (value === 0) return '$0.00';
  const abs = Math.abs(value);
  if (abs >= 1) {
    return `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (abs >= 0.001) {
    return `$${value.toFixed(6)}`;
  }
  return `$${value.toFixed(8)}`;
}

export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return 'N/A';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return 'N/A';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatTokenSupply(value: number): string {
  if (!Number.isFinite(value)) return 'N/A';
  if (value >= 1_000_000_000_000) return `${(value / 1_000_000_000_000).toFixed(2)}T`;
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function registerEvidence(
  evidenceMap: Record<string, EvidenceSpan>,
  claimId: string,
  claimLabel: string,
  mintAddress: string,
  obs: FieldObservation<number | string | null>,
  formattedValue: string
): EvidenceSpan {
  const span: EvidenceSpan = {
    claimId,
    claimLabel,
    mintAddress,
    sourceTransport: obs.sourceTransport,
    endpoint: obs.endpoint,
    jsonPath: obs.jsonPath,
    rawValue: obs.rawValue,
    formattedValue,
    fetchedAtIso: obs.fetchedAtIso,
    solanaSlot: obs.solanaSlot,
    requestSummary: obs.requestSummary,
    mcpEquivalentSnippet: obs.mcpEquivalentSnippet,
  };
  evidenceMap[claimId] = span;
  return span;
}

function pushMissingRefusal(
  refusals: RefusalItem[],
  mintAddress: string,
  claimKey: string,
  claimLabel: string,
  obs: FieldObservation<number | string | null>,
  nowIso: string
) {
  const isRateLimited = obs.errorNote?.includes('429');
  const isRpcError = obs.sourceTransport === 'SOLANA_MAINNET_RPC' && Boolean(obs.errorNote);
  const reasonCode =
    claimKey === 'marketCapUsd'
      ? 'UNVERIFIED_MARKET_CAP'
      : isRpcError
        ? 'RPC_UNAVAILABLE'
        : isRateLimited
          ? 'UPSTREAM_RATE_LIMIT'
          : 'MISSING_FIELD';

  const message =
    claimKey === 'marketCapUsd'
      ? `Refused Market Cap claim for ${shortAddress(mintAddress)}: upstream returned null circulating market cap. MintBrief does not substitute FDV for Market Cap.`
      : obs.errorNote
        ? `Refused ${claimLabel} for ${shortAddress(mintAddress)}: ${obs.errorNote}`
        : `Refused ${claimLabel} for ${shortAddress(mintAddress)}: upstream field ${obs.jsonPath} returned null or missing.`;

  refusals.push({
    refusalId: `refusal-${mintAddress}-${claimKey}`,
    claimKey,
    claimLabel,
    mintAddress,
    reasonCode,
    message,
    sourceEndpoint: obs.endpoint,
    fetchedAtIso: obs.fetchedAtIso || nowIso,
  });
}

function buildMetricComparison(
  metricKey: string,
  metricLabel: string,
  snapA: NormalizedTokenSnapshot,
  snapB: NormalizedTokenSnapshot,
  obsA: FieldObservation<number>,
  obsB: FieldObservation<number>,
  formatter: (n: number) => string,
  evidenceMap: Record<string, EvidenceSpan>,
  nowIso: string
): ComparisonRow {
  const idA = `cmp-${snapA.mintAddress}-${metricKey}`;
  const idB = `cmp-${snapB.mintAddress}-${metricKey}`;

  const valA =
    obsA.value !== null && Number.isFinite(obsA.value)
      ? registerEvidence(
          evidenceMap,
          idA,
          `${snapA.symbol} ${metricLabel}`,
          snapA.mintAddress,
          obsA,
          formatter(obsA.value)
        ).formattedValue
      : null;

  const valB =
    obsB.value !== null && Number.isFinite(obsB.value)
      ? registerEvidence(
          evidenceMap,
          idB,
          `${snapB.symbol} ${metricLabel}`,
          snapB.mintAddress,
          obsB,
          formatter(obsB.value)
        ).formattedValue
      : null;

  if (valA === null || valB === null || obsA.value === null || obsB.value === null) {
    const missingLabel =
      valA === null && valB === null
        ? `${snapA.symbol} and ${snapB.symbol}`
        : valA === null
          ? snapA.symbol
          : snapB.symbol;
    const refusal: RefusalItem = {
      refusalId: `refusal-cmp-${metricKey}`,
      claimKey: metricKey,
      claimLabel: `${metricLabel} Comparison`,
      reasonCode: 'ASYMMETRIC_COMPARISON',
      message: `Cannot rank ${metricLabel} between ${snapA.symbol} and ${snapB.symbol}: missing verified ${metricLabel} data for ${missingLabel}.`,
      fetchedAtIso: nowIso,
    };
    return {
      metricKey,
      metricLabel,
      mintAValue: valA,
      mintBValue: valB,
      evidenceIdA: valA ? idA : undefined,
      evidenceIdB: valB ? idB : undefined,
      refusal,
      deltaSummary: 'Refused (incomplete pair)',
    };
  }

  let deltaSummary = 'Equal';
  if (obsA.value !== obsB.value) {
    if (obsB.value > 0 && obsA.value > 0 && metricKey !== 'change24hPct') {
      const ratio = obsA.value >= obsB.value ? obsA.value / obsB.value : obsB.value / obsA.value;
      const leader = obsA.value > obsB.value ? snapA.symbol : snapB.symbol;
      deltaSummary = `${leader} ${ratio.toFixed(2)}x`;
    } else {
      const leader = obsA.value > obsB.value ? snapA.symbol : snapB.symbol;
      deltaSummary = `${leader} higher`;
    }
  }

  return {
    metricKey,
    metricLabel,
    mintAValue: valA,
    mintBValue: valB,
    evidenceIdA: idA,
    evidenceIdB: idB,
    deltaSummary,
  };
}

/**
 * Deterministically synthesizes an audited ResearchBrief where EVERY numeric claim
 * binds to an EvidenceSpan and every missing field produces an explicit RefusalItem.
 */
export function buildResearchBrief(
  snapshots: NormalizedTokenSnapshot[],
  mode: DataMode,
  query: string,
  lockedMints: string[],
  nowIso: string = new Date().toISOString()
): ResearchBrief {
  const claims: BriefClaim[] = [];
  const refusals: RefusalItem[] = [];
  const evidenceMap: Record<string, EvidenceSpan> = {};

  for (const snap of snapshots) {
    const labelPrefix = `${snap.symbol} (${shortAddress(snap.mintAddress)})`;

    // 1. Price USD
    if (snap.priceUsd.value !== null && Number.isFinite(snap.priceUsd.value)) {
      const formatted = formatUsdPrice(snap.priceUsd.value);
      const claimId = `claim-${snap.mintAddress}-priceUsd`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Spot Price`, snap.mintAddress, snap.priceUsd, formatted);
      claims.push({
        claimId,
        category: 'VALUATION',
        label: 'Spot Price',
        text: `${labelPrefix} trades at ${formatted} based on live Solana DEX/market aggregation.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'priceUsd', 'Spot Price (USD)', snap.priceUsd, nowIso);
    }

    // 2. 24h Change %
    if (snap.change24hPct.value !== null && Number.isFinite(snap.change24hPct.value)) {
      const formatted = formatPercent(snap.change24hPct.value);
      const claimId = `claim-${snap.mintAddress}-change24hPct`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} 24h Price Change`, snap.mintAddress, snap.change24hPct, formatted);
      claims.push({
        claimId,
        category: 'MARKET_STRUCTURE',
        label: '24h Price Change',
        text: `${labelPrefix} moved ${formatted} over the past 24 hours across tracked primary pools.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'change24hPct', '24h Change (%)', snap.change24hPct, nowIso);
    }

    // 3. Market Cap USD (NEVER substitute FDV)
    if (snap.marketCapUsd.value !== null && Number.isFinite(snap.marketCapUsd.value)) {
      const formatted = formatCompactUsd(snap.marketCapUsd.value);
      const claimId = `claim-${snap.mintAddress}-marketCapUsd`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Circulating Market Cap`, snap.mintAddress, snap.marketCapUsd, formatted);
      claims.push({
        claimId,
        category: 'VALUATION',
        label: 'Market Cap',
        text: `${labelPrefix} carries a verified circulating market cap of ${formatted}.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'marketCapUsd', 'Circulating Market Cap', snap.marketCapUsd, nowIso);
    }

    // 4. FDV USD
    if (snap.fdvUsd.value !== null && Number.isFinite(snap.fdvUsd.value)) {
      const formatted = formatCompactUsd(snap.fdvUsd.value);
      const claimId = `claim-${snap.mintAddress}-fdvUsd`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Fully Diluted Valuation`, snap.mintAddress, snap.fdvUsd, formatted);
      claims.push({
        claimId,
        category: 'VALUATION',
        label: 'FDV',
        text: `${labelPrefix} has an implied fully diluted valuation (FDV) of ${formatted}.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'fdvUsd', 'Fully Diluted Valuation (FDV)', snap.fdvUsd, nowIso);
    }

    // 5. Total Pool Liquidity Reserve USD
    if (snap.reserveUsd.value !== null && Number.isFinite(snap.reserveUsd.value)) {
      const formatted = formatCompactUsd(snap.reserveUsd.value);
      const claimId = `claim-${snap.mintAddress}-reserveUsd`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Pool Liquidity Reserve`, snap.mintAddress, snap.reserveUsd, formatted);
      const depthQualifier =
        snap.reserveUsd.value === 0
          ? 'Zero active pool depth detected — high execution slippage risk.'
          : snap.reserveUsd.value < 50_000
            ? 'Thin pool reserve under $50K — verify slippage before routing.'
            : 'Tracked Solana DEX liquidity depth.';
      claims.push({
        claimId,
        category: 'LIQUIDITY',
        label: 'Liquidity Reserve',
        text: `${labelPrefix} holds ${formatted} in total pool reserves. ${depthQualifier}`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'reserveUsd', 'Pool Liquidity Reserve', snap.reserveUsd, nowIso);
    }

    // 6. 24h DEX Volume USD
    if (snap.volume24hUsd.value !== null && Number.isFinite(snap.volume24hUsd.value)) {
      const formatted = formatCompactUsd(snap.volume24hUsd.value);
      const claimId = `claim-${snap.mintAddress}-volume24hUsd`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} 24h DEX Volume`, snap.mintAddress, snap.volume24hUsd, formatted);
      claims.push({
        claimId,
        category: 'LIQUIDITY',
        label: '24h DEX Volume',
        text: `${labelPrefix} recorded ${formatted} in 24-hour on-chain swap volume.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'volume24hUsd', '24h Volume (USD)', snap.volume24hUsd, nowIso);
    }

    // 7. On-Chain Mint Supply & Decimals (Solana Mainnet RPC)
    if (snap.totalSupplyUi.value !== null && Number.isFinite(snap.totalSupplyUi.value)) {
      const formatted = formatTokenSupply(snap.totalSupplyUi.value);
      const claimId = `claim-${snap.mintAddress}-supplyUi`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} On-Chain Supply`, snap.mintAddress, snap.totalSupplyUi, formatted);
      claims.push({
        claimId,
        category: 'ONCHAIN_RISK',
        label: 'SPL Supply',
        text: `${labelPrefix} reports ${formatted} tokens in on-chain SPL supply verified at Solana slot.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'totalSupplyUi', 'On-Chain SPL Supply', snap.totalSupplyUi, nowIso);
    }

    // 8. Mint & Freeze Authority (register clickable evidence even when null/revoked)
    if (!snap.mintAuthority.errorNote) {
      const mintAuthText = snap.mintAuthority.value === null ? 'Revoked (null)' : `ACTIVE (${shortAddress(snap.mintAuthority.value)})`;
      const claimId = `claim-${snap.mintAddress}-mintAuthority`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Mint Authority`, snap.mintAddress, snap.mintAuthority, mintAuthText);
      if (snap.mintAuthority.value !== null) {
        claims.push({
          claimId,
          category: 'ONCHAIN_RISK',
          label: 'Mint Authority Risk',
          text: `${labelPrefix} retains an active mint authority (${shortAddress(snap.mintAuthority.value)}), allowing additional token supply issuance.`,
          numericValueText: 'Active Authority',
          mintAddress: snap.mintAddress,
          evidenceId: claimId,
        });
      }
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'mintAuthority', 'SPL Mint Authority', snap.mintAuthority, nowIso);
    }

    if (!snap.freezeAuthority.errorNote) {
      const freezeAuthText = snap.freezeAuthority.value === null ? 'Revoked (null)' : `ACTIVE (${shortAddress(snap.freezeAuthority.value)})`;
      const claimId = `claim-${snap.mintAddress}-freezeAuthority`;
      registerEvidence(evidenceMap, claimId, `${snap.symbol} Freeze Authority`, snap.mintAddress, snap.freezeAuthority, freezeAuthText);
      if (snap.freezeAuthority.value !== null) {
        claims.push({
          claimId,
          category: 'ONCHAIN_RISK',
          label: 'Freeze Authority Risk',
          text: `${labelPrefix} retains an active freeze authority (${shortAddress(snap.freezeAuthority.value)}), permitting holder account freezes.`,
          numericValueText: 'Active Freeze',
          mintAddress: snap.mintAddress,
          evidenceId: claimId,
        });
      }
    } else {
      pushMissingRefusal(refusals, snap.mintAddress, 'freezeAuthority', 'SPL Freeze Authority', snap.freezeAuthority, nowIso);
    }

    // 9. Optional Top-10 Holder Concentration (refuses honestly when RPC returns 429)
    if (snap.top10ConcentrationPct.value !== null && Number.isFinite(snap.top10ConcentrationPct.value)) {
      const formatted = `${snap.top10ConcentrationPct.value.toFixed(2)}%`;
      const claimId = `claim-${snap.mintAddress}-top10ConcentrationPct`;
      registerEvidence(
        evidenceMap,
        claimId,
        `${snap.symbol} Top-10 Holder Concentration`,
        snap.mintAddress,
        snap.top10ConcentrationPct,
        formatted
      );
      claims.push({
        claimId,
        category: 'ONCHAIN_RISK',
        label: 'Top-10 Holder Share',
        text: `${labelPrefix} top 10 SPL token accounts hold ${formatted} of total supply.`,
        numericValueText: formatted,
        mintAddress: snap.mintAddress,
        evidenceId: claimId,
      });
    } else if (snap.top10ConcentrationPct.errorNote) {
      pushMissingRefusal(
        refusals,
        snap.mintAddress,
        'top10ConcentrationPct',
        'Top-10 Holder Share',
        snap.top10ConcentrationPct,
        nowIso
      );
    }
  }

  // Pairwise Comparison Matrix when 2 mints locked
  const comparisons: ComparisonRow[] = [];
  if (snapshots.length === 2) {
    const [a, b] = snapshots;
    const rows = [
      buildMetricComparison('priceUsd', 'Spot Price (USD)', a, b, a.priceUsd, b.priceUsd, formatUsdPrice, evidenceMap, nowIso),
      buildMetricComparison('marketCapUsd', 'Circulating Market Cap', a, b, a.marketCapUsd, b.marketCapUsd, formatCompactUsd, evidenceMap, nowIso),
      buildMetricComparison('fdvUsd', 'Fully Diluted Valuation', a, b, a.fdvUsd, b.fdvUsd, formatCompactUsd, evidenceMap, nowIso),
      buildMetricComparison('reserveUsd', 'Pool Liquidity Reserve', a, b, a.reserveUsd, b.reserveUsd, formatCompactUsd, evidenceMap, nowIso),
      buildMetricComparison('volume24hUsd', '24h DEX Volume', a, b, a.volume24hUsd, b.volume24hUsd, formatCompactUsd, evidenceMap, nowIso),
      buildMetricComparison('change24hPct', '24h Price Change', a, b, a.change24hPct, b.change24hPct, formatPercent, evidenceMap, nowIso),
    ];
    for (const row of rows) {
      comparisons.push(row);
      if (row.refusal) {
        refusals.push(row.refusal);
      }
    }
  }

  const boundClaims = claims.filter((c) => Boolean(evidenceMap[c.evidenceId]));
  const coveragePct =
    claims.length === 0 ? 100 : Math.round((boundClaims.length / claims.length) * 1000) / 10;

  const digest = computeDeterministicProofDigest({
    lockedMints,
    claims: claims.map((c) => c.claimId),
    refusals: refusals.map((r) => r.refusalId),
    evidenceIds: Object.keys(evidenceMap),
  });

  return {
    briefId: `brief-${digest}`,
    mode,
    query,
    lockedMints,
    generatedAtIso: nowIso,
    snapshots,
    claims,
    refusals,
    evidenceMap,
    comparisons,
    metrics: {
      totalNumericClaims: claims.length,
      boundNumericClaims: boundClaims.length,
      evidenceCoveragePct: coveragePct,
      totalRefusals: refusals.length,
    },
    proofDigest: digest,
  };
}
