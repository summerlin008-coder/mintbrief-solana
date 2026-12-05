import { AlertTriangle, Check, Copy, Eye, ExternalLink, Lock, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatCompactUsd, formatPercent, formatUsdPrice } from '../engine/briefGuard';
import { shortAddress } from '../engine/solanaAddress';
import type { AgentTraceStep, EvidenceSpan, TokenCandidate } from '../engine/types';
import { AgentTraceBar } from './AgentTraceBar';
import { TokenAvatar } from './TokenAvatar';

interface DisambiguationGateProps {
  query: string;
  reasonMessage: string;
  candidates: TokenCandidate[];
  isComparison: boolean;
  trace: AgentTraceStep[];
  selectedCandidateMint?: string | null;
  onInspectCandidate: (span: EvidenceSpan) => void;
  onLockMints: (mints: string[]) => void;
}

type SortKey = 'reserve' | 'volume' | 'turnover';

export function DisambiguationGate({
  query,
  reasonMessage,
  candidates,
  isComparison,
  trace,
  selectedCandidateMint,
  onInspectCandidate,
  onLockMints,
}: DisambiguationGateProps) {
  const [selectedMints, setSelectedMints] = useState<string[]>([]);
  const [copiedMint, setCopiedMint] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [mappedOnly, setMappedOnly] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('reserve');

  const exactCandidates = useMemo(
    () => candidates.filter((c) => c.matchType === 'EXACT_SYMBOL' || !c.matchType),
    [candidates]
  );

  // Default preview shows all EXACT_SYMBOL plus up to 3 NAME_CONTAINS / related alternatives
  // so ambiguity is unmistakably visible without flooding unrelated fuzzy tail tokens.
  const defaultPreviewMints = useMemo(() => {
    const allowed = new Set<string>(exactCandidates.map((c) => c.mintAddress));
    const related = candidates
      .filter((c) => !allowed.has(c.mintAddress) && c.matchType === 'NAME_CONTAINS')
      .slice(0, 3);
    for (const r of related) allowed.add(r.mintAddress);
    if (allowed.size === 0) {
      candidates.slice(0, 4).forEach((c) => allowed.add(c.mintAddress));
    }
    return allowed;
  }, [candidates, exactCandidates]);

  const hiddenCount = Math.max(0, candidates.length - defaultPreviewMints.size);

  const visibleCandidates = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = candidates.filter((cand) => {
      if (selectedMints.includes(cand.mintAddress)) return true;
      if (!q && !mappedOnly && !showAllMatches && !defaultPreviewMints.has(cand.mintAddress)) {
        return false;
      }
      if (mappedOnly && !cand.coingeckoCoinId) return false;
      if (q) {
        const hay = `${cand.symbol} ${cand.name} ${cand.mintAddress} ${cand.topDexName ?? ''} ${cand.coingeckoCoinId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      // Keep exact symbol rows above related/fuzzy rows when sorting by default reserve
      if (sortBy === 'reserve') {
        const aExact = a.matchType === 'EXACT_SYMBOL' ? 1 : 0;
        const bExact = b.matchType === 'EXACT_SYMBOL' ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        return (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1);
      }
      if (sortBy === 'volume') {
        return (b.volume24hUsd ?? -1) - (a.volume24hUsd ?? -1);
      }
      const ta = a.reserveUsd && a.reserveUsd > 0 && a.volume24hUsd !== null ? a.volume24hUsd / a.reserveUsd : -1;
      const tb = b.reserveUsd && b.reserveUsd > 0 && b.volume24hUsd !== null ? b.volume24hUsd / b.reserveUsd : -1;
      return tb - ta;
    });
  }, [candidates, defaultPreviewMints, filterText, mappedOnly, selectedMints, showAllMatches, sortBy]);

  const toggleSelect = (mint: string) => {
    setSelectedMints((prev) => {
      if (prev.includes(mint)) return prev.filter((m) => m !== mint);
      if (prev.length >= 2) return prev;
      return [...prev, mint];
    });
  };

  const handleCopy = async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(mint);
      setTimeout(() => setCopiedMint(null), 1600);
    } catch {
      setCopiedMint(null);
    }
  };

  const inspectRawCandidate = (cand: TokenCandidate) => {
    const idxSegment = cand.rawPoolIndex !== undefined ? String(cand.rawPoolIndex) : 'unrecorded';
    const transport = cand.searchTransport ?? 'GECKOTERMINAL_ONCHAIN_V2';
    const endpoint =
      cand.searchEndpoint ??
      `https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(query)}&network=solana`;
    const fallbackOrOriginNote =
      cand.searchFallbackNote ??
      (transport === 'DETERMINISTIC_FIXTURE'
        ? cand.pinnedOriginNote ?? 'Offline deterministic search fixture'
        : cand.searchTransport
          ? 'Pool discovery executed via CoinGecko Onchain REST (MCP search bridge not invoked)'
          : 'Candidate search metadata unavailable; REST endpoint reconstructed from query');
    const span: EvidenceSpan = {
      claimId: `cand-${cand.mintAddress}`,
      claimLabel: `Candidate Preview: ${cand.symbol} (${cand.name})`,
      mintAddress: cand.mintAddress,
      sourceTransport: transport,
      endpoint,
      jsonPath: `data[${idxSegment}].attributes.{base_token_price_usd,reserve_in_usd,volume_usd.h24} + included[token=${shortAddress(cand.mintAddress)}]`,
      rawValue: `mint=${cand.mintAddress} | match=${cand.matchType ?? 'EXACT_SYMBOL'} | cgId=${cand.coingeckoCoinId ?? 'null'} | reserve=${cand.reserveUsd ?? 'null'} | vol24h=${cand.volume24hUsd ?? 'null'}`,
      formattedValue:
        cand.reserveUsd !== null
          ? `${formatCompactUsd(cand.reserveUsd)} reserve`
          : 'Unverified pool reserve',
      fetchedAtIso: cand.searchFetchedAtIso ?? 'unrecorded',
      requestSummary: `GET ${endpoint} (Candidate preview — not locked)`,
      mcpEquivalentSnippet: `await client.onchain.search.getPools({ query: "${query}", network: "solana" })`,
      sourceToolCallId: cand.searchCallId ?? 'unrecorded-search-call',
      mcpExecutionNote: fallbackOrOriginNote,
      pinnedOriginNote: cand.pinnedOriginNote,
    };
    onInspectCandidate(span);
  };

  return (
    <section className="gate-banner warn" aria-label="Mint Disambiguation Gate">
      <div className="gate-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <AlertTriangle size={18} color="#f59e0b" />
            <h2 className="gate-title">Disambiguation Gate — Explicit Mint Confirmation Required</h2>
          </div>
          <p className="gate-sub">
            {reasonMessage} Query: <span className="mono">{query}</span>.{' '}
            {isComparison
              ? 'Select 2 Solana mint addresses to run a verified comparison.'
              : 'Preview candidate provenance or lock 1–2 exact mint addresses below.'}
          </p>
        </div>
      </div>

      {/* Run-scoped Agent Trace */}
      <AgentTraceBar steps={trace} />

      {/* Filter & Sort Controls */}
      <div className="disambig-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
          <div className="disambig-search-box">
            <Search size={13} color="#64748b" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter ticker, mint, DEX..."
              aria-label="Filter candidate tokens"
              className="disambig-filter-input"
            />
          </div>

          <button
            type="button"
            className={`preset-btn ${mappedOnly ? 'active' : ''}`}
            style={mappedOnly ? { borderColor: 'var(--accent-mint)', color: '#5eead4' } : undefined}
            onClick={() => setMappedOnly((p) => !p)}
          >
            CoinGecko Mapped Only
          </button>

          {hiddenCount > 0 && (
            <button
              type="button"
              className={`preset-btn ${showAllMatches ? 'active' : ''}`}
              style={showAllMatches ? { borderColor: 'var(--semantic-warn)', color: '#fcd34d' } : undefined}
              onClick={() => setShowAllMatches((p) => !p)}
            >
              {showAllMatches
                ? `Show default preview (${defaultPreviewMints.size})`
                : `Show ${hiddenCount} additional matches`}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <label htmlFor="disambig-sort" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Sort:
          </label>
          <select
            id="disambig-sort"
            className="disambig-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          >
            <option value="reserve">Reserve USD ↓</option>
            <option value="volume">24h Vol USD ↓</option>
            <option value="turnover">Turnover Ratio ↓</option>
          </select>
        </div>
      </div>

      {/* 2-Slot Selection Tray */}
      {selectedMints.length > 0 && (
        <div className="selection-tray">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="mono" style={{ fontSize: 12, color: '#fcd34d', fontWeight: 600 }}>
              Selected ({selectedMints.length}/2):
            </span>
            {selectedMints.map((mint, idx) => {
              const cand = candidates.find((c) => c.mintAddress === mint);
              return (
                <span key={mint} className="tag mint mono">
                  Slot {idx === 0 ? 'A' : 'B'}: {cand?.symbol ?? 'MINT'} ({shortAddress(mint, 4, 4)})
                  <button
                    type="button"
                    aria-label={`Remove ${mint}`}
                    onClick={() => toggleSelect(mint)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'inherit',
                      padding: 0,
                      display: 'inline-flex',
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
            {selectedMints.length === 2 && (
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Deselect one to replace
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '5px 10px', fontSize: 12 }}
              onClick={() => setSelectedMints([])}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn-primary"
              style={{ padding: '6px 12px', fontSize: 12 }}
              onClick={() => onLockMints(selectedMints)}
            >
              <Lock size={13} />
              {selectedMints.length === 2 ? 'Compare 2 Selected' : 'Lock Selected Mint'}
            </button>
          </div>
        </div>
      )}

      <div className="table-scroll">
        <table className="data-table disambig-table">
          <thead>
            <tr>
              <th style={{ width: 32 }}>Pick</th>
              <th>Token</th>
              <th>Solana Mint</th>
              <th>Match &amp; Signals</th>
              <th>Price USD</th>
              <th>Reserve / 24h Vol</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleCandidates.map((cand) => {
              const checked = selectedMints.includes(cand.mintAddress);
              const disabled = !checked && selectedMints.length >= 2;
              const turnover =
                cand.reserveUsd && cand.reserveUsd > 0 && cand.volume24hUsd !== null
                  ? cand.volume24hUsd / cand.reserveUsd
                  : null;
              const isFocused = selectedCandidateMint === `cand-${cand.mintAddress}`;

              return (
                <tr
                  key={cand.mintAddress}
                  style={isFocused ? { backgroundColor: 'rgba(20, 184, 166, 0.08)' } : undefined}
                >
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${cand.symbol} (${cand.mintAddress})`}
                      checked={checked}
                      disabled={disabled}
                      title={disabled ? '2/2 selected — deselect one to replace' : 'Select for lock/compare'}
                      onChange={() => toggleSelect(cand.mintAddress)}
                    />
                  </td>
                  <td style={{ maxWidth: 140 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <TokenAvatar symbol={cand.symbol} imageUrl={cand.imageUrl} size={22} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 12.5 }}>{cand.symbol}</div>
                        <div className="clamp-1-line" title={cand.name}>
                          {cand.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span className="mono" style={{ fontSize: 11.5 }} title={cand.mintAddress}>
                        {shortAddress(cand.mintAddress, 4, 4)}
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 4px' }}
                        onClick={() => handleCopy(cand.mintAddress)}
                        title="Copy full Solana mint address"
                      >
                        {copiedMint === cand.mintAddress ? <Check size={10} /> : <Copy size={10} />}
                      </button>
                      <a
                        href={`https://solscan.io/token/${cand.mintAddress}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Verify on Solscan"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ExternalLink size={10} />
                      </a>
                    </div>
                  </td>
                  <td style={{ maxWidth: 145 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                      {cand.matchType === 'EXACT_SYMBOL' ? (
                        <span className="tag mint" style={{ fontSize: 10 }}>Exact Symbol</span>
                      ) : cand.matchType === 'NAME_CONTAINS' ? (
                        <span className="tag" style={{ fontSize: 10 }}>Name Match</span>
                      ) : (
                        <span className="tag" style={{ fontSize: 10 }}>Fuzzy Match</span>
                      )}
                      {cand.coingeckoCoinId ? (
                        <span className="tag mint slug-truncate" style={{ fontSize: 10, maxWidth: 105 }} title={cand.coingeckoCoinId}>
                          {cand.coingeckoCoinId}
                        </span>
                      ) : (
                        <span className="tag warn" style={{ fontSize: 10 }}>Unmapped Pool</span>
                      )}
                      {turnover !== null && turnover >= 3 && (
                        <span
                          className="tag warn mono"
                          style={{ fontSize: 10 }}
                          title="24h Volume / Pool Reserve exceeds 3x; inspect before sizing"
                        >
                          {turnover.toFixed(1)}x Vol/Res
                        </span>
                      )}
                      {cand.reserveUsd !== null && cand.reserveUsd < 50_000 && (
                        <span className="tag danger mono" style={{ fontSize: 10 }}>Thin &lt;$50K</span>
                      )}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11.5 }}>
                    {cand.priceUsd !== null ? (
                      <div>
                        <div>{formatUsdPrice(cand.priceUsd)}</div>
                        {cand.change24hPct !== null && (
                          <div
                            className={cand.change24hPct >= 0 ? 'positive' : 'negative'}
                            style={{ fontSize: 10.5 }}
                          >
                            {formatPercent(cand.change24hPct)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="tag danger">Null</span>
                    )}
                  </td>
                  <td className="mono" style={{ fontSize: 11.5 }}>
                    <div>{cand.reserveUsd !== null ? formatCompactUsd(cand.reserveUsd) : 'Null'}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Vol {cand.volume24hUsd !== null ? formatCompactUsd(cand.volume24hUsd) : 'Null'}
                      {cand.topDexName ? ` (${cand.topDexName})` : ''}
                    </div>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '4px 6px', fontSize: 11 }}
                        onClick={() => inspectRawCandidate(cand)}
                        title="Preview search payload in Provenance Inspector without locking"
                      >
                        <Eye size={12} />
                        Preview
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '4px 8px', fontSize: 11.5 }}
                        onClick={() => onLockMints([cand.mintAddress])}
                      >
                        Lock
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {visibleCandidates.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 18 }}>
                  No candidates match the active filter. Clear filter or show additional matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
