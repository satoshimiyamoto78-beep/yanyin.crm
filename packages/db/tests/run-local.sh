#!/usr/bin/env bash
# Runs every migration and the RLS test on a throwaway local Postgres (no Supabase needed).
# Usage: packages/db/tests/run-local.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
dir="$(mktemp -d)"
port=55432
trap '"$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
if [ "$(id -u)" = 0 ]; then run() { su postgres -s /bin/bash -c "$*"; }; chown -R postgres "$dir"; else run() { bash -c "$*"; }; fi
run "'$bin/initdb' -D '$dir/data' -U postgres -A trust >/dev/null"
run "'$bin/pg_ctl' -D '$dir/data' -o '-p $port -k $dir -c listen_addresses=' -l '$dir/log' start >/dev/null"
psql() { command psql -h "$dir" -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql -f "$here/supabase-stub.sql"
for m in "$here"/../supabase/migrations/*.sql; do
  echo "migration $(basename "$m")"
  # pg_cron and pg_net are not on a plain Postgres; the stub stands in for them.
  sed 's/^create extension if not exists pg_cron;//; s/^create extension if not exists pg_net;//' "$m" | psql -f -
done
psql -f "$here/lint.sql" 2>&1 | sed -n "s/^.*NOTICE:  //p; /FAIL/p; /ERROR/p"
psql -f "$here/rls_isolation.sql" 2>&1 | sed -n 's/^.*NOTICE:  //p; /PASSED/p; /FAIL/p; /ERROR/p'
echo "seed"
psql -At -f "$here/../supabase/seed.sql" | grep -v "^CREATE\|^REVOKE"
psql -f "$here/../supabase/seed.sql"   # twice: the seed must be safe to re-run
psql -At -c "select 'guest menu samarkand: ' || jsonb_array_length(m -> 'categories') || ' categories, ' || (select sum(jsonb_array_length(c -> 'items')) from jsonb_array_elements(m -> 'categories') c) || ' dishes' from (select public.guest_menu('samarkand-danang') m) x"
psql -At -c "select 'guest menu zabey: ' || (select sum(jsonb_array_length(c -> 'items')) from jsonb_array_elements(public.guest_menu('zabey-danang') -> 'categories') c) || ' dishes, ' || (select count(*) from public.dining_tables) || ' tables in total'"
