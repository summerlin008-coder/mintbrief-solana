#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const srcDir = path.join(root, 'src');
const testsDir = path.join(root, 'tests');

const forbiddenPatterns = [
  { name: 'Lorem ipsum placeholder', regex: /lorem\s+ipsum/i },
  { name: 'TBD placeholder', regex: /\bTBD\b/ },
  { name: 'Fabricated signature marker', regex: /\b(fake_tx|mock_signature|dummy_tx|0xdeadbeef)\b/i },
  { name: 'Leaked OpenAI key', regex: /\bsk-[a-zA-Z0-9_-]{20,}\b/ },
  { name: 'Leaked CoinGecko key literal', regex: /\bCG-[a-zA-Z0-9]{16,}\b/ },
  { name: 'Leaked Gemini key literal', regex: /\bAIzaSy[a-zA-Z0-9_-]{20,}\b/ },
];

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let results = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(walkFiles(full));
    } else if (/\.(ts|tsx|js|mjs|json|css|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const files = [...walkFiles(srcDir), ...walkFiles(testsDir)];
const violations = [];

for (const file of files) {
  const rel = path.relative(root, file);
  const content = fs.readFileSync(file, 'utf8');
  for (const rule of forbiddenPatterns) {
    if (rule.regex.test(content)) {
      violations.push(`${rel}: matched ${rule.name}`);
    }
  }
}

// Check required provenance & attribution documentation and UI string
const requiredStrings = [
  { file: 'src/App.tsx', pattern: /Data by CoinGecko API/, label: 'Mandatory CoinGecko attribution badge' },
  { file: 'PROPOSAL.md', pattern: /api\.coingecko\.com/, label: 'PROPOSAL.md live probe record' },
  { file: 'DESIGN_SPEC.md', pattern: /tabular-nums/, label: 'DESIGN_SPEC.md tabular-nums specification' },
  { file: '.env.example', pattern: /VITE_COINGECKO_API_KEY/, label: '.env.example runtime key documentation' },
];

for (const check of requiredStrings) {
  const p = path.join(root, check.file);
  if (!fs.existsSync(p)) {
    violations.push(`Missing required file: ${check.file}`);
    continue;
  }
  const text = fs.readFileSync(p, 'utf8');
  if (!check.pattern.test(text)) {
    violations.push(`${check.file}: missing ${check.label}`);
  }
}

if (violations.length > 0) {
  console.error('verify:truth FAILED:\n' + violations.map((v) => `  - ${v}`).join('\n'));
  process.exit(1);
}

console.log(`verify:truth scanned ${files.length} source/test files: 0 violations.`);
try {
  execSync('npx vitest run', { stdio: 'inherit', cwd: root });
  console.log('verify:truth COMPLETE: all engine invariants and eval checks passed.');
} catch {
  process.exit(1);
}
