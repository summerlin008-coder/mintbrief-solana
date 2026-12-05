import { CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { type EvalCaseSpec, runEvaluationSuite } from '../engine/evalHarness';

interface EvalHarnessViewProps {
  onReplayCase: (categoryQuery: string) => void;
}

export function EvalHarnessView({ onReplayCase }: EvalHarnessViewProps) {
  const report = useMemo(() => runEvaluationSuite(), []);
  const [filterCat, setFilterCat] = useState<'ALL' | EvalCaseSpec['category']>('ALL');

  const visibleResults = useMemo(
    () =>
      filterCat === 'ALL'
        ? report.results
        : report.results.filter((r) => r.category === filterCat),
    [filterCat, report.results]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Benchmark Summary Banner */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} color="#14b8a6" />
              <h2 className="gate-title">
                Deterministic Anti-Hallucination Eval Harness ({report.suiteVersion})
              </h2>
            </div>
            <p className="gate-sub">
              Fixed 14-case Solana adversarial benchmark running identically in Vitest CI and browser
              runtime. Contrasts MintBrief Guarded Engine against a naive ticker-guessing baseline.
            </p>
          </div>
          <span className="tag mint mono">
            {report.passedCases} / {report.totalCases} Cases Passing
          </span>
        </div>

        <div className="metrics-grid">
          <div className="metric-cell">
            <span className="metric-label">Numeric Claim Coverage</span>
            <span className="metric-value" style={{ color: '#5eead4' }}>
              {report.numericClaimCoveragePct.toFixed(1)}%
            </span>
            <span className="metric-foot">
              <span>Naive Baseline: {report.baselineCoveragePct}%</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Ambiguous Wrong Guesses</span>
            <span className="metric-value" style={{ color: '#5eead4' }}>
              {report.ambiguousGuessCount}
            </span>
            <span className="metric-foot">
              <span className="negative">Naive Baseline: {report.baselineAmbiguousGuesses}</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Unsupported Claims</span>
            <span className="metric-value" style={{ color: '#5eead4' }}>
              {report.unsupportedClaimCount}
            </span>
            <span className="metric-foot">
              <span className="negative">Naive Baseline: {report.baselineUnsupportedClaims}</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Test Suite Pass Rate</span>
            <span className="metric-value">
              {report.passedCases}/{report.totalCases}
            </span>
            <span className="metric-foot">
              <span>Vitest Parity Verified</span>
            </span>
          </div>
        </div>
      </div>

      {/* Category Filter + Case Ledger */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(
            [
              ['ALL', 'All 14 Cases'],
              ['AMBIGUITY_GATE', 'Ambiguity Gate'],
              ['MISSING_DATA_REFUSAL', 'Missing-Data Refusal'],
              ['AUTHORITY_AND_RPC', 'Authority & RPC'],
              ['EXACT_MINT_VERIFICATION', 'Exact Mint Verification'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`preset-btn ${filterCat === key ? 'active' : ''}`}
              style={
                filterCat === key
                  ? { borderColor: 'var(--accent-mint)', color: 'var(--text-primary)' }
                  : undefined
              }
              onClick={() => setFilterCat(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Case</th>
                <th>Category</th>
                <th>Resolution</th>
                <th>Coverage</th>
                <th>Refusals</th>
                <th>Naive Baseline Failure</th>
                <th>MintBrief Guarded Behavior</th>
                <th>Try</th>
              </tr>
            </thead>
            <tbody>
              {visibleResults.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CheckCircle2 size={14} color={row.passed ? '#14b8a6' : '#ef4444'} />
                      <span style={{ fontWeight: 500 }}>{row.title}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {row.id}
                    </div>
                  </td>
                  <td>
                    <span className="tag">{row.category}</span>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {row.resolutionStatus}
                  </td>
                  <td className="mono">
                    {row.numericClaimsCount > 0
                      ? `${row.boundClaimsCount}/${row.numericClaimsCount} (${row.coveragePct}%)`
                      : 'Gated (0 claims)'}
                  </td>
                  <td className="mono">{row.refusalsCount}</td>
                  <td style={{ fontSize: 12, color: '#fca5a5', maxWidth: 220 }}>
                    {row.baselineBehavior}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 260 }}>
                    {row.mintBriefBehavior}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        onReplayCase(
                          row.id.includes('trump')
                            ? 'TRUMP'
                            : row.id.includes('bonk')
                              ? 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
                              : row.id.includes('longtail') || row.id.includes('asymmetric')
                                ? '7xTaikMint1111111111111111111111111111111111'
                                : 'TRUMP'
                        )
                      }
                    >
                      <Play size={12} />
                      Replay
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
