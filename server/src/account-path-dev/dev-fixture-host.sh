#!/usr/bin/env bash
# Host-only rehearsal using a fresh, private PostgreSQL cluster. Never connect to the standing DB.
set -euo pipefail
umask 077
if (( EUID == 0 )); then echo 'Run as an unprivileged fixture user'; exit 2; fi
BASE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)"
for b in initdb pg_ctl createdb; do test -x "/usr/bin/$b"; done
NODE="$(command -v node)"
W="$(mktemp -d /tmp/ef399-db.XXXXXXXX)"
cleanup() {
  code=$?
  if [[ -s "$W/db/postmaster.pid" ]]; then
    if ! /usr/bin/pg_ctl -D "$W/db" -m immediate -w -t 10 stop >/dev/null; then
      printf 'EF399_FIXTURE_NEEDS_CLEANUP %s\n' "$W" >&2
      exit 1
    fi
  fi
  rm -rf -- "$W"
  printf 'EF399_PRIVATE_DB_REMOVED\n'
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -m 0700 -- "$W/sock"
export HOME="$W"
unset PGHOST PGPORT PGUSER PGDATABASE PGSERVICE PGSERVICEFILE PGPASSWORD PGOPTIONS
/usr/bin/initdb -D "$W/db" --no-locale --encoding=UTF8 --username=ef399_fixture --auth-local=trust --auth-host=reject --no-sync >/dev/null
/usr/bin/pg_ctl -D "$W/db" -w -t 10 -l "$W/pg.log" \
  -o "-c listen_addresses='' -c unix_socket_directories=$W/sock -c unix_socket_permissions=0700 -p 55439 -c shared_buffers=16MB -c max_connections=8" start >/dev/null
/usr/bin/createdb -h "$W/sock" -p 55439 -U ef399_fixture ef399_fixture
EF399_LOCAL_PG_FIXTURE=1 EF399_PRIVATE_FIXTURE_SOCKET="$W/sock" "$NODE" --test "$BASE"/*.test.mjs
printf 'EF399_PRIVATE_DB_PASS\n'
