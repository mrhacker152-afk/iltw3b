#!/usr/bin/env bash
# Starts the ILTMC website. Works for both the ready-to-run bundle (server.js) and the source bundle.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env.local ]; then
  set -a; . ./.env.local; set +a
fi
export NODE_ENV=production
export PORT="${PORT:-3000}"
export HOSTNAME="${HOSTNAME:-0.0.0.0}"

if [ -f server.js ] && [ -d .next ]; then
  exec node server.js
fi

if [ ! -d node_modules ]; then npm ci; fi
npm run build
exec ./node_modules/.bin/next start -H 0.0.0.0 -p "$PORT"
