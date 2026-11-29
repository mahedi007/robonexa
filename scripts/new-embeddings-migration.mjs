#!/usr/bin/env node
// Creates the vector migration once the embedding eval has decided (docs/phase2-decisions.md D3).
import { readFileSync, writeFileSync } from 'node:fs';
const [dims, model] = process.argv.slice(2);
if (!/^\d+$/.test(dims ?? '') || !model?.startsWith('@cf/')) {
  console.error('usage: node scripts/new-embeddings-migration.mjs <dims> <@cf/model-id>');
  process.exit(1);
}
const root = new URL('..', import.meta.url).pathname;
const sql = readFileSync(root + 'supabase/templates/embeddings.sql.tmpl', 'utf8')
  .replace(/^-- TEMPLATE.*\n-- Generate with.*\n/m, `-- Embedding columns: ${model} @ ${dims} dims (chosen by tools/embedding-eval)\n`)
  .replaceAll('{{DIMS}}', dims).replaceAll('{{MODEL}}', model);
const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const out = `${root}supabase/migrations/${ts}_embeddings.sql`;
writeFileSync(out, sql);
console.log('created', out);
