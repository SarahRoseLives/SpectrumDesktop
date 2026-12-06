# Security Policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability.

Use GitHub's private vulnerability reporting on this repository when it is available:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Include the affected version or commit, impact, reproduction steps, and any suggested fix.

If private reporting is unavailable, contact the repository owner through their GitHub profile before disclosing details publicly.

## Scope

In scope:

- Authentication, session, invitation, reset, and CSRF/origin bypasses
- Authorization or account-isolation failures
- Stripe, Patreon, Resend, or webhook signature/replay issues
- Dynamic app sandbox, capability, DeviceBroker, or bridge escapes
- Stored XSS, CSP bypasses, and cross-origin data exposure
- File upload, path traversal, or content-addressing issues
- Secret leakage or production-data exposure
- Denial-of-service issues that are practical on a small VPS

Out of scope:

- Reports requiring physical access to a user's machine
- Browser or hardware-vendor vulnerabilities with no project-specific impact
- Social engineering
- Spam or volumetric attacks without a project-specific weakness
- Issues in a locally modified deployment that are not present in this repository

## Research rules

- Test only against your own accounts and local development instances.
- Do not access, modify, or retain another person's data.
- Do not run destructive, high-volume, or denial-of-service testing against production.
- Do not publish exploit details before a fix is available.
- Do not use findings to bypass Premium entitlements, rate limits, or account controls.

## Supported versions

Security fixes target the current `main` branch and the active production release. Older catalog app releases may remain available for rollback but are not separately supported.

## Disclosure

The project will acknowledge a report, investigate, and coordinate a disclosure window. There is no bug bounty program.
