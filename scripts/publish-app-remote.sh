#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${FORGE_REMOTE:-SpectrumDesktop}"
SOURCE="${1:?usage: scripts/publish-app-remote.sh <app-dir> [publish flags]}"
shift

if [ ! -f "$SOURCE/forge.app.json" ]; then
	echo "missing $SOURCE/forge.app.json" >&2
	exit 1
fi

TARGET="/tmp/spectrum-app-publish-$(date +%s)"
REMOTE_ARGS=""
for arg in "$@"; do
	REMOTE_ARGS+=" $(printf '%q' "$arg")"
done

cd "$ROOT"
tar -czf - -C "$SOURCE" . | sshm exec "$REMOTE" "mkdir -p '$TARGET' && tar xzf - -C '$TARGET' && /srv/forge/deploy/publish-app.sh '$TARGET'${REMOTE_ARGS}; status=\$?; rm -rf '$TARGET'; exit \$status"
