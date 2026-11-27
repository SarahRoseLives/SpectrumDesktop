#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
fi
RUNTIME="$ROOT/deploy/runtime"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	COMPOSE+=(--env-file "$ROOT/.env")
fi

echo "active color:   $(cat "$RUNTIME/active-color" 2>/dev/null || echo unknown)"
echo "previous color: $(cat "$RUNTIME/previous-color" 2>/dev/null || echo none)"
echo "release:        $(cat "$RUNTIME/last-release" 2>/dev/null || echo unknown)"
echo "previous:       $(cat "$RUNTIME/previous-release" 2>/dev/null || echo none)"
echo "last deploy:    $(cat "$RUNTIME/last-deploy" 2>/dev/null || echo unknown)"
echo
echo "caddy upstreams:"
if [ -f "$RUNTIME/Caddyfile" ]; then
	grep -E 'reverse_proxy' "$RUNTIME/Caddyfile" || true
else
	echo "  no runtime Caddyfile"
fi
echo
"${COMPOSE[@]}" --profile blue --profile green ps
echo
if [ -n "${FORGE_DOMAIN:-}" ]; then
	echo "health: $(curl -fsS --resolve "${FORGE_DOMAIN}:443:127.0.0.1" "https://${FORGE_DOMAIN}/api/v1/health" 2>/dev/null || echo unavailable)"
	echo "version: $(curl -fsS --resolve "${FORGE_DOMAIN}:443:127.0.0.1" "https://${FORGE_DOMAIN}/api/v1/system/version" 2>/dev/null || echo unavailable)"
fi
