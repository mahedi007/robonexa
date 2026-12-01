#!/usr/bin/env bash
# Applies supabase/migrations/*.sql that haven't run yet, then the seed, then (optionally) the admin bootstrap.
# Tracks applied files in supabase_migrations.schema_migrations (same table the Supabase CLI uses).
#   DATABASE_URL=postgresql://...pooler.supabase.com:5432/postgres [OWNER_EMAIL=you@...] bash scripts/db-migrate.sh
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL (Supabase Session pooler connection string)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -c "create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);"

applied=0
for f in "$ROOT"/supabase/migrations/*.sql; do
  base=$(basename "$f" .sql)
  version=${base%%_*}
  name=${base#*_}
  done_already=$("${PSQL[@]}" -At -c "select 1 from supabase_migrations.schema_migrations where version = '$version'")
  if [[ "$done_already" == "1" ]]; then echo "skip     $base (already applied)"; continue; fi
  echo "apply    $base"
  # One transaction per file: either the whole migration applies and is recorded, or nothing changes.
  { cat "$f"; echo; echo "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name');"; } \
    | "${PSQL[@]}" --single-transaction -f -
  applied=$((applied + 1))
done
echo "migrations applied: $applied"

"${PSQL[@]}" -f "$ROOT/supabase/seed.sql"
echo "seed     ok (idempotent)"

if [[ -n "${OWNER_EMAIL:-}" ]]; then
  result=$("${PSQL[@]}" -At -v owner_email="$OWNER_EMAIL" -f "$ROOT/supabase/scripts/bootstrap-admin.sql" | tail -1)
  echo "admin    $result"
  [[ "$result" == "platform admin set" ]] || { echo "::warning::Create your user in Supabase → Authentication → Users first, then run again."; }
fi
