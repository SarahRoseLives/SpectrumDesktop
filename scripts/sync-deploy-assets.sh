#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${FORGE_REMOTE:-SpectrumDesktop}"

cd "$ROOT"
tar --exclude='deploy/runtime' -czf - deploy | sshm exec "$REMOTE" 'cd /srv/forge && tar xzf -'
