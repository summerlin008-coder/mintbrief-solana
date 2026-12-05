import { Check, Copy, Database, Download, FileCheck2, X } from 'lucide-react';
import { useState } from 'react';
import { shortAddress } from '../engine/solanaAddress';
import type { EvidenceSpan, ResearchBrief } from '../engine/types';

interface ProvenanceRailProps {
  selectedEvidence: EvidenceSpan | null;
  brief: ResearchBrief | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectEvidence?: (span: EvidenceSpan) => void;
}

function getReceiptLabel(span: EvidenceSpan): string {
  switch (span.sourceTransport) {
    case 'DERIVED_ENGINE':
      return 'Operand Provenance & Formula Guardrail';
    case 'COINGECKO_MCP_STREAMABLE':
      return 'Executed CoinGecko MCP Receipt';
    case 'SOLANA_MAINNET_RPC':
      return 'Solana Mainnet RPC Receipt';
    case 'DETERMINISTIC_FIXTURE':
      return span.pinnedOriginNote
        ? `Pinned Fixture Replay Receipt (${span.pinnedOriginNote})`
        : 'Pinned Fixture Replay Receipt';
    default:
      return span.mcpExecutionNote || 'REST Receipt · MCP Equivalent (Not Run in CORS Browser)';
  }
}

export function ProvenanceRail({
  selectedEvidence,
  brief,
  mobileOpen,
  onCloseMobile,
  onSelectEvidence,
}: ProvenanceRailProps) {
  const [copiedProof, setCopiedProof] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [rawExpanded, setRawExpanded] = useState(false);

  const handleCopyProof = async () => {
    if (!selectedEvidence) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(selectedEvidence, null, 2));
      setCopiedProof(true);
      setTimeout(() => setCopiedProof(false), 1600);
    } catch {
      setCopiedProof(false);
    }
  };

  const handleCopyRaw = async () => {
    if (!selectedEvidence) return;
    try {
      await navigator.clipboard.writeText(
        selectedEvidence.rawValue === null ? 'null' : String(selectedEvidence.rawValue)
      );
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 1500);
    } catch {
      setCopiedRaw(false);
    }
  };

  const handleCopyMarkdownBrief = async () => {
    if (!brief) return;
    const lines = [
      `# MintBrief Audited Research Brief (${brief.proofDigest})`,
      `Mode: ${brief.mode} | Base Coverage: ${brief.metrics.evidenceCoveragePct}% | Derived: ${brief.metrics.boundDerivedInsights}/${brief.metrics.totalDerivedInsights} | Generated: ${brief.generatedAtIso}`,
      '',
      '## Analytical Insights',
      ...brief.insights.map(
        (ins) =>
          `- **${ins.title}** (${ins.status}): ${ins.formattedValue} — ${ins.verdictText} [Formula: ${ins.formulaExpression}]`
      ),
      '',
      '## Verified Claims',
      ...brief.claims.map(
        (c) => `- **${c.label}**: ${c.text} [Source: ${brief.evidenceMap[c.evidenceId]?.jsonPath}]`
      ),
      '',
      '## Explicit Refusals',
      ...(brief.refusals.length > 0
        ? brief.refusals.map((r) => `- **${r.reasonCode}**: ${r.message}`)
        : ['- None (all queried fields resolved).']),
      '',
      'Data by CoinGecko API (https://www.coingecko.com/en/api) & Solana Mainnet RPC',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1600);
    } catch {
      setCopiedMd(false);
    }
  };

  const handleDownloadBriefJson = () => {
    if (!brief) return;
    const blob = new Blob([JSON.stringify(brief, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mintbrief-${brief.proofDigest}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rawText =
    selectedEvidence === null
      ? ''
      : selectedEvidence.rawValue === null
        ? 'null'
        : String(selectedEvidence.rawValue);
  const isLongRaw = rawText.length > 40;

  return (
    <aside
      className={`provenance-rail ${mobileOpen ? 'mobile-open' : ''}`}
      aria-label="Field-Level Data Provenance Inspector"
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Database size={16} color="#14b8a6" />
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Provenance Inspector</h2>
        </div>
        <button
          type="button"
          className="btn-secondary mobile-drawer-close"
          onClick={onCloseMobile}
          aria-label="Close provenance drawer"
        >
          <X size={14} />
          Close
        </button>
      </div>

      {selectedEvidence ? (
        <>
          <div className="kv-block compact">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
              <span className="kv-label">{selectedEvidence.claimLabel}</span>
              {selectedEvidence.sourceToolCallId && (
                <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {selectedEvidence.sourceToolCallId}
                </span>
              )}
            </div>
            <div className="mono" style={{ fontSize: 16, fontWeight: 600, color: '#5eead4' }}>
              {selectedEvidence.formattedValue}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 2 }}>
              <span className="tag mint">{selectedEvidence.sourceTransport}</span>
              <span className="tag mono">{shortAddress(selectedEvidence.mintAddress, 4, 4)}</span>
            </div>
          </div>

          {selectedEvidence.formulaExpression && (
            <div className="kv-block compact">
              <span className="kv-label">Formula &amp; Input Operands</span>
              <div className="kv-val" style={{ color: '#5eead4' }}>
                {selectedEvidence.formulaExpression}
              </div>
              {selectedEvidence.inputEvidenceIds &&
                selectedEvidence.inputEvidenceIds.length > 0 &&
                brief &&
                onSelectEvidence && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                    {selectedEvidence.inputEvidenceIds.map((eid) => {
                      const target = brief.evidenceMap[eid];
                      if (!target) return null;
                      return (
                        <button
                          key={eid}
                          type="button"
                          className="evidence-chip"
                          style={{ fontSize: 10, padding: '2px 6px' }}
                          onClick={() => onSelectEvidence(target)}
                        >
                          {target.claimLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
            </div>
          )}

          <div className="kv-block compact">
            <span className="kv-label">Source Endpoint</span>
            <div className="kv-val" style={{ fontSize: 11 }}>{selectedEvidence.endpoint}</div>
          </div>

          <div className="kv-block compact">
            <span className="kv-label">JSON Field Path / Operands</span>
            <div className="kv-val" style={{ fontSize: 11 }}>{selectedEvidence.jsonPath}</div>
          </div>

          <div className="kv-block compact">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span className="kv-label">Raw Extracted Payload Value</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {isLongRaw && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setRawExpanded((p) => !p)}
                  >
                    {rawExpanded ? 'Collapse' : 'Expand'}
                  </button>
                )}
                <button type="button" className="link-btn" onClick={handleCopyRaw}>
                  {copiedRaw ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <div
              className="kv-val"
              style={
                !rawExpanded && isLongRaw
                  ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', wordBreak: 'normal' }
                  : undefined
              }
              title={rawText}
            >
              {rawText}
            </div>
          </div>

          <div className="kv-block compact">
            <span className="kv-label">Fetch Timestamp (UTC) &amp; Solana Slot</span>
            <div className="kv-val" style={{ fontSize: 11 }}>
              {selectedEvidence.fetchedAtIso}
              {selectedEvidence.solanaSlot !== undefined && (
                <span style={{ color: '#5eead4', marginLeft: 8 }}>
                  Slot #{selectedEvidence.solanaSlot.toLocaleString('en-US')}
                </span>
              )}
            </div>
          </div>

          <div className="kv-block compact">
            <span className="kv-label">{getReceiptLabel(selectedEvidence)}</span>
            <div className="kv-val" style={{ fontSize: 11, color: '#cbd5e1' }}>
              {selectedEvidence.mcpEquivalentSnippet}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" style={{ fontSize: 11, padding: '5px 9px' }} onClick={handleCopyProof}>
              {copiedProof ? <Check size={12} /> : <Copy size={12} />}
              {copiedProof ? 'Copied Proof' : 'Proof JSON'}
            </button>
            {brief && (
              <>
                <button type="button" className="btn-secondary" style={{ fontSize: 11, padding: '5px 9px' }} onClick={handleCopyMarkdownBrief}>
                  {copiedMd ? <Check size={12} /> : <Copy size={12} />}
                  {copiedMd ? 'Copied MD' : 'Brief MD'}
                </button>
                <button type="button" className="btn-secondary" style={{ fontSize: 11, padding: '5px 9px' }} onClick={handleDownloadBriefJson}>
                  <Download size={12} />
                  Export JSON
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="well-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)' }}>
            <FileCheck2 size={16} color="#14b8a6" />
            <strong style={{ fontSize: 13 }}>Click any metric, insight, or candidate</strong>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            Every price, market cap, ratio insight, liquidity reserve, pool bar, candidate row, and
            SPL authority badge inspects back to its CoinGecko endpoint, JSON field path, raw value,
            and Solana RPC slot.
          </p>
        </div>
      )}

      {brief && (
        <div className="well-panel" style={{ fontSize: 11, color: 'var(--text-secondary)', padding: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Claim Coverage</span>
            <span className="mono" style={{ color: '#5eead4' }}>
              {brief.metrics.boundNumericClaims}/{brief.metrics.totalNumericClaims} (
              {brief.metrics.evidenceCoveragePct}%)
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
            <span>Digest</span>
            <span className="mono">{brief.proofDigest}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
