#!/usr/bin/env bash
# Turns one Neon connection string into the two values Vercel needs, tests both, and puts each on the clipboard. Prints neither.
# Start it with NEON_HOST=ep-something to refuse any other Neon project.
set -euo pipefail
cd "$(dirname "$0")/.."
stop() { printf '\nStopped: %s\n' "$1" >&2; exit 1; }
command -v pbcopy > /dev/null || stop "this needs a Mac"

printf 'The Neon connection string (paste it once and press Enter, nothing will show): '
IFS= read -rs url; printf '\n'
url=$(printf '%s' "$url" | tr -d "\"' " | sed -E 's/^psql//; s/^DATABASE_URL=//; s/^DIRECT_URL=//')
case "$url" in *://*://*) stop "that got pasted more than once. Run this again and paste it a single time" ;; postgres://*|postgresql://*) ;; *) stop "that doesn't look like a connection string. It starts with postgresql://" ;; esac
case "$url" in *'*'*) stop "the password in it is hidden (****). In Neon click Show password, then copy it again" ;; esac
base=${url%%\?*}
host=$(printf '%s' "$base" | sed -E 's#^[a-z]+://([^@]*@)?([^/]*).*#\2#; s/-pooler\././')
if [ -n "${NEON_HOST:-}" ]; then case "$host" in "$NEON_HOST"|"$NEON_HOST".*) ;; *) stop "that string is for another Neon project. Nothing was opened" ;; esac; fi
direct="$(printf '%s' "$base" | sed 's/-pooler\././')?sslmode=${SSLMODE:-require}"
pooled="$(printf '%s' "$direct" | sed -E 's#@(ep-[^./:]+)\.#@\1-pooler.#')&pgbouncer=true&connection_limit=5&connect_timeout=15"

try() { # name, value
  DATABASE_URL="$2" DIRECT_URL="$2" node -e '
    const { PrismaClient } = require("@prisma/client");
    const p = new PrismaClient({ log: [] });
    p.contact.count().then((n) => console.log(`  ok  ${process.argv[1]}: ${n} contacts`), (e) => { console.log(`  FAILED  ${process.argv[1]}: ${String(e.message).replace(/postgres(ql)?:\/\/\S+/g, "(hidden)").trim().split("\n").at(-1)}`); process.exitCode = 1; }).finally(() => p.$disconnect());
  ' "$1" || stop "Neon didn't accept it. If you reset the password, copy the string again from Connect"
}
printf '\nTesting...\n'
try DATABASE_URL "$pooled"
try DIRECT_URL "$direct"

give() {
  printf '%s' "$2" | pbcopy
  printf '\n%s is on your clipboard.\nIn Vercel: Environment Variables, the three dots next to %s, Edit, clear the value, paste, Save.\nPress Enter here when it is saved. ' "$1" "$1"
  read -r _
}
give DATABASE_URL "$pooled"
give DIRECT_URL "$direct"
printf '' | pbcopy
printf '\nDone, and the clipboard is empty again. Now redeploy in Vercel: Deployments, the three dots on the newest one, Redeploy.\n'
