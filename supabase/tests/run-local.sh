#!/usr/bin/env bash
# Runs all migrations + seed + SQL tests against a throwaway Postgres 16 database.
#   bash supabase/tests/run-local.sh          # starts a temporary local cluster
#   bash supabase/tests/run-local.sh --ci     # uses PGHOST/PGUSER/PGPASSWORD from the environment
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
DB=app_test
PSQL_OPTS=(-v ON_ERROR_STOP=1 -q -X)

if [[ "${1:-}" == "--ci" ]]; then
  export PGDATABASE=postgres
  run() { "$@"; }
else
  PGBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
  DATA=/tmp/app-pg-data; SOCK=/tmp/app-pg-sock; PORT=54329
  as_pg() { if [[ $(id -u) -eq 0 ]]; then runuser -u postgres -- "$@"; else "$@"; fi; }
  if [[ ! -f "$DATA/PG_VERSION" ]]; then
    mkdir -p "$DATA" "$SOCK"; [[ $(id -u) -eq 0 ]] && chown postgres "$DATA" "$SOCK"
    as_pg "$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
  fi
  if ! as_pg "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    as_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $SOCK -c listen_addresses=''" -l /tmp/app-pg.log -w start >/dev/null
  fi
  export PGHOST=$SOCK PGPORT=$PORT PGUSER=postgres PGDATABASE=postgres
  run() { "$@"; }
fi

psql "${PSQL_OPTS[@]}" -c "drop database if exists $DB" -c "create database $DB" >/dev/null
export PGDATABASE=$DB
psql "${PSQL_OPTS[@]}" -f "$HERE/00_supabase_stubs.sql" >/dev/null 2>&1
HAS_VECTOR=$(psql "${PSQL_OPTS[@]}" -At -c "select count(*) from pg_available_extensions where name = 'vector'")
for f in "$ROOT"/supabase/migrations/*.sql; do
  if [[ "$f" == *_embeddings.sql && "$HAS_VECTOR" == "0" ]]; then
    echo "skip     $(basename "$f")  (pgvector not installed locally; CI runs it)"; continue
  fi
  echo "migrate  $(basename "$f")"
  psql "${PSQL_OPTS[@]}" -f "$f" >/dev/null
done
psql "${PSQL_OPTS[@]}" -f "$ROOT/supabase/seed.sql" >/dev/null
echo "seed     ok"
for f in "$HERE"/[1-9]*.sql; do
  if [[ "$(basename "$f")" == 4*_vectors.sql && "$HAS_VECTOR" == "0" ]]; then
    echo "skip     $(basename "$f")  (needs pgvector)"; continue
  fi
  echo "test     $(basename "$f")"
  psql "${PSQL_OPTS[@]}" -f "$f" 2>&1 | sed -n 's/.*NOTICE:  \(ok - .*\)/  \1/p; /passed$/p; /ERROR/p'
done

# Concurrency: 25 parallel reservations against a daily cap of 5 must yield exactly 5 successes.
echo "test     concurrency (parallel quota reservations)"
psql "${PSQL_OPTS[@]}" >/dev/null <<'SQL'
update public.org_limit_overrides set limit_value = 5 where metric = 'ai_replies_day';
insert into public.org_limit_overrides (org_id, metric, limit_value)
  select id, 'ai_replies_day', 5 from public.organizations where name = 'Bob Tutors'
  on conflict (org_id, metric) do update set limit_value = 5;
-- start from an unused day counter (earlier test files spend some of Bob's replies)
delete from public.usage_counters where metric = 'ai_replies_day'
  and org_id = (select id from public.organizations where name = 'Bob Tutors');
SQL
ORG_B=$(psql "${PSQL_OPTS[@]}" -At -c "select id from public.organizations where name = 'Bob Tutors'")
TMP=$(mktemp -d)
for i in $(seq 1 25); do
  psql "${PSQL_OPTS[@]}" -At -c "select (app.reserve_ai_turn('$ORG_B', null, false, 1) ->> 'ok')" > "$TMP/$i" &
done
wait
OKS=$(cat "$TMP"/* | grep -c '^true$' || true)
USED=$(psql "${PSQL_OPTS[@]}" -At -c "select used from public.usage_counters where org_id = '$ORG_B' and metric = 'ai_replies_day'")
rm -rf "$TMP"
if [[ "$OKS" == "5" && "$USED" == "5" ]]; then
  echo "  ok - 25 concurrent requests, cap 5 → $OKS granted, counter $USED"
else
  echo "  FAILED - expected 5 granted, got $OKS (counter $USED)"; exit 1
fi
echo "all database tests passed"
