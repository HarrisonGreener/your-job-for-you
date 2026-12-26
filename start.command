#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=2)?0:1)" 2>/dev/null; then
  echo "This app needs Node.js 24.2 or newer, which is free: https://nodejs.org/en/download"
  exit 1
fi
echo "Keep this window open while you use the app. Close it to stop."
exec node --env-file-if-exists=.env src/server.mjs --open
