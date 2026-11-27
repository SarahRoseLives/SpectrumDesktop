#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
pnpm dlx esbuild@0.25.12 apps/predict-app/satellite-entry.js \
	--bundle --format=iife --global-name=satellite \
	--outfile=apps/predict-app/vendor/satellite.js --minify --target=es2022
cp node_modules/satellite.js/LICENSE.md apps/predict-app/vendor/satellite.js.LICENSE
cp node_modules/leaflet/dist/leaflet.js apps/predict-app/vendor/leaflet.js
cp node_modules/leaflet/dist/leaflet.css apps/predict-app/vendor/leaflet.css
cp node_modules/leaflet/dist/images/* apps/predict-app/vendor/images/
cp node_modules/leaflet/LICENSE apps/predict-app/vendor/leaflet.LICENSE
