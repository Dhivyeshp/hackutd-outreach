#!/usr/bin/env bash
# Copies SPARK's data from the database it uses now into a new, empty one (Neon), checks it, and adds what the new version needs.
# Start it with NEON_HOST=ep-something to refuse any Neon database but that one.
# The old database is only read. Connection strings are typed in here, hidden, and never saved or printed.
set -euo pipefail
cd "$(dirname "$0")/.."

stop() { printf '\nStopped: %s\n' "$1" >&2; exit 1; }

# The newest Postgres tools on this computer: they can read any older database, not a newer one.
best=0 bin=
for dir in /opt/homebrew/opt/postgresql@*/bin /opt/homebrew/opt/libpq/bin /usr/local/opt/postgresql@*/bin /usr/local/opt/libpq/bin /usr/lib/postgresql/*/bin "$(dirname "$(command -v pg_dump || echo /none/x)")"; do
  [ -x "$dir/pg_dump" ] && [ -x "$dir/pg_restore" ] && [ -x "$dir/psql" ] || continue
  v=$("$dir/pg_dump" --version | sed -E 's/.* ([0-9]+)(\.|beta|rc| |$).*/\1/')
  if [ "$v" -gt "$best" ]; then best=$v bin=$dir; fi
done
[ -n "$bin" ] || stop "Postgres tools are missing. Run: brew install libpq"

ask() { # question -> $answer, without what only Prisma understands
  printf '%s\n(paste it and press Enter, nothing will show): ' "$1" >&2
  IFS= read -rs answer; printf '\n' >&2
  answer=$(printf '%s' "$answer" | tr -d "\"' " | sed -E 's/^psql//; s/^DATABASE_URL=//; s/^DIRECT_URL=//; s/([?&])(pgbouncer|connection_limit|pool_timeout|connect_timeout|schema)=[^&]*/\1/g; s/&&+/\&/g; s/\?&+/?/; s/[?&]+$//')
  case "$answer" in postgres://*|postgresql://*) ;; *) stop "that doesn't look like a connection string. It starts with postgresql://" ;; esac
  case "$answer" in *://*://*) stop "that got pasted more than once. Run this again and paste it a single time, even though nothing shows" ;; esac
  case "$answer" in *YOUR-PASSWORD*) stop "put the real database password in place of [YOUR-PASSWORD] first" ;; esac
}
host() { printf '%s' "$1" | sed -E 's#^[a-z]+://([^@]*@)?([^/?]*).*#\2#'; }
name() { printf '%s' "$1" | sed -E 's#^[a-z]+://[^/]*/?([^?]*).*#\1#'; }
q() { PGCONNECT_TIMEOUT=20 "$bin/psql" "$1" -XAtq -v ON_ERROR_STOP=1 -c "$2"; }

ask "1. The database SPARK uses NOW"
from=$answer
case "$from" in *:6543/*) stop "that is the pooled string (port 6543). Copy the one with port 5432, called Session pooler" ;; esac
ask "2. The new Neon database"
to=${answer/-pooler./.}
if [ -n "${NEON_HOST:-}" ]; then
  case "$(host "$to")" in "$NEON_HOST"|"$NEON_HOST".*) ;; *) stop "that string is for another Neon project. Nothing was opened or changed. Copy the one from the right project ($NEON_HOST)" ;; esac
fi
[ "$(host "$from")/$(name "$from")" != "$(host "$to")/$(name "$to")" ] || stop "both are the same database"

printf '\nConnecting...\n'
fromv=$(q "$from" 'show server_version_num') || stop "can't open the current database. Check the string and its password"
tov=$(q "$to" 'show server_version_num') || stop "can't open the Neon database. Check the string"
[ "$best" -ge $((fromv / 10000)) ] || stop "this computer's Postgres tools ($best) are older than the database ($((fromv / 10000))). Run: brew install libpq"
[ $((tov / 10000)) -ge $((fromv / 10000)) ] || stop "the Neon project runs Postgres $((tov / 10000)), older than the current $((fromv / 10000)). Make the Neon project again with version $((fromv / 10000)) or newer"
[ "$(q "$from" "select to_regclass('public.\"Contact\"') is not null")" = t ] || stop "the current database has no SPARK data in it. Is the first string the right one?"
[ "$(q "$from" "select to_regclass('public._prisma_migrations') is not null")" = t ] || stop "the current database has no update history, so it can't be updated safely. Send this message to whoever helps with SPARK"
[ "$(q "$to" "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || stop "the Neon database isn't empty. Nothing was changed. Use a new, empty one"

printf '\nFrom: %s (%s contacts, %s already emailed)\nTo:   %s (empty)\n' "$(host "$from")" "$(q "$from" 'select count(*) from "Contact"')" "$(q "$from" 'select count(*) from "Contact" where "sentAt" is not null')" "$(host "$to")"
[ "$(q "$from" "select count(*) from \"Contact\" where status = 'SENDING'")" = 0 ] || stop "an email is going out right now. Pause sending in SPARK, wait a minute, and run this again"
printf 'Is all sending paused in SPARK? Copy now? Type yes: '
read -r sure; [ "$sure" = yes ] || stop "nothing was changed"

tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
printf '\nCopying...\n'
"$bin/pg_dump" "$from" -Fc --schema=public --no-owner --no-privileges --no-publications --no-subscriptions -f "$tmp/data"
"$bin/pg_restore" -l "$tmp/data" | grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' > "$tmp/list"
"$bin/pg_restore" -f "$tmp/sql" -L "$tmp/list" --no-owner --no-privileges "$tmp/data"
# Newer tools write a setting that older databases don't know.
sed -i.bak '/^SET transaction_timeout = /d' "$tmp/sql"
"$bin/psql" "$to" -Xq -v ON_ERROR_STOP=1 --single-transaction -f "$tmp/sql" > /dev/null || stop "the copy failed and was undone. The Neon database is still empty"

printf 'Checking...\n'
for t in $(q "$from" "select tablename from pg_tables where schemaname = 'public' order by 1"); do
  a=$(q "$from" "select count(*) from public.\"$t\""); b=$(q "$to" "select count(*) from public.\"$t\"")
  [ "$a" = "$b" ] || stop "$t has $a rows in the old database and $b in Neon. Something changed during the copy. Don't switch over yet"
  printf '  %-22s %s\n' "$t" "$b"
done

printf '\nAdding what the new version needs...\n'
DATABASE_URL="$to" DIRECT_URL="$to" npx prisma migrate deploy > "$tmp/log" 2>&1 || { sed -E 's#postgres(ql)?://[^ ]*#(hidden)#g' "$tmp/log" >&2; stop "the update failed. The live site still uses the old database, so nothing is broken"; }
printf '\nBuilding SPARK and trying it on Neon...\n'
npm run build > "$tmp/build" 2>&1 || { tail -20 "$tmp/build" >&2; stop "SPARK didn't build. Your data is safely in Neon and the live site is untouched"; }
# The app uses Neon's shared connections (-pooler), so that is what gets tested.
pooled=$(printf '%s' "$to" | sed -E 's#@(ep-[^./:]+)\.#@\1-pooler.#')
case "$pooled" in *\?*) pooled="$pooled&" ;; *) pooled="$pooled?" ;; esac
DATABASE_URL="${pooled}pgbouncer=true&connection_limit=5&connect_timeout=15" DIRECT_URL="$to" node scripts/check-db.mjs || stop "the check above failed. Your data is in Neon and the live site is untouched. Don't switch over yet"

printf '\nDone. Everything is in Neon. The live site still uses the old database until its settings in Vercel are changed.\n'
