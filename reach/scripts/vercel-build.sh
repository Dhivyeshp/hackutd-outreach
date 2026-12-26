#!/usr/bin/env bash
# Vercel runs this for every deployment. If any step fails, nothing goes live and the current version keeps running.
set -euo pipefail

echo "== Tests"
# Without the project's settings, so a test can never reach the live database, Gmail or anything else.
env -i PATH="$PATH" HOME="$HOME" CI=1 npx vitest run

if [ "${VERCEL_ENV:-}" = production ]; then
  echo "== Database"
  # Only reads. Code that expects a table the live database doesn't have yet would break the site for everyone.
  for try in 1 2 3; do
    if npx prisma migrate status; then break; fi
    if [ "$try" = 3 ]; then
      echo "Stopped: the live database is missing a migration, or couldn't be reached. Run 'npx prisma migrate deploy' on it, then redeploy."
      exit 1
    fi
    sleep 5
  done
fi

echo "== Build"
npx next build
