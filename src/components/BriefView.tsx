import {
  AlertOctagon,
  BarChart3,
  CheckCircle2,
  Copy,
  ExternalLink,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  createAsyncEpochGuard,
  formatCompactUsd,
  formatPercent,
  formatTokenSupply,
  formatUsdPrice,
  getAuthorityStates,
  isLiveWalletCheckAllowed,
  runGuardedWalletConnect,
} from '../engine/briefGuard';
import { shortAddress } from '../engine/solanaAddress';
import type { DerivedInsight, EvidenceSpan, ResearchBrief, WalletHoldingProof } from '../engine/types';
import { type ApiSettings, fetchSolanaWalletHolding } from '../services/coingeckoLive';
import { AgentTraceBar } from './AgentTraceBar';
import { PoolDepthChart } from './PoolDepthChart';
import { TokenAvatar } from './TokenAvatar';

interface BriefViewProps {
  brief: ResearchBrief;
  selectedEvidenceId: string | null;
  settings: ApiSettings;
  replayCaseTitle?: string | null;
  onExitReplay?: () => void;
  onSelectEvidence: (span: EvidenceSpan) => void;
  onUnlockMint: () => void;
}

export function BriefView({
  brief,
  selectedEvidenceId,
  settings,
  replayCaseTitle,
  onExitReplay,
  onSelectEvidence,
  onUnlockMint,
}: BriefViewProps) {
  const [walletInput, setWalletInput] = useState('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletProof, setWalletProof] = useState<WalletHoldingProof | null>(null);
  const [copiedMint, setCopiedMint] = useState<string | null>(null);

  const isComparison = brief.snapshots.length === 2;
  const isOfflineMode = !isLiveWalletCheckAllowed(brief.mode);
  const walletEpochRef = useRef(createAsyncEpochGuard());
  const latestModeRef = useRef(brief.mode);
  const mountedRef = useRef(true);
  latestModeRef.current = brief.mode;

  useEffect(() => {
    mountedRef.current = true;
    walletEpochRef.current.invalidate();
    setWalletLoading(false);
    setWalletError(null);
    setWalletProof(null);
    return () => {
      mountedRef.current = false;
      walletEpochRef.current.invalidate();
    };
  }, [brief.briefId, brief.mode]);

  const pickClaimEvidence = (claimId: string) => {
    const span = brief.evidenceMap[claimId];
    if (span) onSelectEvidence(span);
  };

  const handleInspectInsight = (insight: DerivedInsight) => {
    if (insight.evidenceId && brief.evidenceMap[insight.evidenceId]) {
      onSelectEvidence(brief.evidenceMap[insight.evidenceId]);
      return;
    }
    onSelectEvidence({
      claimId: insight.insightId,
      claimLabel: `${insight.title} (Refused)`,
      mintAddress: insight.mintAddress,
      sourceTransport: 'DERIVED_ENGINE',
      endpoint: `deterministic://deriveInsights/${insight.formulaExpression}`,
      jsonPath: insight.formulaExpression,
      rawValue: `status=REFUSED | reason=${insight.verdictText}`,
      formattedValue: 'Refused',
      fetchedAtIso: brief.generatedAtIso,
      requestSummary: `DERIVED INSIGHT REFUSAL: ${insight.formulaExpression}`,
      mcpEquivalentSnippet: insight.guardrailNote,
      formulaExpression: insight.formulaExpression,
      guardrailNote: insight.guardrailNote,
      inputEvidenceIds: insight.inputEvidenceIds,
    });
  };

  const handleCopyMint = async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(mint);
      setTimeout(() => setCopiedMint(null), 1500);
    } catch {
      setCopiedMint(null);
    }
  };

  const executeWalletRpc = async (address: string, targetMint: string, isStale: () => boolean) => {
    const canCommit = () =>
      mountedRef.current && !isStale() && isLiveWalletCheckAllowed(latestModeRef.current);
    if (!canCommit()) return;
    setWalletLoading(true);
    setWalletError(null);
    try {
      const proof = await fetchSolanaWalletHolding(
        address,
        targetMint,
        brief.snapshots[0].priceUsd.value,
        settings
      );
      if (!canCommit()) return;
      setWalletProof(proof);
    } catch (err) {
      if (!canCommit()) return;
      setWalletProof(null);
      setWalletError(err instanceof Error ? err.message : 'Wallet RPC verification failed');
    } finally {
      if (mountedRef.current && !isStale()) setWalletLoading(false);
    }
  };

  const handleCheckWallet = async (targetWallet?: string) => {
    if (!isLiveWalletCheckAllowed(latestModeRef.current)) return;
    const targetMint = brief.snapshots[0]?.mintAddress;
    if (!targetMint) return;
    const isStale = walletEpochRef.current.nextEpoch();
    const address = (targetWallet ?? walletInput).trim();
    await executeWalletRpc(address, targetMint, isStale);
  };

  const handleConnectBrowserWallet = async () => {
    if (!isLiveWalletCheckAllowed(latestModeRef.current)) return;
    const targetMint = brief.snapshots[0]?.mintAddress;
    if (!targetMint) return;
    const win = window as unknown as {
      solana?: { connect?: () => Promise<{ publicKey?: { toString: () => string } }> };
    };
    if (!win.solana?.connect) {
      setWalletError(
        'No browser wallet extension detected. Paste any Solana address above to verify SPL holdings via live Mainnet RPC.'
      );
      return;
    }
    const expectedEpoch = walletEpochRef.current.currentEpoch() + 1;
    try {
      const outcome = await runGuardedWalletConnect({
        guard: walletEpochRef.current,
        getCurrentMode: () => latestModeRef.current,
        connectWallet: async () => {
          const res = await win.solana!.connect!();
          return res?.publicKey?.toString() ?? null;
        },
        onValidPubkey: (pk) => {
          if (mountedRef.current) setWalletInput(pk);
        },
        fetchWalletHolding: async (pubkey, isStale) => {
          await executeWalletRpc(pubkey, targetMint, isStale);
        },
      });
      if (outcome === 'ABORTED_STALE_OR_OFFLINE') return;
    } catch (err) {
      if (
        !mountedRef.current ||
        walletEpochRef.current.currentEpoch() !== expectedEpoch ||
        !isLiveWalletCheckAllowed(latestModeRef.current)
      ) {
        return;
      }
      setWalletError(err instanceof Error ? err.message : 'Wallet connection declined');
    }
  };

  const leadComparisonInsight = isComparison
    ? brief.insights.find((i) => i.formulaId === 'PAIRWISE_DEPTH_VERDICT')
    : undefined;

  const nonPairwiseInsights = brief.insights.filter(
    (i) => i.formulaId !== 'PAIRWISE_DEPTH_VERDICT'
  );

  const insightsSection = nonPairwiseInsights.length > 0 && (
    <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChart3 size={16} color="#14b8a6" />
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
            Deterministic Analytical Insights ({brief.metrics.boundDerivedInsights}/{brief.metrics.totalDerivedInsights} bound)
          </h3>
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
          Click any insight to inspect its formula &amp; operand JSONPaths
        </span>
      </div>

      <div className="insights-grid">
        {nonPairwiseInsights.map((ins) => {
          const isSelected = selectedEvidenceId === ins.insightId;
          return (
            <button
              key={ins.insightId}
              type="button"
              className={`insight-card ${ins.status.toLowerCase()} ${isSelected ? 'active' : ''}`}
              onClick={() => handleInspectInsight(ins)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {brief.snapshots.length > 1 ? `${ins.symbol} · ` : ''}
                  {ins.title}
                </span>
                <span
                  className={`tag mono ${
                    ins.status === 'VERIFIED' ? 'mint' : ins.status === 'CAUTION' ? 'warn' : 'danger'
                  }`}
                >
                  {ins.status}
                </span>
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  color:
                    ins.status === 'REFUSED'
                      ? '#fca5a5'
                      : ins.status === 'CAUTION'
                        ? '#fcd34d'
                        : '#5eead4',
                }}
              >
                {ins.formattedValue}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.38 }}>
                {ins.verdictText}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {ins.guardrailNote}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Replay Banner if viewing deterministic Eval Case */}
      {replayCaseTitle && (
        <div
          className="gate-banner verified"
          style={{
            borderColor: 'rgba(20, 184, 166, 0.5)',
            backgroundColor: 'rgba(20, 184, 166, 0.06)',
            padding: '10px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12 }}>
              <span className="tag mint mono" style={{ marginRight: 8 }}>EVAL REPLAY</span>
              <strong>{replayCaseTitle}</strong>
            </div>
            {onExitReplay && (
              <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onExitReplay}>
                Exit Replay
              </button>
            )}
          </div>
        </div>
      )}

      {/* Verified Header Strip */}
      <div className="gate-banner verified">
        <div className="gate-header" style={{ flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <CheckCircle2 size={18} color="#14b8a6" />
              <h2 className="gate-title">
                Verified Brief —{' '}
                {brief.snapshots.map((s) => `${s.symbol} (${shortAddress(s.mintAddress)})`).join(' vs ')}
              </h2>
              <span className={`tag ${brief.mode === 'LIVE_API' ? 'mint' : 'warn'}`}>
                {brief.mode === 'LIVE_API'
                  ? 'LIVE COINGECKO + SOLANA RPC'
                  : brief.mode === 'EVAL_REPLAY'
                    ? 'DETERMINISTIC EVAL REPLAY'
                    : 'DETERMINISTIC SANDBOX'}
              </span>
            </div>
            <p className="gate-sub">
              Base claims:{' '}
              <strong className="mono">
                {brief.metrics.boundNumericClaims}/{brief.metrics.totalNumericClaims}
              </strong>{' '}
              ({brief.metrics.evidenceCoveragePct}%). Derived insights:{' '}
              <strong className="mono">
                {brief.metrics.boundDerivedInsights}/{brief.metrics.totalDerivedInsights}
              </strong>
              . Refusals enforced: <strong className="mono">{brief.metrics.totalRefusals}</strong>.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={onUnlockMint}>
            Change / Reset
          </button>
        </div>
        <AgentTraceBar steps={brief.trace} />
      </div>

      {/* Compare-First Focal Hierarchy: Both Mints + Pairwise Matrix above the fold at 1280x800 */}
      {isComparison && brief.comparisons.length > 0 && (
        <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
              Verified Pairwise Comparison ({brief.snapshots[0].symbol} vs {brief.snapshots[1].symbol})
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {brief.snapshots.map((s) => {
                const auth = getAuthorityStates(s);
                return (
                  <span
                    key={s.mintAddress}
                    className={`tag mono ${auth.mint === 'REVOKED' ? 'mint' : auth.mint === 'ACTIVE' ? 'danger' : 'warn'}`}
                    style={{ fontSize: 11 }}
                  >
                    {s.symbol}: {shortAddress(s.mintAddress, 4, 4)} ·{' '}
                    {auth.mint === 'REVOKED'
                      ? 'Mint Revoked'
                      : auth.mint === 'ACTIVE'
                        ? 'Mint Active'
                        : 'Mint Unverified'}
                  </span>
                );
              })}
            </div>
          </div>

          {leadComparisonInsight && (
            <button
              type="button"
              className={`insight-lead-bar ${selectedEvidenceId === leadComparisonInsight.insightId ? 'active' : ''}`}
              onClick={() => handleInspectInsight(leadComparisonInsight)}
            >
              <div>
                <div style={{ fontSize: 11, color: '#5eead4', fontWeight: 600 }}>
                  {leadComparisonInsight.title} · {leadComparisonInsight.formattedValue}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-primary)', marginTop: 2 }}>
                  {leadComparisonInsight.verdictText}
                </div>
              </div>
              <span className="evidence-chip">Formula Proof</span>
            </button>
          )}

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>{brief.snapshots[0].symbol}</th>
                  <th>{brief.snapshots[1].symbol}</th>
                  <th>Comparison Verdict</th>
                </tr>
              </thead>
              <tbody>
                {brief.comparisons.map((row) => (
                  <tr key={row.metricKey}>
                    <td>{row.metricLabel}</td>
                    <td className="mono">
                      {row.mintAValue && row.evidenceIdA ? (
                        <button
                          type="button"
                          className="evidence-chip"
                          onClick={() => pickClaimEvidence(row.evidenceIdA!)}
                        >
                          {row.mintAValue}
                        </button>
                      ) : (
                        <span className="tag danger">Refused (Null)</span>
                      )}
                    </td>
                    <td className="mono">
                      {row.mintBValue && row.evidenceIdB ? (
                        <button
                          type="button"
                          className="evidence-chip"
                          onClick={() => pickClaimEvidence(row.evidenceIdB!)}
                        >
                          {row.mintBValue}
                        </button>
                      ) : (
                        <span className="tag danger">Refused (Null)</span>
                      )}
                    </td>
                    <td>
                      {row.refusal ? (
                        <span className="tag danger">{row.deltaSummary}</span>
                      ) : (
                        <span className="mono">{row.deltaSummary}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Single-Token First-Viewport Layout: Metrics + Analytical Insights BEFORE Pool Chart */}
      {!isComparison && brief.snapshots[0] && (() => {
        const snap = brief.snapshots[0];
        const auth = getAuthorityStates(snap);
        const priceId = `claim-${snap.mintAddress}-priceUsd`;
        const changeId = `claim-${snap.mintAddress}-change24hPct`;
        const mcapId = `claim-${snap.mintAddress}-marketCapUsd`;
        const fdvId = `claim-${snap.mintAddress}-fdvUsd`;
        const resId = `claim-${snap.mintAddress}-reserveUsd`;
        const volId = `claim-${snap.mintAddress}-volume24hUsd`;
        const supplyId = `claim-${snap.mintAddress}-supplyUi`;
        const mintAuthId = `claim-${snap.mintAddress}-mintAuthority`;
        const freezeAuthId = `claim-${snap.mintAddress}-freezeAuthority`;

        return (
          <>
            <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <TokenCardHeader
                snap={snap}
                auth={auth}
                copiedMint={copiedMint}
                onCopyMint={handleCopyMint}
                onPickClaim={pickClaimEvidence}
                mintAuthId={mintAuthId}
                freezeAuthId={freezeAuthId}
                supplyId={supplyId}
              />
              <TokenMetricsGrid
                snap={snap}
                selectedEvidenceId={selectedEvidenceId}
                onPickClaim={pickClaimEvidence}
                priceId={priceId}
                changeId={changeId}
                mcapId={mcapId}
                fdvId={fdvId}
                resId={resId}
                volId={volId}
              />
            </div>

            {insightsSection}

            <PoolDepthChart
              symbol={snap.symbol}
              mintAddress={snap.mintAddress}
              pools={snap.topPools}
              selectedEvidenceId={selectedEvidenceId}
              onInspectPoolEvidence={onSelectEvidence}
            />
          </>
        );
      })()}

      {/* Compare Mode: Analytical Insights + Per-Token Cards & Charts */}
      {isComparison && (
        <>
          {insightsSection}
          {brief.snapshots.map((snap) => {
            const auth = getAuthorityStates(snap);
            const priceId = `claim-${snap.mintAddress}-priceUsd`;
            const changeId = `claim-${snap.mintAddress}-change24hPct`;
            const mcapId = `claim-${snap.mintAddress}-marketCapUsd`;
            const fdvId = `claim-${snap.mintAddress}-fdvUsd`;
            const resId = `claim-${snap.mintAddress}-reserveUsd`;
            const volId = `claim-${snap.mintAddress}-volume24hUsd`;
            const supplyId = `claim-${snap.mintAddress}-supplyUi`;
            const mintAuthId = `claim-${snap.mintAddress}-mintAuthority`;
            const freezeAuthId = `claim-${snap.mintAddress}-freezeAuthority`;

            return (
              <div
                key={snap.mintAddress}
                className="surface-panel"
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
              >
                <TokenCardHeader
                  snap={snap}
                  auth={auth}
                  copiedMint={copiedMint}
                  onCopyMint={handleCopyMint}
                  onPickClaim={pickClaimEvidence}
                  mintAuthId={mintAuthId}
                  freezeAuthId={freezeAuthId}
                  supplyId={supplyId}
                />
                <TokenMetricsGrid
                  snap={snap}
                  selectedEvidenceId={selectedEvidenceId}
                  onPickClaim={pickClaimEvidence}
                  priceId={priceId}
                  changeId={changeId}
                  mcapId={mcapId}
                  fdvId={fdvId}
                  resId={resId}
                  volId={volId}
                />
                <PoolDepthChart
                  symbol={snap.symbol}
                  mintAddress={snap.mintAddress}
                  pools={snap.topPools}
                  selectedEvidenceId={selectedEvidenceId}
                  onInspectPoolEvidence={onSelectEvidence}
                />
              </div>
            );
          })}
        </>
      )}

      {/* Claim-by-Claim Audited Synthesis & Refusals */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
            Audited Claims &amp; Evidence Bindings ({brief.claims.length})
          </h3>
          <span className="tag mint mono">
            {brief.metrics.evidenceCoveragePct}% Evidence Coverage
          </span>
        </div>

        <div className="claim-list">
          {brief.claims.map((claim) => (
            <div
              key={claim.claimId}
              className={`claim-row ${selectedEvidenceId === claim.evidenceId ? 'active' : ''}`}
            >
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>
                  {claim.label}
                </div>
                <p className="claim-text">{claim.text}</p>
              </div>
              <button
                type="button"
                className="evidence-chip"
                onClick={() => pickClaimEvidence(claim.evidenceId)}
                title="Inspect source proof"
              >
                {claim.numericValueText}
              </button>
            </div>
          ))}
        </div>

        {brief.refusals.length > 0 && (
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertOctagon size={15} color="#ef4444" />
              <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#fca5a5' }}>
                Explicit Missing-Data Refusals ({brief.refusals.length})
              </h4>
            </div>
            {brief.refusals.map((refusal) => (
              <div key={refusal.refusalId} className="refusal-row">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span className="refusal-code">{refusal.reasonCode}</span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {refusal.claimLabel}
                  </span>
                </div>
                <div style={{ fontSize: 13 }}>{refusal.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Solana Wallet SPL Holdings Verification (explicitly disabled during offline Eval Replay) */}
      {brief.snapshots[0] && (
        <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wallet size={16} color="#14b8a6" />
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
                Solana On-Chain Wallet SPL Balance Check ({brief.snapshots[0].symbol})
              </h3>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={isOfflineMode}
              onClick={handleConnectBrowserWallet}
            >
              Connect Phantom / Solflare
            </button>
          </div>
          {isOfflineMode ? (
            <div className="well-panel" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Live wallet RPC balance verification is disabled in offline mode (
              {brief.mode === 'EVAL_REPLAY' ? 'Eval Replay' : 'Sandbox Fixture'}) to prevent mixing
              live wallet holdings with pinned fixture prices.
            </div>
          ) : (
            <>
              <div className="query-form">
                <input
                  type="text"
                  className="query-input"
                  value={walletInput}
                  onChange={(e) => setWalletInput(e.target.value)}
                  placeholder="Paste any Solana wallet address to verify SPL holdings..."
                  aria-label="Solana wallet address for SPL balance verification"
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={walletLoading}
                  onClick={() => handleCheckWallet()}
                >
                  <Search size={14} />
                  {walletLoading ? 'Checking RPC...' : 'Verify Holdings'}
                </button>
              </div>
              {walletError && (
                <div className="refusal-row" style={{ fontSize: 12 }}>
                  {walletError}
                </div>
              )}
              {walletProof && (
                <div className="well-panel" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
                  <div>
                    <div className="kv-label">Verified Balance</div>
                    <div className="mono" style={{ fontSize: 15, fontWeight: 600 }}>
                      {walletProof.uiAmount.toLocaleString('en-US', { maximumFractionDigits: 4 })}{' '}
                      {brief.snapshots[0].symbol}
                    </div>
                  </div>
                  <div>
                    <div className="kv-label">Raw Atomic Sum</div>
                    <div className="mono" style={{ fontSize: 13 }}>{walletProof.rawAmount}</div>
                  </div>
                  <div>
                    <div className="kv-label">Spot Valuation</div>
                    <div className="mono" style={{ fontSize: 15, fontWeight: 600 }}>
                      {walletProof.usdValue !== null
                        ? formatCompactUsd(walletProof.usdValue)
                        : 'Refused (Null Spot Price)'}
                    </div>
                  </div>
                  <div>
                    <div className="kv-label">Solana Mainnet Slot</div>
                    <div className="mono" style={{ fontSize: 13, color: '#5eead4' }}>
                      #{walletProof.slot.toLocaleString('en-US')}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TokenCardHeader({
  snap,
  auth,
  copiedMint,
  onCopyMint,
  onPickClaim,
  mintAuthId,
  freezeAuthId,
  supplyId,
}: {
  snap: ResearchBrief['snapshots'][number];
  auth: ReturnType<typeof getAuthorityStates>;
  copiedMint: string | null;
  onCopyMint: (m: string) => void;
  onPickClaim: (id: string) => void;
  mintAuthId: string;
  freezeAuthId: string;
  supplyId: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <TokenAvatar symbol={snap.symbol} imageUrl={snap.imageUrl} size={32} />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>
              {snap.name} ({snap.symbol})
            </span>
            {snap.coingeckoCoinId ? (
              <span className="tag mint">CoinGecko ID: {snap.coingeckoCoinId}</span>
            ) : (
              <span className="tag warn">Unmapped on CoinGecko Main</span>
            )}
          </div>
          <div
            className="mint-address-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
              fontSize: 12,
              color: 'var(--text-secondary)',
              marginTop: 2,
            }}
          >
            <span className="mono mint-full-addr" title={snap.mintAddress}>
              {snap.mintAddress}
            </span>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '2px 6px' }}
              onClick={() => onCopyMint(snap.mintAddress)}
              title="Copy mint address"
            >
              {copiedMint === snap.mintAddress ? (
                <span style={{ fontSize: 11, color: '#5eead4' }}>Copied</span>
              ) : (
                <Copy size={11} />
              )}
            </button>
            <a
              href={`https://solscan.io/token/${snap.mintAddress}`}
              target="_blank"
              rel="noreferrer"
            >
              Solscan <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
            </a>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button
          type="button"
          className={`tag ${auth.mint === 'REVOKED' ? 'mint' : auth.mint === 'ACTIVE' ? 'danger' : 'warn'}`}
          onClick={() => onPickClaim(mintAuthId)}
        >
          {auth.mint === 'REVOKED' ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
          Mint Auth: {auth.mint === 'REVOKED' ? 'Revoked' : auth.mint === 'ACTIVE' ? 'Active' : 'Unknown'}
        </button>
        <button
          type="button"
          className={`tag ${auth.freeze === 'REVOKED' ? 'mint' : auth.freeze === 'ACTIVE' ? 'danger' : 'warn'}`}
          onClick={() => onPickClaim(freezeAuthId)}
        >
          {auth.freeze === 'REVOKED' ? <ShieldCheck size={12} /> : <ShieldAlert size={12} />}
          Freeze Auth: {auth.freeze === 'REVOKED' ? 'Revoked' : auth.freeze === 'ACTIVE' ? 'Active' : 'Unknown'}
        </button>
        {snap.totalSupplyUi.value !== null && (
          <button
            type="button"
            className="tag mono"
            onClick={() => onPickClaim(supplyId)}
          >
            Supply: {formatTokenSupply(snap.totalSupplyUi.value)}
          </button>
        )}
      </div>
    </div>
  );
}

function TokenMetricsGrid({
  snap,
  selectedEvidenceId,
  onPickClaim,
  priceId,
  changeId,
  mcapId,
  fdvId,
  resId,
  volId,
}: {
  snap: ResearchBrief['snapshots'][number];
  selectedEvidenceId: string | null;
  onPickClaim: (id: string) => void;
  priceId: string;
  changeId: string;
  mcapId: string;
  fdvId: string;
  resId: string;
  volId: string;
}) {
  return (
    <div className="metrics-grid">
      <button
        type="button"
        className={`metric-cell ${snap.priceUsd.value !== null ? 'clickable' : 'refused'} ${
          selectedEvidenceId === priceId || selectedEvidenceId === changeId ? 'active' : ''
        }`}
        onClick={() => onPickClaim(priceId)}
        disabled={snap.priceUsd.value === null}
      >
        <span className="metric-label">
          <span>Spot Price USD</span>
          {snap.change24hPct.value !== null && (
            <span
              className={`mono ${snap.change24hPct.value >= 0 ? 'positive' : 'negative'}`}
              onClick={(e) => {
                e.stopPropagation();
                onPickClaim(changeId);
              }}
            >
              {formatPercent(snap.change24hPct.value)}
            </span>
          )}
        </span>
        <span className="metric-value">
          {snap.priceUsd.value !== null ? formatUsdPrice(snap.priceUsd.value) : 'Refused (Null)'}
        </span>
        <span className="metric-foot">
          <span>{snap.priceUsd.value !== null ? snap.priceUsd.sourceTransport : 'Missing price feed'}</span>
        </span>
      </button>

      <button
        type="button"
        className={`metric-cell ${snap.marketCapUsd.value !== null ? 'clickable' : 'refused'} ${
          selectedEvidenceId === mcapId || selectedEvidenceId === fdvId ? 'active' : ''
        }`}
        onClick={() =>
          snap.marketCapUsd.value !== null
            ? onPickClaim(mcapId)
            : snap.fdvUsd.value !== null
              ? onPickClaim(fdvId)
              : undefined
        }
      >
        <span className="metric-label">
          <span>Circulating Market Cap</span>
        </span>
        <span className="metric-value">
          {snap.marketCapUsd.value !== null
            ? formatCompactUsd(snap.marketCapUsd.value)
            : 'Refused (Null)'}
        </span>
        <span className="metric-foot">
          {snap.fdvUsd.value !== null ? (
            <span className="mono">FDV: {formatCompactUsd(snap.fdvUsd.value)}</span>
          ) : (
            <span>FDV also null</span>
          )}
        </span>
      </button>

      <button
        type="button"
        className={`metric-cell ${snap.reserveUsd.value !== null ? 'clickable' : 'refused'} ${
          selectedEvidenceId === resId ? 'active' : ''
        }`}
        onClick={() => onPickClaim(resId)}
        disabled={snap.reserveUsd.value === null}
      >
        <span className="metric-label">Pool Liquidity Reserve</span>
        <span className="metric-value">
          {snap.reserveUsd.value !== null
            ? formatCompactUsd(snap.reserveUsd.value)
            : 'Refused (Null)'}
        </span>
        <span className="metric-foot">
          <span>{snap.topPools.length} top Solana pools</span>
        </span>
      </button>

      <button
        type="button"
        className={`metric-cell ${snap.volume24hUsd.value !== null ? 'clickable' : 'refused'} ${
          selectedEvidenceId === volId ? 'active' : ''
        }`}
        onClick={() => onPickClaim(volId)}
        disabled={snap.volume24hUsd.value === null}
      >
        <span className="metric-label">
          {snap.volume24hUsd.scopeNote === 'GLOBAL_AGGREGATE' ? '24h Global Volume' : '24h DEX Volume'}
        </span>
        <span className="metric-value">
          {snap.volume24hUsd.value !== null
            ? formatCompactUsd(snap.volume24hUsd.value)
            : 'Refused (Null)'}
        </span>
        <span className="metric-foot">
          <span>{snap.volume24hUsd.sourceTransport}</span>
        </span>
      </button>
    </div>
  );
}
