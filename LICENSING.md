# Licensing

## Project license

Original SpectrumDesktop code is licensed under the **GNU General Public License, version 3 only** (`GPL-3.0-only`). The full text is in [LICENSE](LICENSE).

This applies to the Go API, SvelteKit shell, deployment tooling, original catalog app code, and original WebAssembly cores unless a directory contains a different license.

The `SpectrumDesktop` name, logo, and visual identity are not licensed by the GPL. See the trademark note below.

## Per-component matrix

| Path | License | Notes |
|---|---|---|
| `services/api/`, `apps/web/`, `packages/`, `scripts/`, `deploy/` | GPL-3.0-only | Original project code |
| `apps/acars-app/`, `adsb-app/`, `connect-app/`, `digi-app/`, `event-viewer-app/`, `iridium-app/`, `iridium-core/`, `ism-app/`, `kiss-app/`, `meshcore-app/`, `nanovna-app/`, `openitc-app/`, `openitc-core/`, `pocsag-app/`, `predict-app/`, `sdr-app/`, `sdr-core/`, `signal-library-app/`, `sitesim-app/`, `spectrum-sweep-app/`, `trunking-app/`, `tv-app/`, `tv-core/` | GPL-3.0-only | Original app wrappers and cores, except third-party files noted below |
| `apps/dect-app/`, `apps/dect-core/` | MIT | Upstream DeDECTive work |
| `apps/meshcore-core/` | MIT | MeshCoreSniffer-derived core |
| `apps/meshcore-trx-app/`, `apps/meshcore-trx-core/` | MIT | SarahRoseLives/MeshCoreTRX-derived work |
| `apps/sitesim-core/` | MIT | SarahRoseLives/SiteSim-derived P25 source |
| `apps/trunking-core/` | MIT and ISC | RadioFoundry P25 code and mbelib IMBE tables |
| `apps/*/vendor/`, `apps/predict-app/vendor/`, Leaflet bundles | MIT, BSD-2-Clause, BSD-3-Clause, or as stated | See individual license files |
| `apps/meshcore-core/src/ed25519/` | zlib | orlp/ed25519 |
| RTL-SDR browser driver | Apache-2.0 | Adapted `rtlsdr.js`; notice retained |
| HackRF browser driver | MIT | Adapted `hackrf.js`; notice retained |
| Airspy browser driver | BSD-3-Clause | Adapted from `airspyone_host`; notice retained |
| NanoVNA serial client | GPL-3.0-only | Clean-room implementation; no GPL host-client code |
| OpenITC core | GPL-3.0-only | Original GPL-2.0-or-later source relicensed by the copyright owner |
| HackDVBS-derived DVB-S encoder | GPL-3.0-only | Upstream has no license file; copyright owner permission recorded in `THIRD_PARTY_NOTICES.md` |
| SiteSim P25 source | MIT | Relicensed for the GPL-3.0-only SiteSim app by the copyright owner |
| MeshCoreTRX | MIT | Upstream-derived PHY and engine code |

Existing MIT, ISC, Apache-2.0, BSD, and zlib components are compatible with GPLv3 and remain under their original terms. Their notices are preserved.

## App bundles

Catalog app directories contain their own `LICENSE` where they differ from the root project. The GPLv3 text is included with original app bundles. If an app contains third-party code, its notices and license files are retained alongside it.

## Contributions

App and catalog contributions are accepted under `GPL-3.0-only` unless the target directory has a different license. Shell and backend changes are maintained by the project owner. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Source and network use

The repository is the corresponding source for the project. Anyone distributing a modified version must comply with GPLv3, including providing the complete corresponding source and preserving license notices.

## Trademark

The GPL grants rights to the code, not to the SpectrumDesktop name, logo, or trade dress. Forks must use a different name and visual identity unless they have written permission.

## No warranty

The software is provided without warranty. See the GPLv3 text in [LICENSE](LICENSE).
