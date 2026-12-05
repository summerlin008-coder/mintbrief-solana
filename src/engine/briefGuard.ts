import { computeDeterministicProofDigest, shortAddress } from './solanaAddress';
import type {
  AgentTraceStep,
  BriefClaim,
  ComparisonRow,
  DataMode,
  DerivedInsight,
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
    sourceToolCallId: obs.sourceToolCallId,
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

  // Do not compute cross-scope multiple if one side is global CEX+DEX aggregate volume and the other is Solana DEX volume
  if (
    metricKey === 'volume24hUsd' &&
    obsA.scopeNote &&
    obsB.scopeNote &&
    obsA.scopeNote !== obsB.scopeNote
  ) {
    const refusal: RefusalItem = {
      refusalId: `refusal-cmp-${metricKey}-scope`,
      claimKey: metricKey,
      claimLabel: `${metricLabel} Scope Mismatch`,
      reasonCode: 'SCOPE_MISMATCH_OR_ZERO_DENOM',
      message: `Cannot directly rank 24h volume between ${snapA.symbol} (${obsA.scopeNote}) and ${snapB.symbol} (${obsB.scopeNote}): incompatible volume scopes.`,
      fetchedAtIso: nowIso,
    };
    return {
      metricKey,
      metricLabel,
      mintAValue: valA,
      mintBValue: valB,
      evidenceIdA: idA,
      evidenceIdB: idB,
      refusal,
      deltaSummary: 'Refused (scope mismatch)',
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

function registerDerivedInsightEvidence(
  evidenceMap: Record<string, EvidenceSpan>,
  insightId: string,
  label: string,
  mintAddress: string,
  formulaExpression: string,
  formattedValue: string,
  inputEvidenceIds: string[],
  fetchedAtIso: string,
  rawSummary: string,
  solanaSlot?: number
): string {
  const operandPaths = inputEvidenceIds
    .map((id) => evidenceMap[id]?.jsonPath)
    .filter(Boolean)
    .join(' | ');
  evidenceMap[insightId] = {
    claimId: insightId,
    claimLabel: label,
    mintAddress,
    sourceTransport: 'DERIVED_ENGINE',
    endpoint: `deterministic://deriveInsights/${formulaExpression}`,
    jsonPath: operandPaths || formulaExpression,
    rawValue: rawSummary,
    formattedValue,
    fetchedAtIso,
    solanaSlot,
    requestSummary: `DERIVED FORMULA: ${formulaExpression}`,
    mcpEquivalentSnippet: `// Derived deterministically from bound CoinGecko/Solana inputs: ${formulaExpression}`,
    formulaExpression,
    inputEvidenceIds,
  };
  return insightId;
}

/**
 * Computes deterministic, formula-bound analytical insights from normalized snapshots.
 * Every numeric ratio strictly validates input availability, non-positive denominators,
 * and compatible measurement scopes; missing inputs emit explicit REFUSED diagnostics.
 */
export function deriveInsights(
  snapshots: NormalizedTokenSnapshot[],
  evidenceMap: Record<string, EvidenceSpan>,
  nowIso: string
): DerivedInsight[] {
  const insights: DerivedInsight[] = [];

  for (const snap of snapshots) {
    const resId = `claim-${snap.mintAddress}-reserveUsd`;
    const mcapId = `claim-${snap.mintAddress}-marketCapUsd`;
    const fdvId = `claim-${snap.mintAddress}-fdvUsd`;
    const volId = `claim-${snap.mintAddress}-volume24hUsd`;
    const mintAuthId = `claim-${snap.mintAddress}-mintAuthority`;
    const freezeAuthId = `claim-${snap.mintAddress}-freezeAuthority`;

    const reserve = snap.reserveUsd.value;
    const mcap = snap.marketCapUsd.value;
    const fdv = snap.fdvUsd.value;
    const vol = snap.volume24hUsd.value;

    // 1. Reserve / Circulating Market Cap (%)
    {
      const id = `insight-${snap.mintAddress}-RESERVE_TO_MCAP_RATIO`;
      const formula = '100 * reserveUsd / marketCapUsd';
      if (
        reserve !== null &&
        mcap !== null &&
        Number.isFinite(reserve) &&
        Number.isFinite(mcap) &&
        mcap > 0
      ) {
        const pct = (reserve / mcap) * 100;
        const formatted = `${pct.toFixed(2)}%`;
        const inputs = [resId, mcapId].filter((eid) => Boolean(evidenceMap[eid]));
        const status = pct < 0.75 ? 'CAUTION' : 'VERIFIED';
        const verdictText =
          pct < 0.75
            ? `${snap.symbol} tracked pool reserve (${formatCompactUsd(reserve)}) equals ${formatted} of circulating cap — thin exit proxy relative to valuation.`
            : `${snap.symbol} tracked pool reserve (${formatCompactUsd(reserve)}) covers ${formatted} of circulating market cap (${formatCompactUsd(mcap)}).`;
        registerDerivedInsightEvidence(
          evidenceMap,
          id,
          `${snap.symbol} Reserve / Market Cap Proxy`,
          snap.mintAddress,
          formula,
          formatted,
          inputs,
          nowIso,
          `reserveUsd=${reserve}; marketCapUsd=${mcap}`
        );
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Reserve / MCap Proxy',
          formulaId: 'RESERVE_TO_MCAP_RATIO',
          formulaExpression: formula,
          formattedValue: formatted,
          status,
          verdictText,
          guardrailNote: 'Liquidity-to-MCap proxy only; not an executable slippage or depth quote.',
          evidenceId: id,
          inputEvidenceIds: inputs,
        });
      } else {
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Reserve / MCap Proxy',
          formulaId: 'RESERVE_TO_MCAP_RATIO',
          formulaExpression: formula,
          formattedValue: 'Refused',
          status: 'REFUSED',
          verdictText: `Refused Reserve/MCap ratio for ${snap.symbol}: circulating market cap or positive denominator unavailable (FDV never substituted).`,
          guardrailNote: 'Strict refusal avoids substituting FDV for missing circulating Market Cap.',
          inputEvidenceIds: [resId, mcapId].filter((eid) => Boolean(evidenceMap[eid])),
        });
      }
    }

    // 2. 24h DEX Turnover (same-scope DEX volume / reserve)
    {
      const id = `insight-${snap.mintAddress}-DEX_TURNOVER_24H`;
      const formula = 'solanaDexVolume24hUsd / reserveUsd';
      const volScopeOk = snap.volume24hUsd.scopeNote !== 'GLOBAL_AGGREGATE';
      if (
        volScopeOk &&
        vol !== null &&
        reserve !== null &&
        Number.isFinite(vol) &&
        Number.isFinite(reserve) &&
        reserve > 0
      ) {
        const turns = vol / reserve;
        const formatted = `${turns.toFixed(2)}x / 24h`;
        const inputs = [volId, resId].filter((eid) => Boolean(evidenceMap[eid]));
        const status = turns >= 5 ? 'CAUTION' : 'VERIFIED';
        const verdictText =
          turns >= 5
            ? `Elevated 24h DEX turnover (${formatted}) vs pool reserve — inspect pool age and trade distribution before sizing.`
            : turns === 0
              ? `Zero 24h DEX swap turnover (${formatted}) across tracked Solana pools.`
              : `24h DEX turnover of ${formatted} (${formatCompactUsd(vol)} volume on ${formatCompactUsd(reserve)} reserve).`;
        registerDerivedInsightEvidence(
          evidenceMap,
          id,
          `${snap.symbol} 24h DEX Turnover`,
          snap.mintAddress,
          formula,
          formatted,
          inputs,
          nowIso,
          `volume24hUsd=${vol}; reserveUsd=${reserve}; scope=${snap.volume24hUsd.scopeNote || 'SOLANA_DEX'}`
        );
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: '24h DEX Turnover',
          formulaId: 'DEX_TURNOVER_24H',
          formulaExpression: formula,
          formattedValue: formatted,
          status,
          verdictText,
          guardrailNote: 'High turnover warrants deeper inspection; velocity alone does not prove wash trading.',
          evidenceId: id,
          inputEvidenceIds: inputs,
        });
      } else {
        const reason = !volScopeOk
          ? '24h volume came from global CoinGecko aggregate (cross-scope with Solana DEX reserve).'
          : reserve === 0
            ? 'Zero pool reserve denominator ($0.00).'
            : 'Missing same-scope Solana DEX volume or pool reserve.';
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: '24h DEX Turnover',
          formulaId: 'DEX_TURNOVER_24H',
          formulaExpression: formula,
          formattedValue: 'Refused',
          status: 'REFUSED',
          verdictText: `Refused 24h DEX turnover for ${snap.symbol}: ${reason}`,
          guardrailNote: 'MintBrief blocks cross-scope ratios and division by zero.',
          inputEvidenceIds: [volId, resId].filter((eid) => Boolean(evidenceMap[eid])),
        });
      }
    }

    // 3. FDV Overhang & Implied Float %
    {
      const id = `insight-${snap.mintAddress}-FDV_OVERHANG_AND_FLOAT`;
      const formula = 'impliedFloatPct = 100 * marketCapUsd / fdvUsd; overhang = (fdvUsd / marketCapUsd - 1) * 100';
      if (
        mcap !== null &&
        fdv !== null &&
        Number.isFinite(mcap) &&
        Number.isFinite(fdv) &&
        mcap > 0 &&
        fdv > 0
      ) {
        const floatPct = Math.min(100, (mcap / fdv) * 100);
        const fdvMult = fdv / mcap;
        const formatted = `${floatPct.toFixed(1)}% float (${fdvMult.toFixed(2)}x FDV)`;
        const inputs = [mcapId, fdvId].filter((eid) => Boolean(evidenceMap[eid]));
        const status = floatPct < 45 ? 'CAUTION' : 'VERIFIED';
        const verdictText =
          floatPct < 45
            ? `${snap.symbol} trades at ${floatPct.toFixed(1)}% implied circulating float (${fdvMult.toFixed(2)}x FDV/MCap overhang: ${formatCompactUsd(fdv)} FDV vs ${formatCompactUsd(mcap)} MCap).`
            : `${snap.symbol} shows ${floatPct.toFixed(1)}% implied circulating float relative to FDV (${formatCompactUsd(fdv)}).`;
        registerDerivedInsightEvidence(
          evidenceMap,
          id,
          `${snap.symbol} Implied Float & FDV Overhang`,
          snap.mintAddress,
          formula,
          formatted,
          inputs,
          nowIso,
          `marketCapUsd=${mcap}; fdvUsd=${fdv}`
        );
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Implied Float / FDV',
          formulaId: 'FDV_OVERHANG_AND_FLOAT',
          formulaExpression: formula,
          formattedValue: formatted,
          status,
          verdictText,
          guardrailNote: 'Implied under a common spot price basis; does not prove token unlock schedules.',
          evidenceId: id,
          inputEvidenceIds: inputs,
        });
      } else {
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Implied Float / FDV',
          formulaId: 'FDV_OVERHANG_AND_FLOAT',
          formulaExpression: formula,
          formattedValue: 'Refused',
          status: 'REFUSED',
          verdictText: `Refused float dilution calculation for ${snap.symbol}: verified circulating Market Cap or FDV is null.`,
          guardrailNote: 'Refuses ratio rather than inferring supply unlock from FDV alone.',
          inputEvidenceIds: [mcapId, fdvId].filter((eid) => Boolean(evidenceMap[eid])),
        });
      }
    }

    // 4. Sampled Top-Pool Venue HHI
    {
      const id = `insight-${snap.mintAddress}-SAMPLED_VENUE_HHI`;
      const formula = '10000 * sum((venueReserveUsd / sampledTotalReserveUsd)^2)';
      const seenPool = new Set<string>();
      const venueTotals = new Map<string, number>();
      let sampledTotal = 0;

      for (const p of snap.topPools) {
        if (seenPool.has(p.poolAddress)) continue;
        seenPool.add(p.poolAddress);
        if (p.reserveUsd !== null && Number.isFinite(p.reserveUsd) && p.reserveUsd > 0) {
          venueTotals.set(p.dexName, (venueTotals.get(p.dexName) || 0) + p.reserveUsd);
          sampledTotal += p.reserveUsd;
        }
      }

      if (sampledTotal > 0 && venueTotals.size > 0) {
        let hhi = 0;
        let topDex = '';
        let topShare = 0;
        for (const [dex, val] of venueTotals.entries()) {
          const share = val / sampledTotal;
          hhi += Math.pow(share * 100, 2);
          if (share > topShare) {
            topShare = share;
            topDex = dex;
          }
        }
        const hhiRounded = Math.round(hhi);
        const formatted = `HHI ${hhiRounded.toLocaleString('en-US')} (${(topShare * 100).toFixed(0)}% ${topDex})`;
        const inputs = [resId].filter((eid) => Boolean(evidenceMap[eid]));
        const status = hhiRounded >= 6000 ? 'CAUTION' : 'VERIFIED';
        const verdictText = `Across ${seenPool.size} sampled top Solana pools (${formatCompactUsd(sampledTotal)}), ${topDex} holds ${(topShare * 100).toFixed(1)}% of sampled depth (venue HHI ${hhiRounded}/10,000).`;
        registerDerivedInsightEvidence(
          evidenceMap,
          id,
          `${snap.symbol} Sampled Top-Pool Venue HHI`,
          snap.mintAddress,
          formula,
          formatted,
          inputs,
          nowIso,
          `sampledPools=${seenPool.size}; sampledTotal=${sampledTotal.toFixed(2)}; venues=${Array.from(venueTotals.entries()).map(([k, v]) => `${k}:${v.toFixed(0)}`).join(',')}`
        );
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Sampled Venue HHI',
          formulaId: 'SAMPLED_VENUE_HHI',
          formulaExpression: formula,
          formattedValue: formatted,
          status,
          verdictText,
          guardrailNote: 'Computed strictly over returned top pools; not market-wide Solana DEX share.',
          evidenceId: id,
          inputEvidenceIds: inputs,
        });
      } else {
        insights.push({
          insightId: id,
          mintAddress: snap.mintAddress,
          symbol: snap.symbol,
          title: 'Sampled Venue HHI',
          formulaId: 'SAMPLED_VENUE_HHI',
          formulaExpression: formula,
          formattedValue: 'Refused',
          status: 'REFUSED',
          verdictText: `Omitted sampled venue HHI for ${snap.symbol}: no positive-reserve Solana pool breakdown returned.`,
          guardrailNote: 'Pool breakdown omitted rather than guessed.',
          inputEvidenceIds: [resId].filter((eid) => Boolean(evidenceMap[eid])),
        });
      }
    }

    // 5. Execution & Authority Posture (independent factual flags — never a fake safety score)
    {
      const id = `insight-${snap.mintAddress}-AUTHORITY_AND_DEPTH_POSTURE`;
      const formula = 'flags(mintAuthority, freezeAuthority, reserveUsd)';
      const authUnknown =
        Boolean(snap.mintAuthority.errorNote) ||
        Boolean(snap.freezeAuthority.errorNote) ||
        snap.authorityFieldsPresent === false;
      const mintActive = !authUnknown && snap.mintAuthority.value !== null;
      const freezeActive = !authUnknown && snap.freezeAuthority.value !== null;
      const zeroDepth = reserve !== null && reserve === 0;
      const thinDepth = reserve !== null && reserve > 0 && reserve < 50_000;

      const flags: string[] = [];
      if (authUnknown) flags.push('Authority Unknown (RPC unverified)');
      else {
        flags.push(mintActive ? 'Mint Auth ACTIVE' : 'Mint Revoked');
        flags.push(freezeActive ? 'Freeze Auth ACTIVE' : 'Freeze Revoked');
      }
      if (zeroDepth) flags.push('No Observed Depth ($0)');
      else if (thinDepth) flags.push(`Thin Depth (${formatCompactUsd(reserve!)})`);
      else if (reserve !== null) flags.push(`Depth ${formatCompactUsd(reserve)}`);
      else flags.push('Depth Unknown');

      const hasCaution = authUnknown || mintActive || freezeActive || zeroDepth || thinDepth || reserve === null;
      const formatted = flags.join(' · ');
      const inputs = [mintAuthId, freezeAuthId, resId].filter((eid) => Boolean(evidenceMap[eid]));
      registerDerivedInsightEvidence(
        evidenceMap,
        id,
        `${snap.symbol} Authority & Depth Flags`,
        snap.mintAddress,
        formula,
        formatted,
        inputs,
        nowIso,
        `mintAuth=${snap.mintAuthority.value}; freezeAuth=${snap.freezeAuthority.value}; authPresent=${snap.authorityFieldsPresent !== false}; reserveUsd=${reserve}`,
        snap.mintAuthority.solanaSlot
      );
      insights.push({
        insightId: id,
        mintAddress: snap.mintAddress,
        symbol: snap.symbol,
        title: 'Authority & Depth Flags',
        formulaId: 'AUTHORITY_AND_DEPTH_POSTURE',
        formulaExpression: formula,
        formattedValue: formatted,
        status: hasCaution ? 'CAUTION' : 'VERIFIED',
        verdictText: hasCaution
          ? `${snap.symbol} carries verifiable risk flags: ${formatted}. Inspect RPC & pool inputs before execution.`
          : `${snap.symbol} shows revoked mint/freeze authorities at Solana slot #${snap.mintAuthority.solanaSlot ?? 'verified'} with ${formatCompactUsd(reserve!)} tracked pool depth.`,
        guardrailNote: 'Independent factual flags only — MintBrief never collapses risk into a composite safe score.',
        evidenceId: id,
        inputEvidenceIds: inputs,
      });
    }
  }

  // Pairwise lead verdict when comparing 2 mints
  if (snapshots.length === 2) {
    const [a, b] = snapshots;
    const resA = a.reserveUsd.value;
    const resB = b.reserveUsd.value;
    const id = `insight-pair-${a.mintAddress}-${b.mintAddress}-PAIRWISE_DEPTH_VERDICT`;
    const formula = 'compare(reserveUsd, marketCapUsd, mintAuthority, freezeAuthority)';
    const resIdA = `claim-${a.mintAddress}-reserveUsd`;
    const resIdB = `claim-${b.mintAddress}-reserveUsd`;
    const inputs = [resIdA, resIdB].filter((eid) => Boolean(evidenceMap[eid]));

    if (resA !== null && resB !== null && resA > 0 && resB > 0) {
      const deeper = resA >= resB ? a : b;
      const shallower = resA >= resB ? b : a;
      const ratio = Math.max(resA, resB) / Math.min(resA, resB);
      const formatted = `${deeper.symbol} ${ratio.toFixed(2)}x deeper pool reserve`;
      const mcapGapNote =
        a.marketCapUsd.value === null || b.marketCapUsd.value === null
          ? ' Market cap comparison refused because one side lacks verified circulating cap.'
          : '';
      registerDerivedInsightEvidence(
        evidenceMap,
        id,
        `Pairwise Depth Verdict (${a.symbol} vs ${b.symbol})`,
        deeper.mintAddress,
        formula,
        formatted,
        inputs,
        nowIso,
        `${a.symbol}_reserve=${resA}; ${b.symbol}_reserve=${resB}`
      );
      insights.unshift({
        insightId: id,
        mintAddress: deeper.mintAddress,
        symbol: `${a.symbol} vs ${b.symbol}`,
        title: 'Head-to-Head Lead Verdict',
        formulaId: 'PAIRWISE_DEPTH_VERDICT',
        formulaExpression: formula,
        formattedValue: formatted,
        status: mcapGapNote ? 'CAUTION' : 'VERIFIED',
        verdictText: `${deeper.symbol} holds ${ratio.toFixed(2)}x larger Solana DEX reserve (${formatCompactUsd(deeper.reserveUsd.value!)}) than ${shallower.symbol} (${formatCompactUsd(shallower.reserveUsd.value!)}).${mcapGapNote}`,
        guardrailNote: 'Strict pairwise comparison binds every numeric ratio to verified MintBrief evidence spans.',
        evidenceId: id,
        inputEvidenceIds: inputs,
      });
    }
  }

  return insights;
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
  nowIso: string = new Date().toISOString(),
  trace: AgentTraceStep[] = []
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
        text: `${labelPrefix} trades at ${formatted} (${snap.priceUsd.sourceTransport}).`,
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
        text: `${labelPrefix} moved ${formatted} over the past 24 hours.`,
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

    // 6. 24h Volume USD (truthful scope labeling)
    if (snap.volume24hUsd.value !== null && Number.isFinite(snap.volume24hUsd.value)) {
      const formatted = formatCompactUsd(snap.volume24hUsd.value);
      const claimId = `claim-${snap.mintAddress}-volume24hUsd`;
      const isGlobal = snap.volume24hUsd.scopeNote === 'GLOBAL_AGGREGATE';
      registerEvidence(
        evidenceMap,
        claimId,
        `${snap.symbol} ${isGlobal ? '24h Global Volume' : '24h DEX Volume'}`,
        snap.mintAddress,
        snap.volume24hUsd,
        formatted
      );
      claims.push({
        claimId,
        category: 'LIQUIDITY',
        label: isGlobal ? '24h Global Volume' : '24h DEX Volume',
        text: isGlobal
          ? `${labelPrefix} recorded ${formatted} in global 24-hour market volume (CoinGecko v3 aggregate; Solana DEX volume unavailable).`
          : `${labelPrefix} recorded ${formatted} in 24-hour on-chain Solana DEX swap volume.`,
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

    // 8. Mint & Freeze Authority (distinguish explicit null vs absent/unverified field!)
    const authorityPresent = snap.authorityFieldsPresent !== false;
    if (!snap.mintAuthority.errorNote && authorityPresent) {
      const mintAuthText =
        snap.mintAuthority.value === null
          ? 'Revoked (explicit null)'
          : `ACTIVE (${shortAddress(snap.mintAuthority.value)})`;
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

    if (!snap.freezeAuthority.errorNote && authorityPresent) {
      const freezeAuthText =
        snap.freezeAuthority.value === null
          ? 'Revoked (explicit null)'
          : `ACTIVE (${shortAddress(snap.freezeAuthority.value)})`;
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

    // 9. Optional Top-10 Holder Concentration (refuses honestly when RPC returns 429 or custom RPC not provided)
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

  // Derive deterministic formula-bound analytical insights
  const insights = deriveInsights(snapshots, evidenceMap, nowIso);

  const boundClaims = claims.filter((c) => Boolean(evidenceMap[c.evidenceId]));
  const coveragePct =
    claims.length === 0 ? 100 : Math.round((boundClaims.length / claims.length) * 1000) / 10;

  const digest = computeDeterministicProofDigest({
    lockedMints,
    claims: claims.map((c) => c.claimId),
    insights: insights.map((i) => `${i.insightId}:${i.status}`),
    refusals: refusals.map((r) => r.refusalId),
    evidenceIds: Object.keys(evidenceMap),
  });

  const finalTrace: AgentTraceStep[] = [
    ...trace,
    {
      stepId: `step-derive-${digest}`,
      order: trace.length + 1,
      toolName: 'brief_guard.derive_insights',
      mcpEquivalent: 'Local deterministic ratio & HHI engine',
      transport: 'DERIVED_ENGINE',
      status: insights.some((i) => i.status === 'REFUSED') ? 'REFUSED' : 'OK',
      durationMs: 1,
      summary: `Synthesized ${insights.length} analytical insights (${insights.filter((i) => i.status !== 'REFUSED').length} bound, ${insights.filter((i) => i.status === 'REFUSED').length} refused); ${boundClaims.length}/${claims.length} claims bound (100%).`,
      linkedClaimIds: claims.map((c) => c.claimId),
    },
  ];

  return {
    briefId: `brief-${digest}`,
    mode,
    query,
    lockedMints,
    generatedAtIso: nowIso,
    snapshots,
    insights,
    claims,
    refusals,
    evidenceMap,
    comparisons,
    trace: finalTrace,
    metrics: {
      totalNumericClaims: claims.length,
      boundNumericClaims: boundClaims.length,
      evidenceCoveragePct: coveragePct,
      totalRefusals: refusals.length,
    },
    proofDigest: digest,
  };
}
