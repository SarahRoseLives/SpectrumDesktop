#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${FORGE_BACKUP_DIR:-$ROOT/backups}"
RETENTION_DAYS="${FORGE_BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
if [ -f "$ROOT/.env" ]; then
	set -a
	. "$ROOT/.env"
	set +a
	COMPOSE+=(--env-file "$ROOT/.env")
fi
APPS_DIR="${FORGE_APPS_HOST_DIR:-$ROOT/apps}"
MEDIA_DIR="${FORGE_MEDIA_HOST_DIR:-$ROOT/media}"

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

DB_FILE="$BACKUP_DIR/forge-$STAMP.dump"
APPS_FILE="$BACKUP_DIR/apps-$STAMP.tar.gz"
MEDIA_FILE="$BACKUP_DIR/media-$STAMP.tar.gz"
TMP_DB="$DB_FILE.tmp"
TMP_APPS="$APPS_FILE.tmp"
TMP_MEDIA="$MEDIA_FILE.tmp"
trap 'rm -f "$TMP_DB" "$TMP_APPS" "$TMP_MEDIA"' EXIT

echo "==> dumping Postgres"
"${COMPOSE[@]}" exec -T postgres pg_dump -U forge -d forge --format=custom >"$TMP_DB"
mv "$TMP_DB" "$DB_FILE"

if [ -d "$APPS_DIR" ]; then
	echo "==> archiving app bundles from $APPS_DIR"
	tar -C "$(dirname "$APPS_DIR")" -czf "$TMP_APPS" "$(basename "$APPS_DIR")"
	mv "$TMP_APPS" "$APPS_FILE"
fi

if [ -d "$MEDIA_DIR" ]; then
	echo "==> archiving media from $MEDIA_DIR"
	tar -C "$(dirname "$MEDIA_DIR")" -czf "$TMP_MEDIA" "$(basename "$MEDIA_DIR")"
	mv "$TMP_MEDIA" "$MEDIA_FILE"
fi

echo "==> pruning backups older than ${RETENTION_DAYS} days"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'forge-*.dump' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'apps-*.tar.gz' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'media-*.tar.gz' -mtime +"$RETENTION_DAYS" -delete

echo "database: $DB_FILE"
if [ -f "$APPS_FILE" ]; then
	echo "apps:     $APPS_FILE"
fi
if [ -f "$MEDIA_FILE" ]; then
	echo "media:    $MEDIA_FILE"
fi
