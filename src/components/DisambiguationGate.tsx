import { AlertTriangle, Check, Copy, Eye, ExternalLink, Lock, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatCompactUsd, formatPercent, formatUsdPrice } from '../engine/briefGuard';
import { shortAddress } from '../engine/solanaAddress';
import type { AgentTraceStep, EvidenceSpan, TokenCandidate } from '../engine/types';
import { AgentTraceBar } from './AgentTraceBar';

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
  const [showFuzzy, setShowFuzzy] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('reserve');

  const exactCount = useMemo(
    () => candidates.filter((c) => c.matchType !== 'FUZZY_MATCH').length,
    [candidates]
  );
  const fuzzyCount = candidates.length - exactCount;

  const visibleCandidates = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = candidates.filter((cand) => {
      if (selectedMints.includes(cand.mintAddress)) return true; // keep selected visible
      if (!showFuzzy && exactCount > 0 && cand.matchType === 'FUZZY_MATCH') return false;
      if (mappedOnly && !cand.coingeckoCoinId) return false;
      if (q) {
        const hay = `${cand.symbol} ${cand.name} ${cand.mintAddress} ${cand.topDexName ?? ''} ${cand.coingeckoCoinId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'volume') {
        const va = a.volume24hUsd ?? -1;
        const vb = b.volume24hUsd ?? -1;
        return vb - va;
      }
      if (sortBy === 'turnover') {
        const ta = a.reserveUsd && a.reserveUsd > 0 && a.volume24hUsd !== null ? a.volume24hUsd / a.reserveUsd : -1;
        const tb = b.reserveUsd && b.reserveUsd > 0 && b.volume24hUsd !== null ? b.volume24hUsd / b.reserveUsd : -1;
        return tb - ta;
      }
      return (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1);
    });
  }, [candidates, exactCount, filterText, mappedOnly, selectedMints, showFuzzy, sortBy]);

  const toggleSelect = (mint: string) => {
    setSelectedMints((prev) => {
      if (prev.includes(mint)) return prev.filter((m) => m !== mint);
      if (prev.length >= 2) return prev; // prevent silently dropping Slot 1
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
    const idx = cand.rawPoolIndex ?? 0;
    const span: EvidenceSpan = {
      claimId: `cand-${cand.mintAddress}`,
      claimLabel: `Candidate Preview: ${cand.symbol} (${cand.name})`,
      mintAddress: cand.mintAddress,
      sourceTransport: 'GECKOTERMINAL_ONCHAIN_V2',
      endpoint:
        cand.searchEndpoint ||
        `https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(query)}&network=solana`,
      jsonPath: `data[${idx}].attributes.{base_token_price_usd,reserve_in_usd,volume_usd.h24} + included[token=${shortAddress(cand.mintAddress)}]`,
      rawValue: `mint=${cand.mintAddress} | cgId=${cand.coingeckoCoinId ?? 'null'} | reserve=${cand.reserveUsd ?? 'null'} | vol24h=${cand.volume24hUsd ?? 'null'}`,
      formattedValue:
        cand.reserveUsd !== null
          ? `${formatCompactUsd(cand.reserveUsd)} reserve`
          : 'Unverified pool reserve',
      fetchedAtIso: cand.searchFetchedAtIso || new Date().toISOString(),
      requestSummary: `GET /search/pools?query=${query}&network=solana (Candidate preview — not locked)`,
      mcpEquivalentSnippet: `await client.onchain.search.getPools({ query: "${query}", network: "solana" })`,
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
              : 'Inspect candidate provenance or lock 1–2 exact mint addresses below.'}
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

          {fuzzyCount > 0 && exactCount > 0 && (
            <button
              type="button"
              className={`preset-btn ${showFuzzy ? 'active' : ''}`}
              style={showFuzzy ? { borderColor: 'var(--semantic-warn)', color: '#fcd34d' } : undefined}
              onClick={() => setShowFuzzy((p) => !p)}
            >
              {showFuzzy ? `Hide fuzzy matches (${fuzzyCount})` : `Show fuzzy matches (${fuzzyCount})`}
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
              <th>CoinGecko & Signals</th>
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
                  <td style={{ maxWidth: 165 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {cand.imageUrl ? (
                        <img
                          src={cand.imageUrl}
                          alt={cand.symbol}
                          width={22}
                          height={22}
                          style={{ borderRadius: '50%', flexShrink: 0 }}
                        />
                      ) : (
                        <div className="token-fallback-avatar">{cand.symbol.slice(0, 2)}</div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{cand.symbol}</div>
                        <div className="clamp-1-line" title={cand.name}>
                          {cand.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className="mono" style={{ fontSize: 12 }} title={cand.mintAddress}>
                        {shortAddress(cand.mintAddress, 4, 4)}
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 5px' }}
                        onClick={() => handleCopy(cand.mintAddress)}
                        title="Copy full Solana mint address"
                      >
                        {copiedMint === cand.mintAddress ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                      <a
                        href={`https://solscan.io/token/${cand.mintAddress}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Verify on Solscan"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {cand.coingeckoCoinId ? (
                        <span className="tag mint slug-truncate" title={cand.coingeckoCoinId}>
                          {cand.coingeckoCoinId}
                        </span>
                      ) : (
                        <span className="tag warn">Unmapped Pool</span>
                      )}
                      {cand.matchType === 'FUZZY_MATCH' && (
                        <span className="tag" title="Fuzzy pool name match — verify ticker">
                          Fuzzy
                        </span>
                      )}
                      {turnover !== null && turnover >= 3 && (
                        <span
                          className="tag warn mono"
                          title="24h Volume / Pool Reserve exceeds 3x; inspect before sizing"
                        >
                          {turnover.toFixed(1)}x Vol/Res
                        </span>
                      )}
                      {cand.reserveUsd !== null && cand.reserveUsd < 50_000 && (
                        <span className="tag danger mono">Thin &lt;$50K</span>
                      )}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {cand.priceUsd !== null ? (
                      <div>
                        <div>{formatUsdPrice(cand.priceUsd)}</div>
                        {cand.change24hPct !== null && (
                          <div
                            className={cand.change24hPct >= 0 ? 'positive' : 'negative'}
                            style={{ fontSize: 11 }}
                          >
                            {formatPercent(cand.change24hPct)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="tag danger">Null</span>
                    )}
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    <div>{cand.reserveUsd !== null ? formatCompactUsd(cand.reserveUsd) : 'Null'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Vol {cand.volume24hUsd !== null ? formatCompactUsd(cand.volume24hUsd) : 'Null'}
                      {cand.topDexName ? ` (${cand.topDexName})` : ''}
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 8px', fontSize: 11 }}
                        onClick={() => inspectRawCandidate(cand)}
                        title="Preview search payload in Provenance Inspector without locking"
                      >
                        <Eye size={12} />
                        Preview
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => onLockMints([cand.mintAddress])}
                      >
                        Lock Mint
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {visibleCandidates.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 18 }}>
                  No candidates match the active filter. Clear filter or show fuzzy matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
