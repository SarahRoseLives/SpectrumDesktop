#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${FORGE_REMOTE:-SpectrumDesktop}"
RELEASE="${1:-$(date -u +%Y%m%d-%H%M%S)}"
case "$RELEASE" in
*[!A-Za-z0-9._-]*)
	echo "release must contain only letters, numbers, dots, dashes, or underscores" >&2
	exit 1
	;;
esac

API_IMAGE="${FORGE_API_IMAGE:-forgedesktop-api}:${RELEASE}"
WEB_IMAGE="${FORGE_WEB_IMAGE:-forgedesktop-web}:${RELEASE}"
export API_IMAGE WEB_IMAGE DOCKER_BUILDKIT=0

cd "$ROOT"

echo "==> building ${API_IMAGE} locally"
docker build --network host -f services/api/Dockerfile -t "$API_IMAGE" services/api
echo "==> building ${WEB_IMAGE} locally"
docker build --network host -f apps/web/Dockerfile -t "$WEB_IMAGE" .

echo "==> transferring images to ${REMOTE}"
docker save "$API_IMAGE" "$WEB_IMAGE" | gzip -1 | sshm exec "$REMOTE" 'gunzip | docker load'

echo "==> releasing ${RELEASE} without rebuilding on the server"
sshm exec "$REMOTE" "cd /srv/forge && FORGE_SKIP_BUILD=1 ./deploy/deploy.sh ${RELEASE}"
