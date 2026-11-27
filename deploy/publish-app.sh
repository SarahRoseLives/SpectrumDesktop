#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
fi
if [ $# -lt 1 ]; then
	echo "usage: $0 <app-dir> [--visibility admin|all] [--rollout 0-100]" >&2
	exit 1
fi
SOURCE="$1"
shift
if [ ! -f "$SOURCE/forge.app.json" ]; then
	echo "missing $SOURCE/forge.app.json" >&2
	exit 1
fi

RUNTIME="$ROOT/deploy/runtime"
COLOR="$(cat "$RUNTIME/active-color" 2>/dev/null || true)"
if [ -z "$COLOR" ]; then
	echo "no active deployment; run pnpm deploy first" >&2
	exit 1
fi
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	COMPOSE+=(--env-file "$ROOT/.env")
fi
SERVICE="api-${COLOR}"
CONTAINER=$("${COMPOSE[@]}" --profile "$COLOR" ps -q "$SERVICE")
if [ -z "$CONTAINER" ]; then
	echo "active API container $SERVICE is not running" >&2
	exit 1
fi

TARGET="/tmp/forge-app-publish-$(date +%s)"
docker exec -u 0 "$CONTAINER" rm -rf "$TARGET"
docker cp "$SOURCE" "$CONTAINER:$TARGET"
docker exec "$CONTAINER" forge-app publish "$TARGET" "$@"
docker exec -u 0 "$CONTAINER" rm -rf "$TARGET"
