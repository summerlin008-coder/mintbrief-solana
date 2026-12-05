import { AlertTriangle, FlaskConical, KeyRound, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BriefView } from './components/BriefView';
import { DisambiguationGate } from './components/DisambiguationGate';
import { EvalHarnessView } from './components/EvalHarnessView';
import { ProvenanceRail } from './components/ProvenanceRail';
import { TransportMcpView } from './components/TransportMcpView';
import { buildResearchBrief } from './engine/briefGuard';
import { resolveQueryCandidates } from './engine/disambiguator';
import { parseResearchQuery } from './engine/solanaAddress';
import type {
  DataMode,
  EvidenceSpan,
  ResearchBrief,
  ResolutionResult,
  TokenCandidate,
} from './engine/types';
import {
  type ApiSettings,
  fetchLiveTokenSnapshot,
  getDefaultSettings,
  searchSolanaCandidates,
  UpstreamServiceError,
} from './services/coingeckoLive';
import { SANDBOX_SNAPSHOTS, searchSandboxCandidates } from './services/sandboxFixtures';

type WorkspaceTab = 'workbench' | 'eval' | 'transport';

const PRESETS = [
  { label: 'Ambiguous Ticker: TRUMP', query: 'TRUMP', mode: 'LIVE_API' as DataMode },
  {
    label: 'Verified Mint: BONK',
    query: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    mode: 'LIVE_API' as DataMode,
  },
  {
    label: 'Live Compare: BONK vs TRUMP',
    query:
      'Compare DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 vs 6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN',
    mode: 'LIVE_API' as DataMode,
  },
  {
    label: 'Null Mcap Refusal: TAIL',
    query: '7xTaikMint1111111111111111111111111111111111',
    mode: 'SANDBOX_FIXTURE' as DataMode,
  },
  {
    label: 'Asymmetric Compare (Sandbox)',
    query:
      'Compare 6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN vs 7xTaikMint1111111111111111111111111111111111',
    mode: 'SANDBOX_FIXTURE' as DataMode,
  },
];

export function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workbench');
  const [dataMode, setDataMode] = useState<DataMode>('LIVE_API');
  const [queryInput, setQueryInput] = useState('TRUMP');
  const [settings, setSettings] = useState<ApiSettings>(getDefaultSettings);
  const [keyModalOpen, setKeyModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [resolution, setResolution] = useState<ResolutionResult | null>(null);
  const [brief, setBrief] = useState<ResearchBrief | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceSpan | null>(null);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const handleSaveSettings = (next: ApiSettings) => {
    setSettings(next);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('mintbrief_cg_key', next.coingeckoApiKey);
      window.localStorage.setItem('mintbrief_cg_plan', next.coingeckoPlan);
      window.localStorage.setItem('mintbrief_sol_rpc', next.solanaRpcUrl);
    }
  };

  const executeInspection = useCallback(
    async (
      rawQuery: string,
      explicitLockMints: string[],
      targetMode: DataMode,
      forceFresh = false
    ) => {
      const trimmed = rawQuery.trim();
      if (typeof window !== 'undefined' && trimmed) {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('q', explicitLockMints.length > 0 ? explicitLockMints.join(' ') : trimmed);
        if (targetMode === 'SANDBOX_FIXTURE') nextUrl.searchParams.set('mode', 'sandbox');
        else nextUrl.searchParams.delete('mode');
        window.history.replaceState(null, '', nextUrl.toString());
      }
      const parsed = parseResearchQuery(trimmed);
      setLoading(true);
      setBrief(null);
      setSelectedEvidence(null);

      try {
        let candidates: TokenCandidate[] = [];
        if (explicitLockMints.length === 0 && parsed.explicitMints.length === 0 && parsed.tickerTerms.length > 0) {
          if (targetMode === 'LIVE_API') {
            const term = parsed.tickerTerms[0];
            candidates = await searchSolanaCandidates(term, settings, forceFresh);
          } else {
            candidates = searchSandboxCandidates(trimmed);
          }
        }

        const res = resolveQueryCandidates(parsed, candidates, explicitLockMints);
        setResolution(res);

        if (res.status === 'RESOLVED' && res.lockedMints.length > 0) {
          const snapshots =
            targetMode === 'LIVE_API'
              ? await Promise.all(
                  res.lockedMints.map((mint) => fetchLiveTokenSnapshot(mint, settings, forceFresh))
                )
              : res.lockedMints
                  .map((mint) => SANDBOX_SNAPSHOTS[mint])
                  .filter((snap): snap is NonNullable<typeof snap> => Boolean(snap));

          if (snapshots.length === 0 && targetMode === 'SANDBOX_FIXTURE') {
            setResolution({
              status: 'NOT_FOUND',
              parsedQuery: parsed,
              candidates: [],
              lockedMints: [],
              reasonMessage:
                'Mint not present in offline Sandbox Fixtures. Switch to Live CoinGecko API mode to query any Solana Base58 mint.',
            });
            return;
          }

          const generated = buildResearchBrief(snapshots, targetMode, trimmed, res.lockedMints);
          setBrief(generated);
          const firstClaim = generated.claims[0];
          if (firstClaim && generated.evidenceMap[firstClaim.evidenceId]) {
            setSelectedEvidence(generated.evidenceMap[firstClaim.evidenceId]);
          }
        }
      } catch (err) {
        const upstreamErr =
          err instanceof UpstreamServiceError
            ? {
                statusCode: err.statusCode,
                endpoint: err.endpoint,
                message: err.message,
                retryAfterSec: err.retryAfterSec,
              }
            : {
                endpoint: 'upstream',
                message: err instanceof Error ? err.message : 'Unexpected fetch error',
              };
        setResolution(resolveQueryCandidates(parsed, [], [], upstreamErr));
      } finally {
        setLoading(false);
      }
    },
    [settings]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlQuery = params.get('q');
    const urlMode = params.get('mode') === 'sandbox' ? 'SANDBOX_FIXTURE' : 'LIVE_API';
    if (urlQuery && urlQuery.trim()) {
      setQueryInput(urlQuery);
      setDataMode(urlMode);
      void executeInspection(urlQuery, [], urlMode);
    } else {
      void executeInspection('TRUMP', [], 'LIVE_API');
    }
    // Run initial inspection once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectEvidence = (span: EvidenceSpan) => {
    setSelectedEvidence(span);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileRailOpen(true);
    }
  };

  const handleRunPreset = (presetQuery: string, presetMode: DataMode) => {
    setActiveTab('workbench');
    setQueryInput(presetQuery);
    setDataMode(presetMode);
    void executeInspection(presetQuery, [], presetMode);
  };

  return (
    <div>
      {/* Sticky Single-Row Top Bar on Desktop, Clean 2-Tier on Mobile */}
      <header className="topbar">
        <div className="topbar-row-primary">
          <div className="topbar-left">
            <a
              href="#top"
              className="brand-link"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('workbench');
              }}
            >
              <img
                src="./mintbrief-emblem.jpg"
                alt="MintBrief emblem"
                width={28}
                height={28}
                className="brand-emblem"
              />
              <span className="brand-title">MintBrief</span>
            </a>

            <nav className="nav-tabs desktop-nav" aria-label="Workspace sections">
              <button
                type="button"
                className={`nav-tab ${activeTab === 'workbench' ? 'active' : ''}`}
                onClick={() => setActiveTab('workbench')}
              >
                Workbench
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'eval' ? 'active' : ''}`}
                onClick={() => setActiveTab('eval')}
              >
                Eval Harness
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'transport' ? 'active' : ''}`}
                onClick={() => setActiveTab('transport')}
              >
                Transport & MCP
              </button>
            </nav>
          </div>

          <div className="topbar-right">
            <span
              className={`status-pill ${dataMode === 'LIVE_API' ? 'live' : 'sandbox'}`}
              title="Active telemetry mode"
            >
              <span className="dot-indicator" />
              {dataMode === 'LIVE_API' ? 'LIVE API' : 'SANDBOX'}
            </span>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => setKeyModalOpen(true)}
              title="Configure optional CoinGecko Demo/Pro API Key"
            >
              <KeyRound size={13} />
              {settings.coingeckoApiKey ? 'CG Key' : 'API Key'}
            </button>

            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="cg-badge"
            >
              Data by CoinGecko API
            </a>
          </div>
        </div>

        <nav className="nav-tabs mobile-nav" aria-label="Mobile workspace sections">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'workbench' ? 'active' : ''}`}
            onClick={() => setActiveTab('workbench')}
          >
            Workbench
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'eval' ? 'active' : ''}`}
            onClick={() => setActiveTab('eval')}
          >
            Eval Harness
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'transport' ? 'active' : ''}`}
            onClick={() => setActiveTab('transport')}
          >
            Transport & MCP
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="app-shell">
        {activeTab === 'workbench' && (
          <div className="workbench-grid">
            <div className="workbench-main">
              {/* Query & Mode Strip */}
              <section className="surface-panel" aria-label="Solana Token Research Query">
                <form
                  className="query-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void executeInspection(queryInput, [], dataMode);
                  }}
                >
                  <input
                    type="text"
                    className="query-input"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="Enter Solana ticker (TRUMP, BONK) or exact Base58 Mint Address..."
                    aria-label="Solana ticker or Base58 Mint Address"
                  />
                  <button type="submit" className="btn-primary" disabled={loading}>
                    <Search size={14} />
                    {loading ? 'Verifying...' : 'Inspect'}
                  </button>
                </form>

                <div className="query-controls-row">
                  <div className="preset-group">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className="preset-btn"
                        onClick={() => handleRunPreset(preset.query, preset.mode)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="mode-switch" role="group" aria-label="Data source mode">
                    <button
                      type="button"
                      className={`mode-opt ${dataMode === 'LIVE_API' ? 'active' : ''}`}
                      onClick={() => {
                        setDataMode('LIVE_API');
                        void executeInspection(queryInput, [], 'LIVE_API');
                      }}
                    >
                      Live API
                    </button>
                    <button
                      type="button"
                      className={`mode-opt ${dataMode === 'SANDBOX_FIXTURE' ? 'active' : ''}`}
                      onClick={() => {
                        setDataMode('SANDBOX_FIXTURE');
                        void executeInspection(queryInput, [], 'SANDBOX_FIXTURE');
                      }}
                    >
                      Eval Sandbox
                    </button>
                  </div>
                </div>
              </section>

              {/* Loading Indicator */}
              {loading && (
                <div className="surface-panel" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ShieldCheck size={16} color="#14b8a6" />
                  <span style={{ fontSize: 13 }}>
                    Querying CoinGecko Onchain, CoinGecko API v3, and Solana Mainnet RPC...
                  </span>
                </div>
              )}

              {/* State: Upstream Error (Zero Silent Mock Fallback) */}
              {!loading && resolution?.status === 'UPSTREAM_ERROR' && (
                <section className="gate-banner error" aria-label="Upstream Error Notice">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AlertTriangle size={18} color="#ef4444" />
                    <h2 className="gate-title">
                      Upstream Data Unavailable (No Synthetic Fallback Permitted)
                    </h2>
                  </div>
                  <p className="gate-sub">{resolution.reasonMessage}</p>
                  {resolution.errorDetail?.endpoint && (
                    <div className="well-panel mono" style={{ fontSize: 11 }}>
                      Endpoint: {resolution.errorDetail.endpoint}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void executeInspection(queryInput, [], 'LIVE_API', true)}
                    >
                      <RefreshCw size={14} />
                      Retry Live Fetch
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setDataMode('SANDBOX_FIXTURE');
                        void executeInspection(
                          queryInput.includes('TRUMP') || queryInput.includes('BONK')
                            ? queryInput
                            : 'TRUMP',
                          [],
                          'SANDBOX_FIXTURE'
                        );
                      }}
                    >
                      <FlaskConical size={14} />
                      Open Deterministic Eval Sandbox
                    </button>
                  </div>
                </section>
              )}

              {/* State: Not Found / Invalid Mint */}
              {!loading && resolution?.status === 'NOT_FOUND' && (
                <section className="gate-banner warn">
                  <h2 className="gate-title">No Verified Mint Matched</h2>
                  <p className="gate-sub">{resolution.reasonMessage}</p>
                </section>
              )}

              {/* State: Disambiguation Gate */}
              {!loading && resolution?.status === 'NEEDS_DISAMBIGUATION' && (
                <DisambiguationGate
                  query={resolution.parsedQuery.raw}
                  reasonMessage={resolution.reasonMessage}
                  candidates={resolution.candidates}
                  isComparison={resolution.parsedQuery.isComparison}
                  onLockMints={(mints) => void executeInspection(queryInput, mints, dataMode)}
                />
              )}

              {/* State: Verified Research Brief */}
              {!loading && brief && (
                <BriefView
                  brief={brief}
                  selectedEvidenceId={selectedEvidence?.claimId ?? null}
                  settings={settings}
                  onSelectEvidence={handleSelectEvidence}
                  onUnlockMint={() => void executeInspection(queryInput, [], dataMode)}
                />
              )}
            </div>

            {/* Sticky Provenance Inspector Rail */}
            <ProvenanceRail
              selectedEvidence={selectedEvidence}
              brief={brief}
              mobileOpen={mobileRailOpen}
              onCloseMobile={() => setMobileRailOpen(false)}
            />
          </div>
        )}

        {activeTab === 'eval' && (
          <EvalHarnessView
            onReplayCase={(q) => {
              const useSandbox = q.includes('7xTaikMint');
              handleRunPreset(q, useSandbox ? 'SANDBOX_FIXTURE' : 'LIVE_API');
            }}
          />
        )}

        {activeTab === 'transport' && (
          <TransportMcpView settings={settings} onSaveSettings={handleSaveSettings} />
        )}

        <footer className="app-footer">
          <div>
            MintBrief — Explicit Mint Disambiguation, Clickable Field Provenance, and Deterministic
            Missing-Data Refusal on Solana.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              Data by CoinGecko API
            </a>
            <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
              On-chain DEX data via GeckoTerminal
            </a>
          </div>
        </footer>
      </main>

      {/* Optional CoinGecko API Key Modal */}
      {keyModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="CoinGecko API Key Settings"
        >
          <div className="modal-card">
            <h3 style={{ margin: 0, fontSize: 15 }}>Configure Optional CoinGecko API Key</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
              Stored locally in your browser only. Leave empty to continue using keyless CoinGecko
              Public API v3 + GeckoTerminal Onchain v2.
            </p>
            <input
              type="password"
              className="query-input"
              value={settings.coingeckoApiKey}
              onChange={(e) =>
                handleSaveSettings({ ...settings, coingeckoApiKey: e.target.value })
              }
              placeholder="CG-..."
              aria-label="CoinGecko API key"
            />
            <select
              className="query-input"
              value={settings.coingeckoPlan}
              onChange={(e) =>
                handleSaveSettings({
                  ...settings,
                  coingeckoPlan: e.target.value === 'pro' ? 'pro' : 'demo',
                })
              }
              aria-label="CoinGecko plan type"
            >
              <option value="demo">Demo Key (x-cg-demo-api-key)</option>
              <option value="pro">Pro Key (x-cg-pro-api-key)</option>
            </select>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => handleSaveSettings({ ...settings, coingeckoApiKey: '' })}
              >
                Clear Key
              </button>
              <button type="button" className="btn-primary" onClick={() => setKeyModalOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
