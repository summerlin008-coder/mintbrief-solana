import { Check, Copy, Database, Download, FileCheck2, X } from 'lucide-react';
import { useState } from 'react';
import { shortAddress } from '../engine/solanaAddress';
import type { EvidenceSpan, ResearchBrief } from '../engine/types';

interface ProvenanceRailProps {
  selectedEvidence: EvidenceSpan | null;
  brief: ResearchBrief | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function ProvenanceRail({
  selectedEvidence,
  brief,
  mobileOpen,
  onCloseMobile,
}: ProvenanceRailProps) {
  const [copiedProof, setCopiedProof] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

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

  const handleCopyMarkdownBrief = async () => {
    if (!brief) return;
    const lines = [
      `# MintBrief Audited Research Brief (${brief.proofDigest})`,
      `Mode: ${brief.mode} | Coverage: ${brief.metrics.evidenceCoveragePct}% | Generated: ${brief.generatedAtIso}`,
      '',
      '## Verified Claims',
      ...brief.claims.map((c) => `- **${c.label}**: ${c.text} [Source: ${brief.evidenceMap[c.evidenceId]?.jsonPath}]`),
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
          <div className="kv-block">
            <span className="kv-label">Audited Claim & Formatted Value</span>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{selectedEvidence.claimLabel}</div>
            <div className="mono" style={{ fontSize: 18, color: '#5eead4', marginTop: 2 }}>
              {selectedEvidence.formattedValue}
            </div>
            <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <span className="tag mint">{selectedEvidence.sourceTransport}</span>
              <span className="tag mono">{shortAddress(selectedEvidence.mintAddress, 5, 5)}</span>
            </div>
          </div>

          <div className="kv-block">
            <span className="kv-label">Source Endpoint</span>
            <div className="kv-val">{selectedEvidence.endpoint}</div>
          </div>

          <div className="kv-block">
            <span className="kv-label">JSON Field Path</span>
            <div className="kv-val">{selectedEvidence.jsonPath}</div>
          </div>

          <div className="kv-block">
            <span className="kv-label">Raw Extracted Payload Value</span>
            <div className="kv-val">
              {selectedEvidence.rawValue === null ? 'null' : String(selectedEvidence.rawValue)}
            </div>
          </div>

          <div className="kv-block">
            <span className="kv-label">Fetch Timestamp (UTC) & Solana Slot</span>
            <div className="kv-val">{selectedEvidence.fetchedAtIso}</div>
            {selectedEvidence.solanaSlot !== undefined && (
              <div className="kv-val" style={{ color: '#5eead4', marginTop: 2 }}>
                Slot #{selectedEvidence.solanaSlot.toLocaleString('en-US')}
              </div>
            )}
          </div>

          <div className="kv-block">
            <span className="kv-label">Sanitized Request Summary</span>
            <div className="kv-val" style={{ color: 'var(--text-secondary)' }}>
              {selectedEvidence.requestSummary}
            </div>
          </div>

          <div className="kv-block">
            <span className="kv-label">CoinGecko MCP Execute Parity</span>
            <div className="kv-val" style={{ fontSize: 11, color: '#cbd5e1' }}>
              {selectedEvidence.mcpEquivalentSnippet}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={handleCopyProof}>
              {copiedProof ? <Check size={13} /> : <Copy size={13} />}
              {copiedProof ? 'Copied Proof JSON' : 'Copy Proof JSON'}
            </button>
            {brief && (
              <>
                <button type="button" className="btn-secondary" onClick={handleCopyMarkdownBrief}>
                  {copiedMd ? <Check size={13} /> : <Copy size={13} />}
                  {copiedMd ? 'Copied Markdown' : 'Copy Brief MD'}
                </button>
                <button type="button" className="btn-secondary" onClick={handleDownloadBriefJson}>
                  <Download size={13} />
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
            <strong style={{ fontSize: 13 }}>Click any numeric metric or claim</strong>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            Every price, market cap, liquidity reserve, pool bar, and SPL authority badge in a
            locked MintBrief report inspects back to its CoinGecko API endpoint, JSON field path,
            raw payload value, UTC timestamp, and Solana RPC slot.
          </p>
        </div>
      )}

      {brief && (
        <div className="well-panel" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Claim Coverage</span>
            <span className="mono" style={{ color: '#5eead4' }}>
              {brief.metrics.boundNumericClaims}/{brief.metrics.totalNumericClaims} (
              {brief.metrics.evidenceCoveragePct}%)
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
            <span>Brief Digest</span>
            <span className="mono">{brief.proofDigest}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
