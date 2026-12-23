#!/usr/bin/env bash
# Start a fresh password-protected loopback database and HTTP server; never use a remote database.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
for bin in initdb pg_ctl psql postgrest node curl; do command -v "$bin" >/dev/null || { echo "Missing test dependency: $bin" >&2; exit 1; }; done
tmp=$(mktemp -d /tmp/soft-pg-test.XXXXXX)
gateway=
cleanup() {
  if [[ -n $gateway ]]; then kill "$gateway" 2>/dev/null || true; wait "$gateway" 2>/dev/null || true; fi
  pg_ctl -D "$tmp/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
random_hex() { node -p "require('node:crypto').randomBytes(32).toString('hex')"; }
free_port() { node --input-type=module -e "import net from 'node:net';const s=net.createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
admin_pw=$(random_hex)
gateway_pw=$(random_hex)
printf '%s\n' "$admin_pw" >"$tmp/init.password"
dbport=$(free_port)
initdb -D "$tmp/data" -U postgres --auth-local=reject --auth-host=scram-sha-256 --pwfile="$tmp/init.password" --encoding=UTF8 --no-locale >"$tmp/init.log"
rm -f -- "$tmp/init.password"
pg_ctl -D "$tmp/data" -l "$tmp/postgres.log" -o "-h 127.0.0.1 -c unix_socket_directories='' -p $dbport" -w start >/dev/null || { cat "$tmp/postgres.log" >&2; exit 1; }
fixture_psql() { PGPASSWORD="$admin_pw" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$dbport" -U postgres -d postgres "$@"; }
for fixture in auth-fixture.sql schema.sql fictional-data.sql; do
  fixture_psql -f "sandbox/soft-office-isolation/$fixture" >/dev/null
done
SOFT_GATEWAY_PASSWORD="$gateway_pw" fixture_psql >/dev/null <<'SQL'
\getenv gateway_password SOFT_GATEWAY_PASSWORD
select format('alter role authenticator password %L', :'gateway_password') \gexec
SQL
export SOFT_TEST_JWT_SECRET
SOFT_TEST_JWT_SECRET=$(random_hex)
port=$(free_port)
export SOFT_TEST_ORIGIN="http://127.0.0.1:$port"
PGRST_DB_URI="postgresql://authenticator:$gateway_pw@127.0.0.1:$dbport/postgres" \
PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SOFT_TEST_JWT_SECRET" \
PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT="$port" postgrest >"$tmp/http.log" 2>&1 &
gateway=$!
ready=
for ((i=0;i<60;i++)); do
  if curl --noproxy '*' -fsS --max-time 1 "$SOFT_TEST_ORIGIN/" >/dev/null 2>&1; then ready=yes; break; fi
  if ! kill -0 "$gateway" 2>/dev/null; then break; fi
  sleep .2
done
if [[ -z $ready ]]; then cat "$tmp/http.log" >&2; exit 1; fi
postgres --version
postgrest --version
node --test scripts/soft-office-postgrest.test.mjs
