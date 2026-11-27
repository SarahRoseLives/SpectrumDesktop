#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
fi

FORGE_DOMAIN="${FORGE_DOMAIN:?set FORGE_DOMAIN}"
FORGE_APP_DOMAIN="${FORGE_APP_DOMAIN:?set FORGE_APP_DOMAIN}"
FORGE_TLS_EMAIL="${FORGE_TLS_EMAIL:?set FORGE_TLS_EMAIL}"

RUNTIME="$ROOT/deploy/runtime"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	COMPOSE+=(--env-file "$ROOT/.env")
fi

if [ ! -f "$RUNTIME/active-color" ] || [ ! -f "$RUNTIME/previous-color" ]; then
	echo "no previous deployment is recorded" >&2
	exit 1
fi

CURRENT_COLOR="$(cat "$RUNTIME/active-color")"
TARGET_COLOR="$(cat "$RUNTIME/previous-color")"
CURRENT_RELEASE="$(cat "$RUNTIME/last-release")"
TARGET_RELEASE="$(cat "$RUNTIME/previous-release")"
if [ -z "$TARGET_RELEASE" ]; then
	echo "previous release is missing" >&2
	exit 1
fi

API_IMAGE="${FORGE_API_IMAGE:-forgedesktop-api}:${TARGET_RELEASE}"
WEB_IMAGE="${FORGE_WEB_IMAGE:-forgedesktop-web}:${TARGET_RELEASE}"
export API_IMAGE WEB_IMAGE

wait_healthy() {
	local service="$1"
	local color="$2"
	local deadline=$((SECONDS + 120))
	local id status
	while [ "$SECONDS" -lt "$deadline" ]; do
		id=$("${COMPOSE[@]}" --profile "$color" ps -q "$service" || true)
		if [ -n "$id" ]; then
			status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo unknown)
			[ "$status" = "healthy" ] && return 0
			if [ "$status" = "unhealthy" ] || [ "$status" = "exited" ]; then
				docker logs --tail 80 "$id" >&2 || true
				return 1
			fi
		fi
		sleep 2
	done
	echo "timed out waiting for $service" >&2
	return 1
}

render_caddy() {
	local color="$1"
	sed \
		-e "s|__PUBLIC_HOST__|${FORGE_DOMAIN}|g" \
		-e "s|__APP_HOST__|${FORGE_APP_DOMAIN}|g" \
		-e "s|__TLS_EMAIL__|${FORGE_TLS_EMAIL}|g" \
		-e "s|__API_UPSTREAM__|api-${color}:8080|g" \
		-e "s|__WEB_UPSTREAM__|web-${color}:3000|g" \
		"$ROOT/deploy/Caddyfile.template" >"$RUNTIME/Caddyfile.tmp"
	mv "$RUNTIME/Caddyfile.tmp" "$RUNTIME/Caddyfile"
}

echo "==> rolling back ${CURRENT_COLOR}:${CURRENT_RELEASE} -> ${TARGET_COLOR}:${TARGET_RELEASE}"
"${COMPOSE[@]}" --profile "$TARGET_COLOR" up -d --no-deps "api-${TARGET_COLOR}" "web-${TARGET_COLOR}"
wait_healthy "api-${TARGET_COLOR}" "$TARGET_COLOR"
wait_healthy "web-${TARGET_COLOR}" "$TARGET_COLOR"

render_caddy "$TARGET_COLOR"
"${COMPOSE[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

if ! "${COMPOSE[@]}" --profile "$TARGET_COLOR" exec -T "api-${TARGET_COLOR}" forge-admin release "rollback-${TARGET_RELEASE}-$(date -u +%Y%m%d-%H%M%S)"; then
	echo "warning: rollback active, but the rollback notice could not be published" >&2
fi

printf '%s\n' "$TARGET_COLOR" >"$RUNTIME/active-color"
printf '%s\n' "$TARGET_RELEASE" >"$RUNTIME/last-release"
printf '%s\n' "$CURRENT_COLOR" >"$RUNTIME/previous-color"
printf '%s\n' "$CURRENT_RELEASE" >"$RUNTIME/previous-release"
printf '%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$RUNTIME/last-deploy"

echo "==> draining ${CURRENT_COLOR} for ${DRAIN_SECONDS:-30}s"
sleep "${DRAIN_SECONDS:-30}"
"${COMPOSE[@]}" --profile "$CURRENT_COLOR" stop "api-${CURRENT_COLOR}" "web-${CURRENT_COLOR}" || true

echo "==> active color: ${TARGET_COLOR}"
echo "==> release: ${TARGET_RELEASE}"
