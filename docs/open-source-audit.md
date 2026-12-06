# Open-Source Publication Audit

Date: 2026-12-05

## Scope

Prepared the repository for a possible GPLv3 publication without changing GitHub repository visibility. Release 66 is committed as `9a34756`; the publication-prep changes are committed in the GPLv3 publication-prep commit.

## License decision

- Original project code: `GPL-3.0-only`.
- App wrappers and original cores: `GPL-3.0-only`.
- Upstream-derived MIT, ISC, Apache-2.0, BSD, and zlib components retain their original licenses.
- OpenITC, HackDVBS-derived Spectrum TV code, and SiteSim source are covered by the copyright owner's recorded permission.
- Shell and backend contributions are owner-maintained; external app contributions are accepted.
- No hosted CI is added because of cost.

See `LICENSE` and `LICENSING.md`.

## History and credential audit

Scanned all reachable history, branches, and tracked files.

Findings:

- No private keys, live Stripe/GitHub/AWS tokens, webhook secrets, or session secrets were found.
- No `.env`, deploy runtime state, database dump, customer file data, or generated app/media data has ever been tracked.
- Test credentials are placeholders used only against local fixtures.
- The repository history contains previous personal email addresses and one production VPS address in documentation.
- Current documentation is sanitized, but **the old history still contains that information**.
- No history rewrite has been performed.

## Contributor and provenance audit

- Git history is authored by the project owner; no external contributor copyright was found.
- Third-party provenance is documented in `THIRD_PARTY_NOTICES.md` and `docs/licensing.md`.
- Adapted code retains its original license files and notices.
- A legal review is still recommended before publication.

## Blockers before making the repository public

1. Choose one of:
   - publish a fresh repository from a sanitized tree, or
   - rewrite history with a tested `git filter-repo` pass and force-update the remote.
2. Create and monitor `support@spectrumdesktop.com`; the legal pages now use it.
3. Confirm trademark and fork naming policy.
4. Re-run the full history scan after any history rewrite.
5. Run the local release checks after the licensing and documentation changes.
6. Change GitHub visibility intentionally; that action is not reversible for caches and forks.

Until these are complete, the repository should remain private.
