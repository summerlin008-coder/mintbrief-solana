import type { ParsedQuery } from './types';

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const STOP_WORDS = new Set([
  'COMPARE',
  'VS',
  'VERSUS',
  'AND',
  'WITH',
  'ANALYZE',
  'RESEARCH',
  'CHECK',
  'BRIEF',
  'TOKEN',
  'MINT',
  'SOLANA',
  'LIQUIDITY',
  'VOLUME',
  'MARKET',
  'CAP',
  'MCAP',
  'PRICE',
  'SAFETY',
  'IS',
  'SAFE',
  'THE',
  'FOR',
  'ON',
  'OF',
  'TO',
  'WHAT',
  'ABOUT',
  'VERIFY',
  'SHOW',
  'ME',
  'DATA',
  'FDV',
  'SPL',
  'POOL',
  'POOLS',
  'RISK',
  'TRADE',
  'DEPTH',
  'OVERHANG',
  'AUTHORITY',
  'AUDIT',
]);

export function isValidSolanaAddress(input: string): boolean {
  const trimmed = input.trim();
  return BASE58_REGEX.test(trimmed);
}

export function shortAddress(address: string, head = 4, tail = 4): string {
  if (!address || address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}

export function extractSolanaMintsFromQuery(query: string): string[] {
  const parts = query.split(/[\s,;()[\]{}?!.:;"']+/).filter(Boolean);
  const seen = new Set<string>();
  const mints: string[] = [];
  for (const part of parts) {
    if (isValidSolanaAddress(part) && !seen.has(part)) {
      seen.add(part);
      mints.push(part);
    }
  }
  return mints;
}

export function parseResearchQuery(rawInput: string): ParsedQuery {
  const raw = rawInput.trim();
  const explicitMints = extractSolanaMintsFromQuery(raw);
  const isComparison = /\b(vs|versus|compare)\b/i.test(raw) || explicitMints.length >= 2;

  const rawParts = raw
    .replace(/[,/()[\]{}?!.:;"']+/g, ' ')
    .split(/\s+/)
    .map((p) => p.replace(/^\$+/, '').trim())
    .filter(Boolean);

  const tickerTerms: string[] = [];
  const seenTerms = new Set<string>();
  for (const part of rawParts) {
    if (isValidSolanaAddress(part)) continue;
    const upper = part.toUpperCase();
    if (STOP_WORDS.has(upper)) continue;
    if (upper.length < 2 || upper.length > 24) continue;
    if (!seenTerms.has(upper)) {
      seenTerms.add(upper);
      tickerTerms.push(upper);
    }
  }

  return {
    raw,
    explicitMints,
    tickerTerms,
    isComparison,
  };
}

/**
 * Deterministic 64-bit hex digest for snapshot provenance verification
 * without Node/WebCrypto environment coupling inside pure unit tests.
 */
export function computeDeterministicProofDigest(payload: unknown): string {
  const json = JSON.stringify(payload);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < json.length; i++) {
    const code = json.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `mb-${partA}${partB}`;
}

export function redactRequestSummary(summary: string): string {
  return summary
    .replace(/(x-cg-(?:demo|pro)-api-key\s*[:=]\s*)([^\s,;]+)/gi, '$1[REDACTED]')
    .replace(/(CG-[a-zA-Z0-9]{10,})/g, '[REDACTED]');
}
