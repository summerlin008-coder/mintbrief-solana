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

export function createRunTraceCollector(): RunTraceCollector {
  const steps: AgentTraceStep[] = [];
  return {
    steps,
    add(step) {
      steps.push({ ...step, order: steps.length + 1 });
      return step.stepId;
    },
  };
}

const DEFAULT_SOLANA_RPC =
  import.meta.env.VITE_SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';

const CACHE_TTL_MS = 45_000;
const responseCache = new Map<string, { expiresAt: number; data: unknown; fetchedAtIso: string }>();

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
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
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
  }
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
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
      break;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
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

/**
 * Optional browser execution through a user-supplied CORS-enabled CoinGecko MCP Bridge URL.
 * Returns null cleanly when no bridge URL is configured, never faking Streamable HTTP MCP in-browser.
 */
export async function executeOptionalMcpBridgeCall(
  bridgeUrl: string,
  codeSnippet: string,
  collector?: RunTraceCollector
): Promise<{ ok: boolean; resultText?: string; sessionId?: string; error?: string }> {
  const cleanUrl = bridgeUrl.trim();
  if (!cleanUrl) return { ok: false, error: 'No MCP bridge URL configured' };

  const started = performance.now();
  const callId = `mcp-${Date.now().toString(36)}`;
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
          clientInfo: { name: 'mintbrief-browser-mcp', version: '4.0.0' },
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
    recordTransportLog({
      timestampIso: new Date().toISOString(),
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
      status: execRes.ok ? 'OK' : 'ERROR',
      durationMs,
      summary: `Live MCP execute HTTP ${execRes.status} (session ${sessionId.slice(0, 10)}...)`,
    });
    return { ok: execRes.ok, resultText: text, sessionId };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    const msg = err instanceof Error ? err.message : 'MCP bridge call failed';
    recordTransportLog({
      timestampIso: new Date().toISOString(),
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
      summary: `MCP bridge error: ${msg}`,
    });
    return { ok: false, error: msg };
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

  const { data, fetchedAtIso } = await fetchJsonWithLog<GtSearchPoolsResponse>(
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
    const matchType = exactSymbolMatch ? 'EXACT_SYMBOL' : 'FUZZY_MATCH';
    const matchReason = exactSymbolMatch
      ? `Exact symbol "${symbol}" on Solana (${topDexName || 'DEX'})`
      : `Fuzzy pool search match "${symbol}" on Solana (${topDexName || 'DEX'})`;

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
      searchEndpoint: url,
      searchFetchedAtIso: fetchedAtIso,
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

  // CoinGecko v3 simple/token_price enrichment for 24h change & canonical MCAP
  const cgBase = getCgV3Base(settings);
  const simpleUrl = `${cgBase.baseUrl}/simple/token_price/solana?contract_addresses=${mintAddress}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true`;
  let cgSimplePrice: Record<string, Record<string, number | null>> | null = null;
  let cgSimpleTime = gtTime;
  let cgSimpleCallId: string | undefined;
  let cgSimpleError: string | undefined;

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
      }
    );
    cgSimplePrice = simpleRes.data;
    cgSimpleTime = simpleRes.fetchedAtIso;
    cgSimpleCallId = simpleRes.callId;
  } catch (err) {
    cgSimpleError = err instanceof Error ? err.message : 'CoinGecko simple price unavailable';
  }

  const simpleEntry = cgSimplePrice?.[mintAddress] || cgSimplePrice?.[mintAddress.toLowerCase()];

  // Optional live MCP bridge call if user configured a CORS-enabled Streamable HTTP bridge
  if (settings.coingeckoMcpBridgeUrl.trim()) {
    await executeOptionalMcpBridgeCall(
      settings.coingeckoMcpBridgeUrl,
      `async function run(client) { return await client.simple.tokenPrice.getID("solana", { contract_addresses: "${mintAddress}", vs_currencies: "usd", include_market_cap: true }); }`,
      collector
    );
  }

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

  // Live Solana Mainnet RPC verification for Mint Authority, Freeze Authority, Supply & Slot
  const rpcUrl = settings.solanaRpcUrl.trim() || DEFAULT_SOLANA_RPC;
  let mintAuthVal: string | null = null;
  let freezeAuthVal: string | null = null;
  let authorityFieldsPresent = false;
  let supplyUiVal: number | null = parseFinite(attrs.normalized_total_supply);
  let decimalsVal: number | null = attrs.decimals ?? null;
  let rpcSlot: number | undefined;
  let rpcTime = gtTime;
  let rpcCallId: string | undefined;
  let rpcError: string | undefined;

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
        rpcError = `Solana RPC parsed account for ${shortAddress(mintAddress)} lacked explicit mintAuthority/freezeAuthority keys.`;
      }
      if (typeof parsedInfo.decimals === 'number') decimalsVal = parsedInfo.decimals;
      if (parsedInfo.supply && decimalsVal !== null) {
        supplyUiVal = Number(parsedInfo.supply) / Math.pow(10, decimalsVal);
      }
    } else {
      rpcError = `Solana RPC returned unparsed or null account for ${shortAddress(mintAddress)}`;
    }
  } catch (err) {
    rpcError = err instanceof Error ? err.message : 'Solana RPC account inspection failed';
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
    try {
      const largest = await solanaRpcCall<{
        context: { slot: number };
        value?: Array<{ uiAmount?: number | null }>;
      }>(rpcUrl, 'getTokenLargestAccounts', [mintAddress], collector);
      top10Time = largest.fetchedAtIso;
      top10Slot = largest.slot ?? rpcSlot;
      top10CallId = largest.callId;
      const accounts = largest.result?.value || [];
      if (accounts.length > 0 && supplyUiVal && supplyUiVal > 0) {
        const topSum = accounts.slice(0, 10).reduce((acc, row) => acc + (row.uiAmount || 0), 0);
        top10SharePct = Math.min(100, (topSum / supplyUiVal) * 100);
        top10Raw = `${topSum.toFixed(2)} / ${supplyUiVal.toFixed(2)}`;
      } else {
        top10Error = 'Solana RPC returned empty largest accounts list or zero supply.';
      }
    } catch (err) {
      top10Error = err instanceof Error ? err.message : 'Solana RPC getTokenLargestAccounts unavailable';
    }
  } else {
    top10Error =
      'Indexed holder distribution requires a custom Solana RPC endpoint in Transport & MCP; omitted rather than estimated.';
  }

  // Whole-observation selection (never mix value from fallback A with endpoint/jsonPath from primary B!)
  const gtPriceVal = parseFinite(attrs.price_usd);
  const cgSimplePriceVal = parseFinite(simpleEntry?.usd);
  const useCgSimpleForPrice = gtPriceVal === null && cgSimplePriceVal !== null;
  const priceObs: FieldObservation<number> = useCgSimpleForPrice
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
      }
    : {
        value: gtPriceVal,
        rawValue: attrs.price_usd ?? null,
        sourceTransport: transport,
        endpoint: tokenUrl,
        jsonPath: 'data.attributes.price_usd',
        fetchedAtIso: gtTime,
        requestSummary: sanitizedTokenReq,
        mcpEquivalentSnippet: mcpTokenSnippet,
        sourceToolCallId: gtCallId,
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
      };

  const fdvVal = parseFinite(attrs.fdv_usd);
  const reserveVal = parseFinite(attrs.total_reserve_in_usd);

  return {
    mintAddress,
    symbol: decodeHtmlEntities(attrs.symbol || 'UNKNOWN'),
    name: decodeHtmlEntities(attrs.name || attrs.symbol || mintAddress),
    coingeckoCoinId: attrs.coingecko_coin_id ?? null,
    imageUrl: attrs.image_url ?? null,
    decimals: {
      value: decimalsVal,
      rawValue: decimalsVal,
      sourceTransport: rpcError ? transport : 'SOLANA_MAINNET_RPC',
      endpoint: rpcError ? tokenUrl : rpcUrl,
      jsonPath: rpcError ? 'data.attributes.decimals' : 'result.value.data.parsed.info.decimals',
      fetchedAtIso: rpcError ? gtTime : rpcTime,
      solanaSlot: rpcSlot,
      requestSummary: rpcError ? sanitizedTokenReq : `POST ${rpcUrl} method=getAccountInfo`,
      mcpEquivalentSnippet: mcpTokenSnippet,
      sourceToolCallId: rpcError ? gtCallId : rpcCallId,
      scopeNote: 'SOLANA_ONCHAIN',
    },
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
    },
    volume24hUsd: volumeObs,
    totalSupplyUi: {
      value: supplyUiVal,
      rawValue: supplyUiVal,
      sourceTransport: rpcError ? transport : 'SOLANA_MAINNET_RPC',
      endpoint: rpcError ? tokenUrl : rpcUrl,
      jsonPath: rpcError
        ? 'data.attributes.normalized_total_supply'
        : 'result.value.data.parsed.info.supply',
      fetchedAtIso: rpcError ? gtTime : rpcTime,
      solanaSlot: rpcSlot,
      requestSummary: rpcError ? sanitizedTokenReq : `POST ${rpcUrl} method=getAccountInfo`,
      mcpEquivalentSnippet: mcpTokenSnippet,
      sourceToolCallId: rpcError ? gtCallId : rpcCallId,
      scopeNote: 'SOLANA_ONCHAIN',
    },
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
      errorNote: rpcError,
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
      errorNote: rpcError,
      scopeNote: 'SOLANA_ONCHAIN',
    },
    authorityFieldsPresent,
    top10ConcentrationPct: {
      value: top10SharePct,
      rawValue: top10Raw,
      sourceTransport: 'SOLANA_MAINNET_RPC',
      endpoint: rpcUrl,
      jsonPath: 'result.value[0..9].uiAmount / supply',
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

  // Derive exact uiAmount from summed BigInt raw amount whenever decimals are present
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
