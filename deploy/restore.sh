#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_FILE="${1:?usage: restore.sh <forge-*.dump> [apps-*.tar.gz] [media-*.tar.gz]}"
APPS_FILE="${2:-}"
MEDIA_FILE="${3:-}"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
	COMPOSE+=(--env-file "$ROOT/.env")
fi
APPS_DIR="${FORGE_APPS_HOST_DIR:-$ROOT/apps}"
MEDIA_DIR="${FORGE_MEDIA_HOST_DIR:-$ROOT/media}"
ACTIVE="$(cat "$ROOT/deploy/runtime/active-color" 2>/dev/null || true)"

stop_api() {
	if [ -n "$ACTIVE" ]; then
		"${COMPOSE[@]}" --profile "$ACTIVE" stop "api-$ACTIVE" "web-$ACTIVE" || true
	fi
}
start_api() {
	if [ -n "$ACTIVE" ]; then
		"${COMPOSE[@]}" --profile "$ACTIVE" start "api-$ACTIVE" "web-$ACTIVE" || true
	fi
}

echo "==> stopping active app containers"
stop_api
trap start_api EXIT

echo "==> restoring Postgres from $DB_FILE"
"${COMPOSE[@]}" exec -T postgres pg_restore --clean --if-exists --no-owner -U forge -d forge <"$DB_FILE"

if [ -n "$APPS_FILE" ]; then
	echo "==> restoring app bundles from $APPS_FILE"
	mkdir -p "$(dirname "$APPS_DIR")"
	tar -C "$(dirname "$APPS_DIR")" -xzf "$APPS_FILE"
fi

if [ -n "$MEDIA_FILE" ]; then
	echo "==> restoring media from $MEDIA_FILE"
	mkdir -p "$(dirname "$MEDIA_DIR")"
	tar -C "$(dirname "$MEDIA_DIR")" -xzf "$MEDIA_FILE"
fi

echo "==> starting app containers"
start_api
trap - EXIT
echo "restore complete; run deploy/status.sh and verify login/catalog"
