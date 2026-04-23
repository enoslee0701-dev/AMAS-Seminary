#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"
ROOT="${SCRIPT_DIR:h}"
TARGET="$ROOT/recovered_from_simulator/public"
PORT="${PORT:-4173}"

if [ ! -d "$TARGET" ]; then
  echo "Recovered snapshot not found: $TARGET" >&2
  exit 1
fi

echo "Serving recovered AMAS Seminary snapshot at http://127.0.0.1:$PORT"
exec python3 -m http.server "$PORT" -d "$TARGET"

