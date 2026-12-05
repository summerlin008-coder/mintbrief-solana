import type { ParsedQuery, ResolutionResult, TokenCandidate } from './types';

export interface UpstreamErrorInfo {
  statusCode?: number;
  endpoint: string;
  message: string;
  retryAfterSec?: number;
}

/**
 * Pure deterministic Disambiguation Gate.
 * Never guesses among multiple Solana mints matching a ticker, and requires explicit
 * mint locking for unverified long-tail pools before synthesizing any numeric claims.
 */
export function resolveQueryCandidates(
  parsedQuery: ParsedQuery,
  candidates: TokenCandidate[],
  lockedMints: string[],
  upstreamError?: UpstreamErrorInfo
): ResolutionResult {
  if (upstreamError) {
    return {
      status: 'UPSTREAM_ERROR',
      parsedQuery,
      candidates: [],
      lockedMints: [],
      reasonMessage: upstreamError.message,
      errorDetail: upstreamError,
    };
  }

  // Deduplicate candidates by mintAddress while preserving highest-liquidity record first
  const byMint = new Map<string, TokenCandidate>();
  for (const cand of candidates) {
    const existing = byMint.get(cand.mintAddress);
    if (!existing) {
      byMint.set(cand.mintAddress, cand);
    } else {
      const existingReserve = existing.reserveUsd ?? -1;
      const candReserve = cand.reserveUsd ?? -1;
      if (candReserve > existingReserve) {
        byMint.set(cand.mintAddress, cand);
      }
    }
  }
  const uniqueCandidates = Array.from(byMint.values()).sort(
    (a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1)
  );

  // Explicit mint addresses in query or already locked by user override ambiguity
  const targetMints = Array.from(
    new Set([...parsedQuery.explicitMints, ...lockedMints])
  );

  const requiredTargetCount = parsedQuery.isComparison
    ? Math.max(2, parsedQuery.tickerTerms.length + parsedQuery.explicitMints.length)
    : 1;

  if (
    targetMints.length > 0 &&
    (parsedQuery.tickerTerms.length === 0 || targetMints.length >= Math.min(2, requiredTargetCount))
  ) {
    return {
      status: 'RESOLVED',
      parsedQuery,
      candidates: uniqueCandidates,
      lockedMints: targetMints.slice(0, 2),
      reasonMessage: `Locked ${targetMints.slice(0, 2).length} explicit Solana mint address(es) for verified synthesis.`,
    };
  }

  if (uniqueCandidates.length === 0) {
    return {
      status: 'NOT_FOUND',
      parsedQuery,
      candidates: [],
      lockedMints: [],
      reasonMessage:
        parsedQuery.raw.length === 0
          ? 'Enter a Solana ticker or Base58 Mint Address to begin.'
          : `No matching Solana SPL mints found for "${parsedQuery.raw}". Provide an exact Base58 Mint Address.`,
    };
  }

  // Strictly enforce explicit confirmation when any ticker search returns candidates
  // unless user already explicitly locked the mint(s).
  if (uniqueCandidates.length > 1 || parsedQuery.tickerTerms.length > 0) {
    const plural = uniqueCandidates.length > 1;
    return {
      status: 'NEEDS_DISAMBIGUATION',
      parsedQuery,
      candidates: uniqueCandidates,
      lockedMints,
      reasonMessage: plural
        ? `Disambiguation Gate active: ${uniqueCandidates.length} distinct Solana mints matched "${parsedQuery.raw}". MintBrief refuses to guess — lock exact Mint Address(es) below.`
        : `Explicit Mint Confirmation required: confirm the Base58 Mint Address for "${parsedQuery.raw}" before generating numeric claims.`,
    };
  }

  return {
    status: 'RESOLVED',
    parsedQuery,
    candidates: uniqueCandidates,
    lockedMints: [uniqueCandidates[0].mintAddress],
    reasonMessage: 'Resolved single explicit mint address.',
  };
}
