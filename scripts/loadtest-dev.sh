#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "loadtest: local development API only; refusing non-loopback targets" >&2
go run ./services/api/cmd/forge-loadtest "$@"
