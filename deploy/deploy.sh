#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
fi

RELEASE="${1:-$(date -u +%Y%m%d-%H%M%S)}"
FORGE_DOMAIN="${FORGE_DOMAIN:?set FORGE_DOMAIN}"
FORGE_APP_DOMAIN="${FORGE_APP_DOMAIN:?set FORGE_APP_DOMAIN}"
FORGE_TLS_EMAIL="${FORGE_TLS_EMAIL:?set FORGE_TLS_EMAIL}"
case "$RELEASE" in
*[!A-Za-z0-9._-]*)
	echo "release must contain only letters, numbers, dots, dashes, or underscores" >&2
	exit 1
	;;
esac

API_IMAGE="${FORGE_API_IMAGE:-forgedesktop-api}:${RELEASE}"
WEB_IMAGE="${FORGE_WEB_IMAGE:-forgedesktop-web}:${RELEASE}"
export API_IMAGE WEB_IMAGE

RUNTIME="$ROOT/deploy/runtime"
mkdir -p "$RUNTIME"
if [ -n "${FORGE_MEDIA_HOST_DIR:-}" ]; then
	mkdir -p "$FORGE_MEDIA_HOST_DIR"
	chown 10001:10001 "$FORGE_MEDIA_HOST_DIR" 2>/dev/null || true
	chmod 0750 "$FORGE_MEDIA_HOST_DIR"
fi
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	COMPOSE+=(--env-file "$ROOT/.env")
fi
BUILD_ARGS=()
if [ -n "${DOCKER_BUILD_NETWORK:-}" ]; then
	BUILD_ARGS=(--network "$DOCKER_BUILD_NETWORK")
fi

wait_healthy() {
	local service="$1"
	local color="$2"
	local deadline=$((SECONDS + 120))
	local id status
	while [ "$SECONDS" -lt "$deadline" ]; do
		id=$("${COMPOSE[@]}" --profile "$color" ps -q "$service" || true)
		if [ -n "$id" ]; then
			status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo unknown)
			if [ "$status" = "healthy" ]; then
				return 0
			fi
			if [ "$status" = "unhealthy" ] || [ "$status" = "exited" ]; then
				echo "$service is $status" >&2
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

reload_caddy() {
	if [ -n "$("${COMPOSE[@]}" ps -q caddy || true)" ]; then
		"${COMPOSE[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
	else
		"${COMPOSE[@]}" up -d caddy
	fi
}

if [ "${FORGE_SKIP_BUILD:-0}" = "1" ]; then
	echo "==> using preloaded images"
	docker image inspect "$API_IMAGE" "$WEB_IMAGE" >/dev/null
else
	echo "==> building ${API_IMAGE}"
	docker build "${BUILD_ARGS[@]}" -f services/api/Dockerfile -t "$API_IMAGE" services/api
	echo "==> building ${WEB_IMAGE}"
	docker build "${BUILD_ARGS[@]}" -f apps/web/Dockerfile -t "$WEB_IMAGE" .
fi

echo "==> starting postgres"
"${COMPOSE[@]}" up -d postgres

wait_postgres() {
	local deadline=$((SECONDS + 60))
	local id status
	while [ "$SECONDS" -lt "$deadline" ]; do
		id=$("${COMPOSE[@]}" ps -q postgres || true)
		if [ -n "$id" ]; then
			status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo unknown)
			[ "$status" = "healthy" ] && return 0
		fi
		sleep 2
	done
	echo "timed out waiting for postgres" >&2
	return 1
}
wait_postgres

OLD_COLOR=""
if [ -f "$RUNTIME/active-color" ]; then
	OLD_COLOR="$(cat "$RUNTIME/active-color")"
fi
case "$OLD_COLOR" in
blue) NEW_COLOR=green ;;
green) NEW_COLOR=blue ;;
"") NEW_COLOR=blue ;;
*)
	echo "invalid active color: $OLD_COLOR" >&2
	exit 1
	;;
esac
PREVIOUS_RELEASE=""
if [ -f "$RUNTIME/last-release" ]; then
	PREVIOUS_RELEASE="$(cat "$RUNTIME/last-release")"
fi

echo "==> starting ${NEW_COLOR}"
"${COMPOSE[@]}" --profile "$NEW_COLOR" up -d --no-deps "api-${NEW_COLOR}" "web-${NEW_COLOR}"

if ! wait_healthy "api-${NEW_COLOR}" "$NEW_COLOR"; then
	"${COMPOSE[@]}" --profile "$NEW_COLOR" stop "api-${NEW_COLOR}" "web-${NEW_COLOR}" || true
	exit 1
fi
if ! wait_healthy "web-${NEW_COLOR}" "$NEW_COLOR"; then
	"${COMPOSE[@]}" --profile "$NEW_COLOR" stop "api-${NEW_COLOR}" "web-${NEW_COLOR}" || true
	exit 1
fi

echo "==> switching caddy to ${NEW_COLOR}"
render_caddy "$NEW_COLOR"
if ! reload_caddy; then
	echo "caddy reload failed; leaving ${OLD_COLOR:-no previous color} active" >&2
	"${COMPOSE[@]}" --profile "$NEW_COLOR" stop "api-${NEW_COLOR}" "web-${NEW_COLOR}" || true
	exit 1
fi

READY=0
for _ in $(seq 1 60); do
	if curl -fsS --resolve "${FORGE_DOMAIN}:443:127.0.0.1" "https://${FORGE_DOMAIN}/api/v1/health" >/dev/null 2>&1 &&
		curl -fsS --resolve "${FORGE_DOMAIN}:443:127.0.0.1" "https://${FORGE_DOMAIN}/" >/dev/null 2>&1; then
		READY=1
		break
	fi
	sleep 2
done
if [ "$READY" != "1" ]; then
	echo "caddy did not serve a healthy response" >&2
	if [ -n "$OLD_COLOR" ]; then
		echo "restoring ${OLD_COLOR} upstreams" >&2
		render_caddy "$OLD_COLOR"
		reload_caddy || true
	fi
	"${COMPOSE[@]}" --profile "$NEW_COLOR" stop "api-${NEW_COLOR}" "web-${NEW_COLOR}" || true
	exit 1
fi

echo "==> publishing release ${RELEASE}"
if ! "${COMPOSE[@]}" --profile "$NEW_COLOR" exec -T "api-${NEW_COLOR}" forge-admin release "$RELEASE"; then
	echo "warning: deployed, but the release notice could not be published" >&2
fi

printf '%s\n' "$NEW_COLOR" >"$RUNTIME/active-color"
printf '%s\n' "$RELEASE" >"$RUNTIME/last-release"
printf '%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$RUNTIME/last-deploy"
if [ -n "$OLD_COLOR" ]; then
	printf '%s\n' "$OLD_COLOR" >"$RUNTIME/previous-color"
	printf '%s\n' "$PREVIOUS_RELEASE" >"$RUNTIME/previous-release"
fi

if [ -n "$OLD_COLOR" ]; then
	echo "==> draining ${OLD_COLOR} for ${DRAIN_SECONDS:-30}s"
	sleep "${DRAIN_SECONDS:-30}"
	"${COMPOSE[@]}" --profile "$OLD_COLOR" stop "api-${OLD_COLOR}" "web-${OLD_COLOR}" || true
fi

echo "==> active color: ${NEW_COLOR}"
echo "==> release: ${RELEASE}"
echo "==> public URL: https://${FORGE_DOMAIN}"
