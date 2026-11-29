#!/usr/bin/env node
// Fails if the provisional product name is hard-coded outside the brand config (docs/phase2-decisions.md D1).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const NAME = /robonexa/i;
const SCAN_EXT = /\.(ts|tsx|js|mjs|jsx|css|html|sql|json|toml)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.wrangler', '.git', 'coverage', 'results']);
// Allowed: brand source of truth, package/workspace names, deploy config naming the Cloudflare/Supabase projects, seed defaults.
const ALLOW = [
  'packages/shared/src/brand/',
  'supabase/seed.sql',
  'package.json',
  'pnpm-lock.yaml',
  'wrangler.toml',
  'scripts/check-brand.mjs',
];

const isAllowed = (rel) => ALLOW.some((a) => rel === a || rel.startsWith(a) || rel.endsWith('/' + a));
const offenders = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const rel = relative(ROOT, full).split(sep).join('/');
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (!SCAN_EXT.test(entry) || isAllowed(rel)) continue;
    readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
      // package import specifiers (@robonexa/...) are workspace names, not user-facing brand
      const stripped = line.replace(/@robonexa\/[a-z0-9-]+/g, '');
      if (NAME.test(stripped)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
}
walk(ROOT);
if (offenders.length) {
  console.error('Hard-coded brand name found. Read it from BrandConfig instead:\n' + offenders.join('\n'));
  process.exit(1);
}
console.log('check-brand: ok');
