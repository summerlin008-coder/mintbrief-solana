import { Activity, KeyRound, Play, Save, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type ApiSettings, executeOptionalMcpBridgeCall } from '../services/coingeckoLive';
import { getTransportLogs, subscribeTransportLogs } from '../services/transportLog';

interface TransportMcpViewProps {
  settings: ApiSettings;
  onSaveSettings: (next: ApiSettings) => void;
}

export function TransportMcpView({ settings, onSaveSettings }: TransportMcpViewProps) {
  const [logs, setLogs] = useState(getTransportLogs());
  const [apiKey, setApiKey] = useState(settings.coingeckoApiKey);
  const [plan, setPlan] = useState<'demo' | 'pro'>(settings.coingeckoPlan);
  const [rpcUrl, setRpcUrl] = useState(settings.solanaRpcUrl);
  const [mcpBridgeUrl, setMcpBridgeUrl] = useState(settings.coingeckoMcpBridgeUrl);
  const [savedNotice, setSavedNotice] = useState(false);
  const [mcpTestOutput, setMcpTestOutput] = useState<string | null>(null);
  const [mcpTesting, setMcpTesting] = useState(false);

  useEffect(() => {
    return subscribeTransportLogs(() => setLogs([...getTransportLogs()]));
  }, []);

  const handleSave = () => {
    onSaveSettings({
      coingeckoApiKey: apiKey.trim(),
      coingeckoPlan: plan,
      solanaRpcUrl: rpcUrl.trim() || 'https://solana-rpc.publicnode.com',
      coingeckoMcpBridgeUrl: mcpBridgeUrl.trim(),
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleTestMcpBridge = async () => {
    if (!mcpBridgeUrl.trim()) {
      setMcpTestOutput(
        'No CORS-enabled MCP Bridge URL configured. Public https://mcp.api.coingecko.com/mcp lacks browser CORS headers (OPTIONS 404); run `npm run mcp:probe` in Node to execute live Streamable HTTP MCP.'
      );
      return;
    }
    setMcpTesting(true);
    const res = await executeOptionalMcpBridgeCall(
      mcpBridgeUrl.trim(),
      'async function run(client) { return await client.simple.tokenPrice.getID("solana", { contract_addresses: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", vs_currencies: "usd" }); }'
    );
    setMcpTesting(false);
    setMcpTestOutput(
      res.ok
        ? `Live Streamable HTTP MCP Session ${res.sessionId}:\n${res.resultText?.slice(0, 400)}`
        : `MCP Bridge call failed: ${res.error}`
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* API Settings & Optional CoinGecko Key */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <KeyRound size={17} color="#14b8a6" />
          <h2 className="gate-title">CoinGecko API, MCP Bridge &amp; Solana RPC Configuration</h2>
        </div>
        <p className="gate-sub">
          Works keyless out-of-the-box via CORS-enabled CoinGecko Public API v3, GeckoTerminal
          Onchain v2, and Solana Mainnet RPC. Add an optional Demo/Pro key (stored only in local
          browser storage, never bundled) or a CORS-enabled Streamable HTTP MCP proxy endpoint.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          <div className="kv-block">
            <label className="kv-label" htmlFor="cg-key-input">
              Optional CoinGecko API Key
            </label>
            <input
              id="cg-key-input"
              type="password"
              className="query-input"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Leave empty for public keyless mode"
            />
          </div>

          <div className="kv-block">
            <label className="kv-label" htmlFor="cg-plan-select">
              Key Plan Header
            </label>
            <select
              id="cg-plan-select"
              className="query-input"
              value={plan}
              onChange={(e) => setPlan(e.target.value === 'pro' ? 'pro' : 'demo')}
            >
              <option value="demo">Demo Plan (x-cg-demo-api-key)</option>
              <option value="pro">Pro / Analyst Plan (x-cg-pro-api-key)</option>
            </select>
          </div>

          <div className="kv-block">
            <label className="kv-label" htmlFor="sol-rpc-input">
              Solana Mainnet RPC Endpoint
            </label>
            <input
              id="sol-rpc-input"
              type="text"
              className="query-input"
              value={rpcUrl}
              onChange={(e) => setRpcUrl(e.target.value)}
            />
          </div>

          <div className="kv-block">
            <label className="kv-label" htmlFor="mcp-bridge-input">
              Optional CORS MCP Bridge URL
            </label>
            <input
              id="mcp-bridge-input"
              type="text"
              className="query-input"
              value={mcpBridgeUrl}
              onChange={(e) => setMcpBridgeUrl(e.target.value)}
              placeholder="Leave empty unless running CORS proxy"
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" onClick={handleSave}>
            <Save size={14} />
            Save Runtime Config
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={handleTestMcpBridge}
            disabled={mcpTesting}
          >
            <Play size={13} />
            {mcpTesting ? 'Probing MCP...' : 'Test MCP Bridge'}
          </button>
          {savedNotice && <span className="tag mint">Saved to browser localStorage</span>}
        </div>
        {mcpTestOutput && (
          <div className="well-panel mono" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
            {mcpTestOutput}
          </div>
        )}
      </div>

      {/* CoinGecko MCP Integration Architecture */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Terminal size={17} color="#14b8a6" />
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
              CoinGecko Streamable HTTP MCP Protocol &amp; CLI Probe
            </h3>
          </div>
          <span className="tag mint mono">Mcp-Session-Id + tools/call (execute)</span>
        </div>
        <p className="gate-sub">
          CoinGecko public MCP at https://mcp.api.coingecko.com/mcp uses Streamable HTTP with an
          Mcp-Session-Id handshake and does not emit browser CORS preflight headers. Browser sessions
          execute live CORS-enabled CoinGecko REST endpoints directly (labeled honestly as REST),
          while CLI/agent runtimes execute live Streamable HTTP MCP via:
        </p>
        <div className="well-panel mono" style={{ fontSize: 12, color: '#5eead4' }}>
          npm run mcp:probe
        </div>
        <div className="well-panel mono" style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
          {`POST https://mcp.api.coingecko.com/mcp
1) initialize -> returns Mcp-Session-Id header
2) tools/call { name: "execute", arguments: { code: "client.simple.tokenPrice.getID('solana', ...)" } }`}
        </div>
      </div>

      {/* Live Sanitized HTTP / RPC Telemetry Log */}
      <div className="surface-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={17} color="#14b8a6" />
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
              Live Session Transport Log ({logs.length} requests)
            </h3>
          </div>
          <span className="tag">Headers Redacted</span>
        </div>

        {logs.length === 0 ? (
          <div className="well-panel" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            No live network requests recorded in this session yet. Run a Live API inspection in the
            Workbench to observe real CoinGecko and Solana RPC calls here.
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>UTC Time</th>
                  <th>Transport</th>
                  <th>Status</th>
                  <th>Latency</th>
                  <th>Sanitized Request</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="mono" style={{ fontSize: 11 }}>
                      {entry.timestampIso.slice(11, 23)}
                    </td>
                    <td>
                      <span className="tag">{entry.transport}</span>
                    </td>
                    <td>
                      <span
                        className={`tag mono ${
                          entry.status === 200
                            ? 'mint'
                            : entry.status === 429 || entry.status === 'ERR'
                              ? 'danger'
                              : 'warn'
                        }`}
                      >
                        {entry.status}
                      </span>
                    </td>
                    <td className="mono">{entry.durationMs} ms</td>
                    <td className="mono" style={{ fontSize: 11, maxWidth: 460, wordBreak: 'break-all' }}>
                      {entry.requestSummary}
                      {entry.note && (
                        <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>{entry.note}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
