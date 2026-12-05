import { AlertTriangle, Check, Copy, ExternalLink, Lock } from 'lucide-react';
import { useState } from 'react';
import { formatCompactUsd, formatPercent, formatUsdPrice } from '../engine/briefGuard';
import { shortAddress } from '../engine/solanaAddress';
import type { TokenCandidate } from '../engine/types';

interface DisambiguationGateProps {
  query: string;
  reasonMessage: string;
  candidates: TokenCandidate[];
  isComparison: boolean;
  onLockMints: (mints: string[]) => void;
}

export function DisambiguationGate({
  query,
  reasonMessage,
  candidates,
  isComparison,
  onLockMints,
}: DisambiguationGateProps) {
  const [selectedMints, setSelectedMints] = useState<string[]>([]);
  const [copiedMint, setCopiedMint] = useState<string | null>(null);

  const toggleSelect = (mint: string) => {
    setSelectedMints((prev) => {
      if (prev.includes(mint)) return prev.filter((m) => m !== mint);
      if (prev.length >= 2) return [prev[1], mint];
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

  return (
    <section className="gate-banner warn" aria-label="Mint Disambiguation Gate">
      <div className="gate-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} color="#f59e0b" />
            <h2 className="gate-title">Disambiguation Gate — Explicit Mint Confirmation Required</h2>
          </div>
          <p className="gate-sub">
            {reasonMessage} Query: <span className="mono">{query}</span>.{' '}
            {isComparison
              ? 'Select 2 Solana mint addresses to run a verified comparison.'
              : 'Lock 1 exact mint address to generate a verified brief, or select 2 to compare.'}
          </p>
        </div>
        {selectedMints.length > 0 && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => onLockMints(selectedMints)}
          >
            <Lock size={14} />
            Lock {selectedMints.length} Selected
          </button>
        )}
      </div>

      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 40 }}>Pick</th>
              <th>Token</th>
              <th>Solana Mint Address</th>
              <th>CoinGecko Status</th>
              <th>Price USD</th>
              <th>Pool Reserve</th>
              <th>24h Volume</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((cand) => {
              const checked = selectedMints.includes(cand.mintAddress);
              return (
                <tr key={cand.mintAddress}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${cand.symbol} (${cand.mintAddress})`}
                      checked={checked}
                      onChange={() => toggleSelect(cand.mintAddress)}
                    />
                  </td>
                  <td>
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
                        <div
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            background: '#1e2732',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 10,
                            flexShrink: 0,
                          }}
                        >
                          {cand.symbol.slice(0, 2)}
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 600 }}>{cand.symbol}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{cand.name}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="mono" title={cand.mintAddress}>
                        {shortAddress(cand.mintAddress, 6, 6)}
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 6px' }}
                        onClick={() => handleCopy(cand.mintAddress)}
                        title="Copy full Solana mint address"
                      >
                        {copiedMint === cand.mintAddress ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                      <a
                        href={`https://solscan.io/token/${cand.mintAddress}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Verify on Solscan"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </td>
                  <td>
                    {cand.coingeckoCoinId ? (
                      <span className="tag mint">{cand.coingeckoCoinId}</span>
                    ) : (
                      <span className="tag warn">Unmapped Pool</span>
                    )}
                  </td>
                  <td className="mono">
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
                  <td className="mono">
                    {cand.reserveUsd !== null ? formatCompactUsd(cand.reserveUsd) : 'Null'}
                    {cand.topDexName && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{cand.topDexName}</div>
                    )}
                  </td>
                  <td className="mono">
                    {cand.volume24hUsd !== null ? formatCompactUsd(cand.volume24hUsd) : 'Null'}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={() => onLockMints([cand.mintAddress])}
                    >
                      Lock Mint
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
