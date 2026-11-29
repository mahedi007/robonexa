#!/usr/bin/env node
// Lightweight secret / personal-data scan (gitleaks runs in CI as well).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.wrangler', '.git', 'coverage']);
const PATTERNS = [
  ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{10,}/],
  ['Legacy service_role JWT', /eyJhbGciOi[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/],
  ['Private key block', /-----BEGIN (RSA |EC |)PRIVATE KEY-----/],
  ['Cloudflare API token assignment', /CLOUDFLARE_API_TOKEN\s*=\s*['"]?[A-Za-z0-9_-]{30,}/],
  ['Personal email address', /[A-Za-z0-9._%+-]+@(gmail|yahoo|outlook|hotmail)\.com/i],
];
const ALLOW_FILES = new Set(['scripts/check-secrets.mjs']);
const hits = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const rel = relative(ROOT, full).split(sep).join('/');
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (ALLOW_FILES.has(rel) || statSync(full).size > 2_000_000) continue;
    const text = readFileSync(full, 'utf8');
    for (const [label, re] of PATTERNS) {
      const m = text.match(re);
      if (m) hits.push(`${rel}: ${label}`);
    }
  }
}
walk(ROOT);
if (hits.length) {
  console.error('Possible secrets or personal data committed:\n' + hits.join('\n'));
  process.exit(1);
}
console.log('check-secrets: ok');
