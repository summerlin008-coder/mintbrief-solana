#!/usr/bin/env node
/**
 * Standalone Node probe verifying live CoinGecko Streamable HTTP MCP endpoint
 * (https://mcp.api.coingecko.com/mcp), which serves server/agent runtimes.
 */
const MCP_URL = 'https://mcp.api.coingecko.com/mcp';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

async function main() {
  const initRes = await fetch(MCP_URL, {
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
        clientInfo: { name: 'mintbrief-cli-probe', version: '1.0.0' },
      },
    }),
  });

  const sessionId = initRes.headers.get('mcp-session-id');
  if (!initRes.ok || !sessionId) {
    throw new Error(`MCP initialize failed: HTTP ${initRes.status}`);
  }

  const execRes = await fetch(MCP_URL, {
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
        arguments: {
          code: `async function run(client) { return await client.simple.tokenPrice.getID("solana", { contract_addresses: "${BONK_MINT}", vs_currencies: "usd", include_market_cap: true, include_24hr_vol: true }); }`,
        },
      },
    }),
  });

  const payload = await execRes.text();
  console.log('MCP Session:', sessionId);
  console.log('HTTP Status:', execRes.status);
  console.log(payload);
}

main().catch((err) => {
  console.error('mcp:probe failed:', err.message);
  process.exit(1);
});
