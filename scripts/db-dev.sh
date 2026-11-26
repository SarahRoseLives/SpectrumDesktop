#!/usr/bin/env bash
set -euo pipefail

NAME="${FORGE_DB_CONTAINER:-forge-postgres}"
VOLUME="${FORGE_DB_VOLUME:-forgedesktop_forge-postgres}"
IMAGE="${FORGE_DB_IMAGE:-postgres:17-alpine}"

case "${1:-up}" in
up)
	if docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
		echo "$NAME is already running"
		exit 0
	fi
	docker rm -f "$NAME" >/dev/null 2>&1 || true
	docker run -d --name "$NAME" --network host \
		-e POSTGRES_DB=forge \
		-e POSTGRES_USER=forge \
		-e POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-forge}" \
		-v "$VOLUME:/var/lib/postgresql/data" \
		"$IMAGE" >/dev/null
	for _ in $(seq 1 30); do
		if docker exec "$NAME" pg_isready -U forge -d forge >/dev/null 2>&1; then
			echo "postgres ready at 127.0.0.1:5432"
			exit 0
		fi
		sleep 1
	done
	echo "postgres did not become ready" >&2
	exit 1
	;;
down)
	docker rm -f "$NAME" >/dev/null 2>&1 || true
	echo "postgres container removed"
	;;
logs)
	docker logs -f "$NAME"
	;;
*)
	echo "usage: $0 [up|down|logs]" >&2
	exit 1
	;;
esac
