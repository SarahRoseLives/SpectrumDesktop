#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="${FORGE_NODE_BIN:-$HOME/.local/share/forge-toolchain/node/bin}:$PATH"

if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
fi

if ! command -v pnpm >/dev/null 2>&1; then
	echo "pnpm was not found. Set FORGE_NODE_BIN to the Node toolchain bin directory." >&2
	exit 1
fi

if [ ! -d node_modules ]; then
	pnpm install
fi

if [ "${FORGE_SKIP_DB:-0}" != "1" ]; then
	"$ROOT/scripts/db-dev.sh" up
fi

cleanup() {
	kill "$API_PID" "$WEB_PID" 2>/dev/null || true
	wait "$API_PID" "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

go run ./services/api &
API_PID=$!

pnpm dev &
WEB_PID=$!

echo "forge-api: http://127.0.0.1:8080"
echo "forge-web: http://127.0.0.1:5173"

wait
