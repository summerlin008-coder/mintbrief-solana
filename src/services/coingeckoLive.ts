import { isValidSolanaAddress, redactRequestSummary, shortAddress } from '../engine/solanaAddress';
import type {
  AgentTraceStep,
  AuthorityStatus,
  FieldObservation,
  NormalizedTokenSnapshot,
  PoolLiquidityEntry,
  SourceTransport,
  TokenCandidate,
  WalletHoldingProof,
} from '../engine/types';
import { recordTransportLog } from './transportLog';

export interface ApiSettings {
  coingeckoApiKey: string;
  coingeckoPlan: 'demo' | 'pro';
  solanaRpcUrl: string;
  coingeckoMcpBridgeUrl: string;
}

export class UpstreamServiceError extends Error {
  statusCode?: number;
  endpoint: string;
  retryAfterSec?: number;

  constructor(message: string, endpoint: string, statusCode?: number, retryAfterSec?: number) {
    super(message);
    this.name = 'UpstreamServiceError';
    this.endpoint = endpoint;
    this.statusCode = statusCode;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface RunTraceCollector {
  steps: AgentTraceStep[];
  add: (step: Omit<AgentTraceStep, 'order'>) => string;
}

export function createRunTraceCollector(
  onUpdate?: (steps: AgentTraceStep[]) => void
): RunTraceCollector {
  const steps: AgentTraceStep[] = [];
  return {
    steps,
    add(step) {
      steps.push({ ...step, order: steps.length + 1 });
      onUpdate?.([...steps]);
      return step.stepId;
    },
  };
}

const DEFAULT_SOLANA_RPC =
  import.meta.env.VITE_SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';

const CACHE_TTL_MS = 45_000;
const responseCache = new Map<string, { expiresAt: number; data: unknown; fetchedAtIso: string }>();
let cgSimpleCooldownUntil = 0;

export function getDefaultSettings(): ApiSettings {
  let savedKey = '';
  let savedPlan: 'demo' | 'pro' = 'demo';
  let savedRpc = DEFAULT_SOLANA_RPC;
  let savedMcpBridge = '';
  if (typeof window !== 'undefined' && window.localStorage) {
    savedKey =
      window.localStorage.getItem('mintbrief_cg_key') ||
      import.meta.env.VITE_COINGECKO_API_KEY ||
      '';
    savedPlan =
      (window.localStorage.getItem('mintbrief_cg_plan') as 'demo' | 'pro') ||
      (import.meta.env.VITE_COINGECKO_PLAN as 'demo' | 'pro') ||
      'demo';
    savedRpc = window.localStorage.getItem('mintbrief_sol_rpc') || DEFAULT_SOLANA_RPC;
    savedMcpBridge = window.localStorage.getItem('mintbrief_mcp_bridge') || '';
  }
  return {
    coingeckoApiKey: savedKey,
    coingeckoPlan: savedPlan === 'pro' ? 'pro' : 'demo',
    solanaRpcUrl: savedRpc,
    coingeckoMcpBridgeUrl: savedMcpBridge,
  };
}

function getOnchainBase(settings: ApiSettings): {
  baseUrl: string;
  headers: Record<string, string>;
  transport: SourceTransport;
} {
  const key = settings.coingeckoApiKey.trim();
  if (key) {
    if (settings.coingeckoPlan === 'pro') {
      return {
        baseUrl: 'https://pro-api.coingecko.com/api/v3/onchain',
        headers: { 'x-cg-pro-api-key': key, Accept: 'application/json' },
        transport: 'COINGECKO_PRO_ONCHAIN',
      };
    }
    return {
      baseUrl: 'https://api.coingecko.com/api/v3/onchain',
      headers: { 'x-cg-demo-api-key': key, Accept: 'application/json' },
      transport: 'COINGECKO_PRO_ONCHAIN',
    };
  }
  return {
    baseUrl: 'https://api.geckoterminal.com/api/v2',
    headers: { Accept: 'application/json' },
    transport: 'GECKOTERMINAL_ONCHAIN_V2',
  };
}

function getCgV3Base(settings: ApiSettings): {
  baseUrl: string;
  headers: Record<string, string>;
} {
  const key = settings.coingeckoApiKey.trim();
  if (key && settings.coingeckoPlan === 'pro') {
    return {
      baseUrl: 'https://pro-api.coingecko.com/api/v3',
      headers: { 'x-cg-pro-api-key': key, Accept: 'application/json' },
    };
  }
  if (key) {
    return {
      baseUrl: 'https://api.coingecko.com/api/v3',
      headers: { 'x-cg-demo-api-key': key, Accept: 'application/json' },
    };
  }
  return {
    baseUrl: 'https://api.coingecko.com/api/v3',
    headers: { Accept: 'application/json' },
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseFinite(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

async function fetchJsonWithLog<T>(
  url: string,
  transport: SourceTransport,
  headers: Record<string, string>,
  forceFresh = false,
  traceInfo?: {
    collector?: RunTraceCollector;
    toolName: string;
    mcpEquivalent: string;
  },
  maxAttempts = 2
): Promise<{ data: T; fetchedAtIso: string; callId: string; fromCache: boolean }> {
  const cacheKey = `${url}::${headers['x-cg-pro-api-key'] || headers['x-cg-demo-api-key'] || 'public'}`;
  const callId = `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const started = performance.now();

  if (!forceFresh) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const durationMs = Math.max(1, Math.round(performance.now() - started));
      traceInfo?.collector?.add({
        stepId: callId,
        toolName: traceInfo.toolName,
        mcpEquivalent: traceInfo.mcpEquivalent,
        transport,
        status: 'CACHE_HIT',
        durationMs,
        summary: `45s cache hit for ${redactRequestSummary(url)}`,
      });
      return { data: cached.data as T, fetchedAtIso: cached.fetchedAtIso, callId, fromCache: true };
    }
  }

  const headerNames = Object.keys(headers)
    .map((k) => `${k}: ${k.toLowerCase().includes('key') ? '[REDACTED]' : headers[k]}`)
    .join('; ');
  const summary = redactRequestSummary(`GET ${url} [${headerNames}]`);

  let res: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
      break;
    } catch (err) {
      lastErr = err;
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 750));
      }
    }
  }

  if (!res) {
    const msg = lastErr instanceof Error ? lastErr.message : 'Network fetch failure';
    const durationMs = Math.round(performance.now() - started);
    recordTransportLog({
      timestampIso: new Date().toISOString(),
      transport,
      method: 'GET',
      endpoint: url,
      status: 'ERR',
      durationMs,
      requestSummary: summary,
      note: msg,
    });
    traceInfo?.collector?.add({
      stepId: callId,
      toolName: traceInfo.toolName,
      mcpEquivalent: traceInfo.mcpEquivalent,
      transport,
      status: 'ERROR',
      durationMs,
      summary: `Network error: ${msg}`,
    });
    throw new UpstreamServiceError(`Network error calling ${url}: ${msg}`, url);
  }

  const durationMs = Math.round(performance.now() - started);
  const fetchedAtIso = new Date().toISOString();

  if (!res.ok) {
    const retryAfterRaw = res.headers.get('retry-after');
    const retryAfterSec = retryAfterRaw
      ? parseInt(retryAfterRaw, 10) || 45
      : res.status === 429
        ? 45
        : undefined;
    let bodySnippet = '';
    try {
      bodySnippet = (await res.text()).slice(0, 220);
    } catch {
      bodySnippet = res.statusText;
    }
    recordTransportLog({
      timestampIso: fetchedAtIso,
      transport,
      method: 'GET',
      endpoint: url,
      status: res.status,
      durationMs,
      requestSummary: summary,
      note: bodySnippet,
    });
    traceInfo?.collector?.add({
      stepId: callId,
      toolName: traceInfo.toolName,
      mcpEquivalent: traceInfo.mcpEquivalent,
      transport,
      status: 'ERROR',
      durationMs,
      summary: `HTTP ${res.status} on ${redactRequestSummary(url)}`,
    });
    throw new UpstreamServiceError(
      res.status === 429
        ? `Rate limited (HTTP 429) by upstream CoinGecko/GeckoTerminal API. Retry in ~${retryAfterSec ?? 45}s or supply a CoinGecko API key.`
        : `Upstream returned HTTP ${res.status}: ${bodySnippet || res.statusText}`,
      url,
      res.status,
      retryAfterSec
    );
  }

  const json = (await res.json()) as T;
  recordTransportLog({
    timestampIso: fetchedAtIso,
    transport,
    method: 'GET',
    endpoint: url,
    status: res.status,
    durationMs,
    requestSummary: summary,
  });
  traceInfo?.collector?.add({
    stepId: callId,
    toolName: traceInfo.toolName,
    mcpEquivalent: traceInfo.mcpEquivalent,
    transport,
    status: 'OK',
    durationMs,
    summary: `HTTP ${res.status} (${durationMs}ms) from ${redactRequestSummary(url)}`,
  });

  responseCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data: json,
    fetchedAtIso,
  });

  return { data: json, fetchedAtIso, callId, fromCache: false };
}

async function solanaRpcCall<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  collector?: RunTraceCollector
): Promise<{ result: T; slot?: number; fetchedAtIso: string; callId: string }> {
  const callId = `rpc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const started = performance.now();
  const summary = `POST ${rpcUrl} rpc=${method} params=${JSON.stringify(params).slice(0, 120)}`;
  let res: Response;
  try {
    res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(9000),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'RPC network failure';
    const durationMs = Math.round(performance.now() - started);
    recordTransportLog({
      timestampIso: new Date().toISOString(),
      transport: 'SOLANA_MAINNET_RPC',
      method: 'POST',
      endpoint: rpcUrl,
      status: 'ERR',
      durationMs,
      requestSummary: summary,
      note: msg,
    });
    collector?.add({
      stepId: callId,
      toolName: `solana_rpc.${method}`,
      mcpEquivalent: `JSON-RPC ${method} on ${rpcUrl}`,
      transport: 'SOLANA_MAINNET_RPC',
      status: 'ERROR',
      durationMs,
      summary: `Solana RPC unreachable: ${msg}`,
    });
    throw new UpstreamServiceError(`Solana RPC unreachable: ${msg}`, rpcUrl);
  }

  const fetchedAtIso = new Date().toISOString();
  const durationMs = Math.round(performance.now() - started);
  const payload = await res.json();

  if (!res.ok || payload?.error) {
    const code = payload?.error?.code ?? res.status;
    const msg = payload?.error?.message ?? `HTTP ${res.status}`;
    recordTransportLog({
      timestampIso: fetchedAtIso,
      transport: 'SOLANA_MAINNET_RPC',
      method: 'POST',
      endpoint: rpcUrl,
      status: code === 429 ? 429 : res.status,
      durationMs,
      requestSummary: summary,
      note: msg,
    });
    collector?.add({
      stepId: callId,
      toolName: `solana_rpc.${method}`,
      mcpEquivalent: `JSON-RPC ${method} on ${rpcUrl}`,
      transport: 'SOLANA_MAINNET_RPC',
      status: 'ERROR',
      durationMs,
      summary: `RPC ${method} error ${code}: ${msg}`,
    });
    throw new UpstreamServiceError(`Solana RPC ${method} returned ${code}: ${msg}`, rpcUrl, Number(code));
  }

  const slot = payload?.result?.context?.slot as number | undefined;
  recordTransportLog({
    timestampIso: fetchedAtIso,
    transport: 'SOLANA_MAINNET_RPC',
    method: 'POST',
    endpoint: rpcUrl,
    status: res.status,
    durationMs,
    requestSummary: summary,
    note: slot ? `slot=${slot}` : undefined,
  });
  collector?.add({
    stepId: callId,
    toolName: `solana_rpc.${method}`,
    mcpEquivalent: `JSON-RPC ${method} (${shortAddress(String(params[0] ?? ''))})`,
    transport: 'SOLANA_MAINNET_RPC',
    status: 'OK',
    durationMs,
    summary: `Verified on-chain ${method} at slot #${slot?.toLocaleString('en-US') ?? 'N/A'} (${durationMs}ms).`,
  });

  return {
    result: payload.result as T,
    slot,
    fetchedAtIso,
    callId,
  };
}

export interface McpBridgePriceResponse {
  ok: boolean;
  callId: string;
  fetchedAtIso: string;
  endpoint: string;
  sessionId?: string;
  priceUsd?: number;
  rawPrice?: number | string;
  jsonPath?: string;
  resultText?: string;
  error?: string;
}

/**
 * Parses a Streamable HTTP MCP JSON or SSE payload (`data: {...}`) and strictly validates
 * JSON-RPC errors, MCP `isError`, mint key match, and finite numeric USD price.
 */
export function parseMcpTokenPricePayload(
  rawBody: string,
  mintAddress: string
): { ok: boolean; priceUsd?: number; rawPrice?: number | string; error?: string } {
  const trimmed = rawBody.trim();
  const candidateJsonStrings: string[] = [];

  for (const line of trimmed.split(/\r?\n/)) {
    if (line.startsWith('data:')) {
      candidateJsonStrings.push(line.slice(5).trim());
    }
  }
  if (candidateJsonStrings.length === 0 && trimmed.startsWith('{')) {
    candidateJsonStrings.push(trimmed);
  }

  for (const rawJson of candidateJsonStrings) {
    try {
      const rpcObj = JSON.parse(rawJson) as {
        error?: { message?: string; code?: number };
        result?: {
          isError?: boolean;
          content?: Array<{ type?: string; text?: string }>;
        };
      };
      if (rpcObj.error) {
        return { ok: false, error: `MCP JSON-RPC error: ${rpcObj.error.message || rpcObj.error.code}` };
      }
      if (rpcObj.result?.isError) {
        const errTxt = rpcObj.result.content?.map((c) => c.text).join(' ') || 'MCP tool returned isError=true';
        return { ok: false, error: errTxt };
      }
      const textContent = rpcObj.result?.content?.find((c) => typeof c.text === 'string')?.text;
      if (!textContent) continue;
      const inner = JSON.parse(textContent) as {
        result?: Record<string, { usd?: number | string | null }>;
        [mint: string]: unknown;
      };
      const container = inner.result ?? inner;
      // Solana Base58 mint addresses are strictly case-sensitive — never use .toLowerCase()
      const entry = Object.prototype.hasOwnProperty.call(container, mintAddress)
        ? (container[mintAddress] as { usd?: number | string | null } | undefined)
        : undefined;
      const parsedUsd = parseFinite(entry?.usd);
      if (parsedUsd !== null && entry?.usd !== undefined && entry?.usd !== null) {
        return { ok: true, priceUsd: parsedUsd, rawPrice: entry.usd };
      }
      return { ok: false, error: `MCP response lacked finite numeric usd price for ${mintAddress}` };
    } catch {
      // Try next SSE line if malformed
    }
  }
  return { ok: false, error: 'Unable to parse valid MCP JSON-RPC / SSE payload' };
}

/**
 * Executes an allowlisted read-only CoinGecko MCP query against a user-supplied CORS-enabled
 * Streamable HTTP MCP Bridge URL. Validates JSON-RPC/tool errors and extracts verified price data.
 */
export async function executeOptionalMcpBridgeCall(
  bridgeUrl: string,
  mintAddress: string,
  collector?: RunTraceCollector
): Promise<McpBridgePriceResponse> {
  const cleanUrl = bridgeUrl.trim();
  const callId = `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const fetchedAtIso = new Date().toISOString();
  if (!cleanUrl) {
    return {
      ok: false,
      callId,
      fetchedAtIso,
      endpoint: '',
      error: 'No MCP bridge URL configured',
    };
  }

  const codeSnippet = `async function run(client) { return await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd", include_market_cap: true, include_24hr_vol: true }); }`;
  const started = performance.now();
  try {
    const initRes = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'mintbrief-browser-mcp', version: '5.0.0' },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    const sessionId = initRes.headers.get('mcp-session-id') || '';
    if (!initRes.ok || !sessionId) {
      throw new Error(`MCP initialize returned HTTP ${initRes.status}`);
    }

    const execRes = await fetch(cleanUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': sessionId,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'execute',
          arguments: { code: codeSnippet },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    const text = await execRes.text();
    const durationMs = Math.round(performance.now() - started);
    if (!execRes.ok) {
      throw new Error(`MCP execute returned HTTP ${execRes.status}`);
    }

    const parsed = parseMcpTokenPricePayload(text, mintAddress);
    if (!parsed.ok || parsed.priceUsd === undefined) {
      throw new Error(parsed.error || 'MCP payload lacked numeric price');
    }

    const doneIso = new Date().toISOString();
    recordTransportLog({
      timestampIso: doneIso,
      transport: 'COINGECKO_MCP_STREAMABLE',
      method: 'POST',
      endpoint: cleanUrl,
      status: execRes.status,
      durationMs,
      requestSummary: `MCP tools/call execute [session=${sessionId.slice(0, 12)}...]`,
    });
    collector?.add({
      stepId: callId,
      toolName: 'coingecko_mcp.execute',
      mcpEquivalent: `Live Streamable HTTP MCP (${cleanUrl})`,
      transport: 'COINGECKO_MCP_STREAMABLE',
      status: 'OK',
      durationMs,
      summary: `Live MCP execute HTTP ${execRes.status} supplied $${parsed.priceUsd} (session ${sessionId.slice(0, 10)}...)`,
    });
    return {
      ok: true,
      callId,
      fetchedAtIso: doneIso,
      endpoint: cleanUrl,
      sessionId,
      priceUsd: parsed.priceUsd,
      rawPrice: parsed.rawPrice,
      jsonPath: `result['${mintAddress}'].usd`,
      resultText: text,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    const msg = err instanceof Error ? err.message : 'MCP bridge call failed';
    const errIso = new Date().toISOString();
    recordTransportLog({
      timestampIso: errIso,
      transport: 'COINGECKO_MCP_STREAMABLE',
      method: 'POST',
      endpoint: cleanUrl,
      status: 'ERR',
      durationMs,
      requestSummary: `MCP bridge ${cleanUrl}`,
      note: msg,
    });
    collector?.add({
      stepId: callId,
      toolName: 'coingecko_mcp.execute',
      mcpEquivalent: `Live Streamable HTTP MCP (${cleanUrl})`,
      transport: 'COINGECKO_MCP_STREAMABLE',
      status: 'ERROR',
      durationMs,
      summary: `MCP bridge failed (${msg})`,
    });
    return { ok: false, callId, fetchedAtIso: errIso, endpoint: cleanUrl, error: msg };
  }
}

interface GtSearchPoolsResponse {
  data?: Array<{
    id: string;
    attributes?: {
      address?: string;
      name?: string;
      base_token_price_usd?: string | null;
      fdv_usd?: string | null;
      market_cap_usd?: string | null;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: Array<{
    id: string;
    type: string;
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      decimals?: number;
      image_url?: string | null;
      coingecko_coin_id?: string | null;
    };
  }>;
}

/**
 * Searches Solana pools on GeckoTerminal / CoinGecko Onchain to surface every matching
 * Solana SPL Mint Address for explicit user disambiguation.
 */
export async function searchSolanaCandidates(
  term: string,
  settings: ApiSettings,
  forceFresh = false,
  collector?: RunTraceCollector
): Promise<TokenCandidate[]> {
  const { baseUrl, headers, transport } = getOnchainBase(settings);
  const url = `${baseUrl}/search/pools?query=${encodeURIComponent(term)}&network=solana&include=base_token,quote_token,dex`;

  const { data, fetchedAtIso, callId } = await fetchJsonWithLog<GtSearchPoolsResponse>(
    url,
    transport,
    headers,
    forceFresh,
    {
      collector,
      toolName: 'coingecko_onchain.search_pools',
      mcpEquivalent: `Equivalent MCP: client.onchain.search.getPools({ query: "${term}", network: "solana" })`,
    }
  );

  const includedTokens = new Map<
    string,
    NonNullable<GtSearchPoolsResponse['included']>[number]['attributes']
  >();
  const includedDex = new Map<string, string>();

  for (const item of data.included || []) {
    if (item.type === 'token' && item.attributes) {
      includedTokens.set(item.id, item.attributes);
    } else if (item.type === 'dex' && item.attributes?.name) {
      includedDex.set(item.id, item.attributes.name);
    }
  }

  const byMint = new Map<string, TokenCandidate>();
  const termUpper = term.trim().toUpperCase();

  (data.data || []).forEach((pool, rawPoolIndex) => {
    const baseTokenId = pool.relationships?.base_token?.data?.id || '';
    const tokenMeta = includedTokens.get(baseTokenId);
    const mintAddress = tokenMeta?.address || baseTokenId.replace(/^solana_/, '');
    if (!isValidSolanaAddress(mintAddress)) return;

    const reserveUsd = parseFinite(pool.attributes?.reserve_in_usd);
    const existing = byMint.get(mintAddress);
    if (existing && (existing.reserveUsd ?? -1) >= (reserveUsd ?? -1)) {
      return;
    }

    const symbol = decodeHtmlEntities(
      tokenMeta?.symbol || pool.attributes?.name?.split('/')[0]?.trim() || 'UNKNOWN'
    );
    const name = decodeHtmlEntities(tokenMeta?.name || symbol);
    const dexId = pool.relationships?.dex?.data?.id || '';
    const topDexName = includedDex.get(dexId) || dexId || null;

    const exactSymbolMatch = symbol.toUpperCase() === termUpper;
    const nameOrSymbolContains =
      symbol.toUpperCase().includes(termUpper) || name.toUpperCase().includes(termUpper);
    const matchType: TokenCandidate['matchType'] = exactSymbolMatch
      ? 'EXACT_SYMBOL'
      : nameOrSymbolContains
        ? 'NAME_CONTAINS'
        : 'FUZZY_MATCH';
    const matchReason = exactSymbolMatch
      ? `Exact symbol "${symbol}" on Solana (${topDexName || 'DEX'})`
      : nameOrSymbolContains
        ? `Related name/symbol match "${symbol}" on Solana (${topDexName || 'DEX'})`
        : `Fuzzy pool match "${symbol}" on Solana (${topDexName || 'DEX'})`;

    const authUnknown: AuthorityStatus = 'UNKNOWN';
    byMint.set(mintAddress, {
      mintAddress,
      symbol,
      name,
      coingeckoCoinId: tokenMeta?.coingecko_coin_id ?? null,
      imageUrl: tokenMeta?.image_url ?? null,
      decimals: tokenMeta?.decimals ?? null,
      priceUsd: parseFinite(pool.attributes?.base_token_price_usd),
      change24hPct: parseFinite(pool.attributes?.price_change_percentage?.h24),
      marketCapUsd: parseFinite(pool.attributes?.market_cap_usd),
      fdvUsd: parseFinite(pool.attributes?.fdv_usd),
      reserveUsd,
      volume24hUsd: parseFinite(pool.attributes?.volume_usd?.h24),
      topPoolAddress: pool.attributes?.address ?? null,
      topPoolName: pool.attributes?.name ?? null,
      topDexName,
      mintAuthorityStatus: authUnknown,
      freezeAuthorityStatus: authUnknown,
      matchReason,
      matchType,
      rawPoolIndex,
      searchTransport: transport,
      searchCallId: callId,
      searchEndpoint: url,
      searchFetchedAtIso: fetchedAtIso,
      searchFallbackNote: 'Pool discovery executed via CoinGecko Onchain REST (MCP search bridge not invoked)',
    });
  });

  return Array.from(byMint.values()).sort((a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1));
}

interface GtTokenResponse {
  data?: {
    id: string;
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      decimals?: number;
      image_url?: string | null;
      coingecko_coin_id?: string | null;
      total_supply?: string | null;
      normalized_total_supply?: string | null;
      price_usd?: string | null;
      fdv_usd?: string | null;
      market_cap_usd?: string | null;
      total_reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
    };
  };
  included?: Array<{
    id: string;
    type: string;
    attributes?: {
      address?: string;
      name?: string;
      pool_created_at?: string | null;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
    };
    relationships?: {
      dex?: { data?: { id?: string } };
    };
  }>;
}

export async function fetchLiveTokenSnapshot(
  mintAddress: string,
  settings: ApiSettings,
  forceFresh = false,
  collector?: RunTraceCollector
): Promise<NormalizedTokenSnapshot> {
  if (!isValidSolanaAddress(mintAddress)) {
    throw new UpstreamServiceError(`Invalid Solana Base58 mint address: ${mintAddress}`, 'validation');
  }

  const { baseUrl, headers, transport } = getOnchainBase(settings);
  const tokenUrl = `${baseUrl}/networks/solana/tokens/${mintAddress}?include=top_pools`;
  const mcpTokenSnippet = `await client.onchain.networks.tokens.getAddress({ network: "solana", address: "${mintAddress}", include: "top_pools" })`;
  const {
    data: gtPayload,
    fetchedAtIso: gtTime,
    callId: gtCallId,
  } = await fetchJsonWithLog<GtTokenResponse>(tokenUrl, transport, headers, forceFresh, {
    collector,
    toolName: 'coingecko_onchain.tokens.get_address',
    mcpEquivalent: `Equivalent MCP: ${mcpTokenSnippet}`,
  });

  const attrs = gtPayload.data?.attributes;
  if (!attrs) {
    throw new UpstreamServiceError(
      `CoinGecko/GeckoTerminal did not return token attributes for Solana mint ${mintAddress}.`,
      tokenUrl,
      404
    );
  }

  const sanitizedTokenReq = redactRequestSummary(`GET ${tokenUrl}`);

  // Record original rawPoolIndex in included[] BEFORE sorting by reserve!
  const topPools: PoolLiquidityEntry[] = [];
  (gtPayload.included || []).forEach((item, rawPoolIndex) => {
    if (item.type !== 'pool' || !item.attributes) return;
    topPools.push({
      poolAddress: item.attributes.address || item.id.replace(/^solana_/, ''),
      pairName: decodeHtmlEntities(item.attributes.name || 'POOL'),
      dexName: item.relationships?.dex?.data?.id || 'solana-dex',
      reserveUsd: parseFinite(item.attributes.reserve_in_usd),
      volume24hUsd: parseFinite(item.attributes.volume_usd?.h24),
      priceChange24hPct: parseFinite(item.attributes.price_change_percentage?.h24),
      poolCreatedAt: item.attributes.pool_created_at ?? null,
      endpoint: tokenUrl,
      fetchedAtIso: gtTime,
      rawPoolIndex,
    });
  });
  topPools.sort((a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1));

  const primaryPool = topPools[0];
  const primaryPoolChange24h = primaryPool?.priceChange24hPct ?? null;

  // CoinGecko v3 simple/token_price enrichment: invoke when API key is configured,
  // or when GeckoTerminal omitted price, mapped market cap, or 24h change (subject to burst cooldown).
  const cgBase = getCgV3Base(settings);
  const simpleUrl = `${cgBase.baseUrl}/simple/token_price/solana?contract_addresses=${mintAddress}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true`;
  let cgSimplePrice: Record<string, Record<string, number | null>> | null = null;
  let cgSimpleTime = gtTime;
  let cgSimpleCallId: string | undefined;
  let cgSimpleError: string | undefined;

  const needsCgSimpleEnrichment =
    Boolean(settings.coingeckoApiKey.trim()) ||
    parseFinite(attrs.price_usd) === null ||
    (parseFinite(attrs.market_cap_usd) === null && Boolean(attrs.coingecko_coin_id)) ||
    primaryPoolChange24h === null;

  if (needsCgSimpleEnrichment && (settings.coingeckoApiKey.trim() || Date.now() >= cgSimpleCooldownUntil)) {
    try {
      const simpleRes = await fetchJsonWithLog<Record<string, Record<string, number | null>>>(
        simpleUrl,
        'COINGECKO_API_V3',
        cgBase.headers,
        forceFresh,
        {
          collector,
          toolName: 'coingecko_v3.simple_token_price',
          mcpEquivalent: `Equivalent MCP: client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd" })`,
        },
        1
      );
      cgSimplePrice = simpleRes.data;
      cgSimpleTime = simpleRes.fetchedAtIso;
      cgSimpleCallId = simpleRes.callId;
    } catch (err) {
      if (!settings.coingeckoApiKey.trim()) {
        cgSimpleCooldownUntil = Date.now() + 120_000;
      }
      cgSimpleError = err instanceof Error ? err.message : 'CoinGecko simple price unavailable';
    }
  }

  // Case-sensitive exact Solana mint key lookup on CoinGecko v3 simple price
  const simpleEntry =
    cgSimplePrice && Object.prototype.hasOwnProperty.call(cgSimplePrice, mintAddress)
      ? cgSimplePrice[mintAddress]
      : undefined;

  // Optional live MCP bridge call: if configured & successful, its response ACTUALLY supplies priceObs!
  let mcpPriceRes: McpBridgePriceResponse | null = null;
  if (settings.coingeckoMcpBridgeUrl.trim()) {
    mcpPriceRes = await executeOptionalMcpBridgeCall(
      settings.coingeckoMcpBridgeUrl,
      mintAddress,
      collector
    );
  }

  // Live Solana Mainnet RPC verification — decouple supply/decimals from authorityFieldsPresent!
  const rpcUrl = settings.solanaRpcUrl.trim() || DEFAULT_SOLANA_RPC;
  let mintAuthVal: string | null = null;
  let freezeAuthVal: string | null = null;
  let authorityFieldsPresent = false;
  let rpcSupplyUiVal: number | null = null;
  let rpcSupplyRawAtomic: string | null = null;
  let rpcDecimalsVal: number | null = null;
  let rpcSlot: number | undefined;
  let rpcTime = gtTime;
  let rpcCallId: string | undefined;
  let rpcAuthError: string | undefined;

  try {
    const accRes = await solanaRpcCall<{
      context: { slot: number };
      value: {
        data?: {
          parsed?: {
            info?: {
              decimals?: number;
              freezeAuthority?: string | null;
              mintAuthority?: string | null;
              supply?: string;
            };
          };
        };
      } | null;
    }>(rpcUrl, 'getAccountInfo', [mintAddress, { encoding: 'jsonParsed' }], collector);

    rpcSlot = accRes.slot;
    rpcTime = accRes.fetchedAtIso;
    rpcCallId = accRes.callId;
    const parsedInfo = accRes.result?.value?.data?.parsed?.info;
    if (parsedInfo) {
      authorityFieldsPresent =
        Object.prototype.hasOwnProperty.call(parsedInfo, 'mintAuthority') &&
        Object.prototype.hasOwnProperty.call(parsedInfo, 'freezeAuthority');
      mintAuthVal = authorityFieldsPresent ? (parsedInfo.mintAuthority ?? null) : null;
      freezeAuthVal = authorityFieldsPresent ? (parsedInfo.freezeAuthority ?? null) : null;
      if (!authorityFieldsPresent) {
        rpcAuthError = `Solana RPC parsed account for ${shortAddress(mintAddress)} lacked explicit mintAuthority/freezeAuthority keys.`;
      }
      if (typeof parsedInfo.decimals === 'number') {
        rpcDecimalsVal = parsedInfo.decimals;
      }
      if (parsedInfo.supply && rpcDecimalsVal !== null) {
        rpcSupplyRawAtomic = parsedInfo.supply;
        const scaled = Number(parsedInfo.supply) / Math.pow(10, rpcDecimalsVal);
        if (Number.isFinite(scaled)) rpcSupplyUiVal = scaled;
      }
    } else {
      rpcAuthError = `Solana RPC returned unparsed or null account for ${shortAddress(mintAddress)}`;
    }
  } catch (err) {
    rpcAuthError = err instanceof Error ? err.message : 'Solana RPC account inspection failed';
  }

  let top10SharePct: number | null = null;
  let top10Raw: string | null = null;
  let top10Time = rpcTime;
  let top10Slot = rpcSlot;
  let top10CallId = rpcCallId;
  let top10Error: string | undefined;

  const isCustomRpc =
    rpcUrl !== 'https://solana-rpc.publicnode.com' &&
    rpcUrl !== 'https://api.mainnet-beta.solana.com';

  if (isCustomRpc) {
    if (!rpcSupplyRawAtomic || !/^\d+$/.test(rpcSupplyRawAtomic) || BigInt(rpcSupplyRawAtomic) <= 0n) {
      top10Error = 'Solana RPC mint supply unavailable or zero; refused Top-10 holder concentration.';
    } else {
      try {
        const largest = await solanaRpcCall<{
          context: { slot: number };
          value?: Array<{ amount?: string; uiAmount?: number | null }>;
        }>(rpcUrl, 'getTokenLargestAccounts', [mintAddress], collector);
        top10Time = largest.fetchedAtIso;
        top10Slot = largest.slot ?? rpcSlot;
        top10CallId = largest.callId;
        const accounts = largest.result?.value || [];
        const top10Slice = accounts.slice(0, 10);
        if (top10Slice.length === 0) {
          top10Error = 'Solana RPC returned empty largest accounts list.';
        } else if (top10Slice.some((row) => !row.amount || !/^\d+$/.test(row.amount))) {
          top10Error = 'Solana RPC largest accounts included missing atomic balance; refused partial sum.';
        } else {
          const totalSupplyAtomic = BigInt(rpcSupplyRawAtomic);
          const topSumAtomic = top10Slice.reduce((acc, row) => acc + BigInt(row.amount!), 0n);
          if (topSumAtomic > totalSupplyAtomic) {
            top10Error = `Inconsistent Top-10 atomic sum (${topSumAtomic.toString()}) exceeds RPC mint supply (${totalSupplyAtomic.toString()}) — refused instead of clamped.`;
          } else {
            const basisPoints = Number((topSumAtomic * 10_000n) / totalSupplyAtomic);
            top10SharePct = basisPoints / 100;
            top10Raw = `${topSumAtomic.toString()} / ${totalSupplyAtomic.toString()} (atomic)`;
          }
        }
      } catch (err) {
        top10Error = err instanceof Error ? err.message : 'Solana RPC getTokenLargestAccounts unavailable';
      }
    }
  } else {
    top10Error =
      'Indexed holder distribution requires a custom Solana RPC endpoint in Transport & MCP; omitted rather than estimated.';
  }

  // Whole-observation selection: Live MCP Bridge takes priority when configured & verified;
  // when MCP bridge fails, report accurately WHICH REST source supplied price (or that neither did).
  const gtPriceVal = parseFinite(attrs.price_usd);
  const cgSimplePriceVal = parseFinite(simpleEntry?.usd);
  const mcpFailedPrefix = mcpPriceRes ? `MCP failed (${mcpPriceRes.error}) → ` : '';
  const priceObs: FieldObservation<number> =
    mcpPriceRes && mcpPriceRes.ok && mcpPriceRes.priceUsd !== undefined
      ? {
          value: mcpPriceRes.priceUsd,
          rawValue: mcpPriceRes.rawPrice ?? mcpPriceRes.priceUsd,
          sourceTransport: 'COINGECKO_MCP_STREAMABLE',
          endpoint: mcpPriceRes.endpoint,
          jsonPath: mcpPriceRes.jsonPath || `result['${mintAddress}'].usd`,
          fetchedAtIso: mcpPriceRes.fetchedAtIso,
          requestSummary: `MCP tools/call execute [session=${mcpPriceRes.sessionId?.slice(0, 10)}...]`,
          mcpEquivalentSnippet: `await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd" })`,
          sourceToolCallId: mcpPriceRes.callId,
          mcpExecutionNote: `Executed live Streamable HTTP MCP (session ${mcpPriceRes.sessionId})`,
        }
      : gtPriceVal !== null
        ? {
            value: gtPriceVal,
            rawValue: attrs.price_usd ?? null,
            sourceTransport: transport,
            endpoint: tokenUrl,
            jsonPath: 'data.attributes.price_usd',
            fetchedAtIso: gtTime,
            requestSummary: sanitizedTokenReq,
            mcpEquivalentSnippet: mcpTokenSnippet,
            sourceToolCallId: gtCallId,
            mcpExecutionNote: mcpPriceRes
              ? `${mcpFailedPrefix}${transport} REST supplied price`
              : 'REST mode · MCP not run in CORS browser',
          }
        : cgSimplePriceVal !== null
          ? {
              value: cgSimplePriceVal,
              rawValue: simpleEntry?.usd ?? null,
              sourceTransport: 'COINGECKO_API_V3',
              endpoint: simpleUrl,
              jsonPath: `['${mintAddress}'].usd`,
              fetchedAtIso: cgSimpleTime,
              requestSummary: redactRequestSummary(`GET ${simpleUrl}`),
              mcpEquivalentSnippet: `await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd" })`,
              sourceToolCallId: cgSimpleCallId,
              mcpExecutionNote: mcpPriceRes
                ? `${mcpFailedPrefix}COINGECKO_API_V3 REST supplied price`
                : 'REST mode · MCP not run in CORS browser',
            }
          : {
              value: null,
              rawValue: null,
              sourceTransport: transport,
              endpoint: tokenUrl,
              jsonPath: 'data.attributes.price_usd',
              fetchedAtIso: gtTime,
              requestSummary: sanitizedTokenReq,
              mcpEquivalentSnippet: mcpTokenSnippet,
              sourceToolCallId: gtCallId,
              errorNote: mcpPriceRes
                ? `${mcpFailedPrefix}neither GeckoTerminal nor CoinGecko v3 returned a price`
                : 'Neither GeckoTerminal nor CoinGecko v3 returned a price',
              mcpExecutionNote: mcpPriceRes
                ? `${mcpFailedPrefix}no REST price returned`
                : 'REST mode · MCP not run in CORS browser',
            };

  const gtMcapVal = parseFinite(attrs.market_cap_usd);
  const cgSimpleMcapVal = parseFinite(simpleEntry?.usd_market_cap);
  const useCgSimpleForMcap = gtMcapVal === null && cgSimpleMcapVal !== null;
  const marketCapObs: FieldObservation<number> = useCgSimpleForMcap
    ? {
        value: cgSimpleMcapVal,
        rawValue: simpleEntry?.usd_market_cap ?? null,
        sourceTransport: 'COINGECKO_API_V3',
        endpoint: simpleUrl,
        jsonPath: `['${mintAddress}'].usd_market_cap`,
        fetchedAtIso: cgSimpleTime,
        requestSummary: redactRequestSummary(`GET ${simpleUrl}`),
        mcpEquivalentSnippet: `await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd", include_market_cap: true })`,
        sourceToolCallId: cgSimpleCallId,
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      }
    : {
        value: gtMcapVal,
        rawValue: attrs.market_cap_usd ?? null,
        sourceTransport: transport,
        endpoint: tokenUrl,
        jsonPath: 'data.attributes.market_cap_usd',
        fetchedAtIso: gtTime,
        requestSummary: sanitizedTokenReq,
        mcpEquivalentSnippet: mcpTokenSnippet,
        sourceToolCallId: gtCallId,
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      };

  const gtVolVal = parseFinite(attrs.volume_usd?.h24);
  const cgSimpleVolVal = parseFinite(simpleEntry?.usd_24h_vol);
  const useCgSimpleForVol = gtVolVal === null && cgSimpleVolVal !== null;
  const volumeObs: FieldObservation<number> = useCgSimpleForVol
    ? {
        value: cgSimpleVolVal,
        rawValue: simpleEntry?.usd_24h_vol ?? null,
        sourceTransport: 'COINGECKO_API_V3',
        endpoint: simpleUrl,
        jsonPath: `['${mintAddress}'].usd_24h_vol`,
        fetchedAtIso: cgSimpleTime,
        requestSummary: redactRequestSummary(`GET ${simpleUrl}`),
        mcpEquivalentSnippet: `await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd", include_24hr_vol: true })`,
        sourceToolCallId: cgSimpleCallId,
        scopeNote: 'GLOBAL_AGGREGATE',
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      }
    : {
        value: gtVolVal,
        rawValue: attrs.volume_usd?.h24 ?? null,
        sourceTransport: transport,
        endpoint: tokenUrl,
        jsonPath: 'data.attributes.volume_usd.h24',
        fetchedAtIso: gtTime,
        requestSummary: sanitizedTokenReq,
        mcpEquivalentSnippet: mcpTokenSnippet,
        sourceToolCallId: gtCallId,
        scopeNote: 'SOLANA_DEX',
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      };

  const cgSimpleChangeVal = parseFinite(simpleEntry?.usd_24h_change);
  const useCgSimpleForChange = cgSimpleChangeVal !== null;
  const changeObs: FieldObservation<number> = useCgSimpleForChange
    ? {
        value: cgSimpleChangeVal,
        rawValue: simpleEntry?.usd_24h_change ?? null,
        sourceTransport: 'COINGECKO_API_V3',
        endpoint: simpleUrl,
        jsonPath: `['${mintAddress}'].usd_24h_change`,
        fetchedAtIso: cgSimpleTime,
        requestSummary: redactRequestSummary(`GET ${simpleUrl}`),
        mcpEquivalentSnippet: `await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd", include_24hr_change: true })`,
        sourceToolCallId: cgSimpleCallId,
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      }
    : {
        value: primaryPoolChange24h,
        rawValue: primaryPoolChange24h,
        sourceTransport: transport,
        endpoint: tokenUrl,
        jsonPath: primaryPool
          ? `included[${primaryPool.rawPoolIndex}].attributes.price_change_percentage.h24`
          : 'included[0].attributes.price_change_percentage.h24',
        fetchedAtIso: gtTime,
        requestSummary: sanitizedTokenReq,
        mcpEquivalentSnippet: mcpTokenSnippet,
        sourceToolCallId: gtCallId,
        errorNote: primaryPoolChange24h === null ? cgSimpleError : undefined,
        mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
      };

  // Decoupled supply & decimals whole-observation selection (independent of authorityFieldsPresent!)
  const gtDecimalsVal = attrs.decimals ?? null;
  const decimalsObs: FieldObservation<number> =
    rpcDecimalsVal !== null
      ? {
          value: rpcDecimalsVal,
          rawValue: rpcDecimalsVal,
          sourceTransport: 'SOLANA_MAINNET_RPC',
          endpoint: rpcUrl,
          jsonPath: 'result.value.data.parsed.info.decimals',
          fetchedAtIso: rpcTime,
          solanaSlot: rpcSlot,
          requestSummary: `POST ${rpcUrl} method=getAccountInfo`,
          mcpEquivalentSnippet: '// Verified directly via Solana RPC getAccountInfo (jsonParsed)',
          sourceToolCallId: rpcCallId,
          scopeNote: 'SOLANA_ONCHAIN',
        }
      : {
          value: gtDecimalsVal,
          rawValue: gtDecimalsVal,
          sourceTransport: transport,
          endpoint: tokenUrl,
          jsonPath: 'data.attributes.decimals',
          fetchedAtIso: gtTime,
          requestSummary: sanitizedTokenReq,
          mcpEquivalentSnippet: mcpTokenSnippet,
          sourceToolCallId: gtCallId,
        };

  const gtSupplyVal = parseFinite(attrs.normalized_total_supply);
  const supplyObs: FieldObservation<number> =
    rpcSupplyUiVal !== null && rpcSupplyRawAtomic !== null
      ? {
          value: rpcSupplyUiVal,
          rawValue: `${rpcSupplyRawAtomic} (decimals=${rpcDecimalsVal})`,
          sourceTransport: 'SOLANA_MAINNET_RPC',
          endpoint: rpcUrl,
          jsonPath: 'result.value.data.parsed.info.supply',
          fetchedAtIso: rpcTime,
          solanaSlot: rpcSlot,
          requestSummary: `POST ${rpcUrl} method=getAccountInfo`,
          mcpEquivalentSnippet: '// Verified directly via Solana RPC getAccountInfo (jsonParsed)',
          sourceToolCallId: rpcCallId,
          scopeNote: 'SOLANA_ONCHAIN',
        }
      : {
          value: gtSupplyVal,
          rawValue: attrs.normalized_total_supply ?? attrs.total_supply ?? null,
          sourceTransport: transport,
          endpoint: tokenUrl,
          jsonPath: 'data.attributes.normalized_total_supply',
          fetchedAtIso: gtTime,
          requestSummary: sanitizedTokenReq,
          mcpEquivalentSnippet: mcpTokenSnippet,
          sourceToolCallId: gtCallId,
        };

  const fdvVal = parseFinite(attrs.fdv_usd);
  const reserveVal = parseFinite(attrs.total_reserve_in_usd);

  return {
    mintAddress,
    symbol: decodeHtmlEntities(attrs.symbol || 'UNKNOWN'),
    name: decodeHtmlEntities(attrs.name || attrs.symbol || mintAddress),
    coingeckoCoinId: attrs.coingecko_coin_id ?? null,
    imageUrl: attrs.image_url ?? null,
    decimals: decimalsObs,
    priceUsd: priceObs,
    change24hPct: changeObs,
    marketCapUsd: marketCapObs,
    fdvUsd: {
      value: fdvVal,
      rawValue: attrs.fdv_usd ?? null,
      sourceTransport: transport,
      endpoint: tokenUrl,
      jsonPath: 'data.attributes.fdv_usd',
      fetchedAtIso: gtTime,
      requestSummary: sanitizedTokenReq,
      mcpEquivalentSnippet: mcpTokenSnippet,
      sourceToolCallId: gtCallId,
      mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
    },
    reserveUsd: {
      value: reserveVal,
      rawValue: attrs.total_reserve_in_usd ?? null,
      sourceTransport: transport,
      endpoint: tokenUrl,
      jsonPath: 'data.attributes.total_reserve_in_usd',
      fetchedAtIso: gtTime,
      requestSummary: sanitizedTokenReq,
      mcpEquivalentSnippet: mcpTokenSnippet,
      sourceToolCallId: gtCallId,
      scopeNote: 'SOLANA_DEX',
      mcpExecutionNote: 'REST mode · MCP not run in CORS browser',
    },
    volume24hUsd: volumeObs,
    totalSupplyUi: supplyObs,
    mintAuthority: {
      value: mintAuthVal,
      rawValue: mintAuthVal,
      sourceTransport: 'SOLANA_MAINNET_RPC',
      endpoint: rpcUrl,
      jsonPath: 'result.value.data.parsed.info.mintAuthority',
      fetchedAtIso: rpcTime,
      solanaSlot: rpcSlot,
      requestSummary: `POST ${rpcUrl} method=getAccountInfo params=["${mintAddress}"]`,
      mcpEquivalentSnippet: `// Verified directly via Solana RPC getAccountInfo (jsonParsed)`,
      sourceToolCallId: rpcCallId,
      errorNote: rpcAuthError,
      scopeNote: 'SOLANA_ONCHAIN',
    },
    freezeAuthority: {
      value: freezeAuthVal,
      rawValue: freezeAuthVal,
      sourceTransport: 'SOLANA_MAINNET_RPC',
      endpoint: rpcUrl,
      jsonPath: 'result.value.data.parsed.info.freezeAuthority',
      fetchedAtIso: rpcTime,
      solanaSlot: rpcSlot,
      requestSummary: `POST ${rpcUrl} method=getAccountInfo params=["${mintAddress}"]`,
      mcpEquivalentSnippet: `// Verified directly via Solana RPC getAccountInfo (jsonParsed)`,
      sourceToolCallId: rpcCallId,
      errorNote: rpcAuthError,
      scopeNote: 'SOLANA_ONCHAIN',
    },
    authorityFieldsPresent,
    top10ConcentrationPct: {
      value: top10SharePct,
      rawValue: top10Raw,
      sourceTransport: 'SOLANA_MAINNET_RPC',
      endpoint: rpcUrl,
      jsonPath: 'result.value[0..9].amount / parsed.info.supply (atomic)',
      fetchedAtIso: top10Time,
      solanaSlot: top10Slot,
      requestSummary: `POST ${rpcUrl} method=getTokenLargestAccounts params=["${mintAddress}"]`,
      mcpEquivalentSnippet: `// Top-10 concentration verified on Solana Mainnet RPC`,
      sourceToolCallId: top10CallId,
      errorNote: top10Error,
      scopeNote: 'SOLANA_ONCHAIN',
    },
    topPools,
  };
}

export async function fetchSolanaWalletHolding(
  walletAddress: string,
  mintAddress: string,
  priceUsd: number | null,
  settings: ApiSettings
): Promise<WalletHoldingProof> {
  if (!isValidSolanaAddress(walletAddress)) {
    throw new UpstreamServiceError('Invalid Base58 Solana wallet address.', 'validation');
  }
  const rpcUrl = settings.solanaRpcUrl.trim() || DEFAULT_SOLANA_RPC;
  const { result, slot, fetchedAtIso } = await solanaRpcCall<{
    context: { slot: number };
    value: Array<{
      account: {
        data?: {
          parsed?: {
            info?: {
              tokenAmount?: {
                amount: string;
                decimals: number;
                uiAmount: number | null;
                uiAmountString?: string;
              };
            };
          };
        };
      };
    }>;
  }>(rpcUrl, 'getTokenAccountsByOwner', [
    walletAddress.trim(),
    { mint: mintAddress },
    { encoding: 'jsonParsed' },
  ]);

  let totalRaw = 0n;
  let decimals = 0;
  let totalUi = 0;

  for (const row of result.value || []) {
    const ta = row.account?.data?.parsed?.info?.tokenAmount;
    if (ta) {
      decimals = ta.decimals;
      try {
        totalRaw += BigInt(ta.amount || '0');
      } catch {
        // Fallback if malformed raw string
      }
      if (ta.uiAmount !== null && ta.uiAmount !== undefined) {
        totalUi += ta.uiAmount;
      } else if (ta.uiAmountString) {
        const parsed = Number(ta.uiAmountString);
        if (Number.isFinite(parsed)) totalUi += parsed;
      }
    }
  }

  if (totalRaw > 0n && decimals >= 0) {
    totalUi = Number(totalRaw) / Math.pow(10, decimals);
  }

  const usdValue = priceUsd !== null && Number.isFinite(priceUsd) ? totalUi * priceUsd : null;

  return {
    walletAddress: walletAddress.trim(),
    mintAddress,
    uiAmount: totalUi,
    rawAmount: totalRaw.toString(),
    decimals,
    usdValue,
    slot: slot ?? result.context.slot,
    endpoint: rpcUrl,
    fetchedAtIso,
    refusalNote:
      priceUsd === null
        ? 'Refused USD valuation: spot price from CoinGecko is null/missing.'
        : undefined,
  };
}
