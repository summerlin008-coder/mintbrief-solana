export type DataMode = 'LIVE_API' | 'SANDBOX_FIXTURE';

export type SourceTransport =
  | 'COINGECKO_API_V3'
  | 'GECKOTERMINAL_ONCHAIN_V2'
  | 'COINGECKO_PRO_ONCHAIN'
  | 'SOLANA_MAINNET_RPC'
  | 'DETERMINISTIC_FIXTURE';

export interface EvidenceSpan {
  claimId: string;
  claimLabel: string;
  mintAddress: string;
  sourceTransport: SourceTransport;
  endpoint: string;
  jsonPath: string;
  rawValue: string | number | boolean | null;
  formattedValue: string;
  fetchedAtIso: string;
  solanaSlot?: number;
  requestSummary: string;
  mcpEquivalentSnippet: string;
}

export type RefusalReasonCode =
  | 'AMBIGUOUS_MINT'
  | 'MISSING_FIELD'
  | 'UNVERIFIED_MARKET_CAP'
  | 'UPSTREAM_RATE_LIMIT'
  | 'UPSTREAM_ERROR'
  | 'RPC_UNAVAILABLE'
  | 'ASYMMETRIC_COMPARISON';

export interface RefusalItem {
  refusalId: string;
  claimKey: string;
  claimLabel: string;
  mintAddress?: string;
  reasonCode: RefusalReasonCode;
  message: string;
  sourceEndpoint?: string;
  fetchedAtIso: string;
}

export type AuthorityStatus = 'REVOKED' | 'ACTIVE' | 'UNKNOWN';

export interface TokenCandidate {
  mintAddress: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
  imageUrl: string | null;
  decimals: number | null;
  priceUsd: number | null;
  change24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  topPoolAddress: string | null;
  topPoolName: string | null;
  topDexName: string | null;
  mintAuthorityStatus: AuthorityStatus;
  freezeAuthorityStatus: AuthorityStatus;
  matchReason: string;
}

export interface PoolLiquidityEntry {
  poolAddress: string;
  pairName: string;
  dexName: string;
  reserveUsd: number;
  volume24hUsd: number;
  priceChange24hPct: number | null;
  poolCreatedAt: string | null;
  endpoint: string;
  fetchedAtIso: string;
}

export interface FieldObservation<T> {
  value: T | null;
  rawValue: string | number | boolean | null;
  sourceTransport: SourceTransport;
  endpoint: string;
  jsonPath: string;
  fetchedAtIso: string;
  solanaSlot?: number;
  requestSummary: string;
  mcpEquivalentSnippet: string;
  errorNote?: string;
}

export interface NormalizedTokenSnapshot {
  mintAddress: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
  imageUrl: string | null;
  decimals: FieldObservation<number>;
  priceUsd: FieldObservation<number>;
  change24hPct: FieldObservation<number>;
  marketCapUsd: FieldObservation<number>;
  fdvUsd: FieldObservation<number>;
  reserveUsd: FieldObservation<number>;
  volume24hUsd: FieldObservation<number>;
  totalSupplyUi: FieldObservation<number>;
  mintAuthority: FieldObservation<string | null>;
  freezeAuthority: FieldObservation<string | null>;
  top10ConcentrationPct: FieldObservation<number>;
  topPools: PoolLiquidityEntry[];
}

export interface BriefClaim {
  claimId: string;
  category: 'VALUATION' | 'LIQUIDITY' | 'ONCHAIN_RISK' | 'MARKET_STRUCTURE';
  label: string;
  text: string;
  numericValueText: string;
  mintAddress: string;
  evidenceId: string;
}

export interface ComparisonRow {
  metricKey: string;
  metricLabel: string;
  mintAValue: string | null;
  mintBValue: string | null;
  evidenceIdA?: string;
  evidenceIdB?: string;
  refusal?: RefusalItem;
  deltaSummary: string;
}

export interface ResearchBrief {
  briefId: string;
  mode: DataMode;
  query: string;
  lockedMints: string[];
  generatedAtIso: string;
  snapshots: NormalizedTokenSnapshot[];
  claims: BriefClaim[];
  refusals: RefusalItem[];
  evidenceMap: Record<string, EvidenceSpan>;
  comparisons: ComparisonRow[];
  metrics: {
    totalNumericClaims: number;
    boundNumericClaims: number;
    evidenceCoveragePct: number;
    totalRefusals: number;
  };
  proofDigest: string;
}

export interface ParsedQuery {
  raw: string;
  explicitMints: string[];
  tickerTerms: string[];
  isComparison: boolean;
}

export type ResolutionStatus =
  | 'RESOLVED'
  | 'NEEDS_DISAMBIGUATION'
  | 'NOT_FOUND'
  | 'UPSTREAM_ERROR';

export interface ResolutionResult {
  status: ResolutionStatus;
  parsedQuery: ParsedQuery;
  candidates: TokenCandidate[];
  lockedMints: string[];
  reasonMessage: string;
  errorDetail?: {
    statusCode?: number;
    endpoint: string;
    message: string;
    retryAfterSec?: number;
  };
}

export interface WalletHoldingProof {
  walletAddress: string;
  mintAddress: string;
  uiAmount: number;
  rawAmount: string;
  decimals: number;
  usdValue: number | null;
  slot: number;
  endpoint: string;
  fetchedAtIso: string;
  refusalNote?: string;
}
