---
name: release-gate
description: Pre-release go/no-go for a Bug-Free Eureka version (v0.x / v1.0) — runs the blueprint's 9-point release checklist with evidence, clean external install, package contents, changelog and docs-claims review. Use before asking the owner to approve any npm publish.
---

# Release gate

Lead coordinates; qa-engineer and security-reviewer supply evidence; owner decides.

| # | Gate | Evidence required | Who |
|---|---|---|---|
| 1 | OS × Node matrix green | link to CI run on the release commit | devops-release |
| 2 | Every enabled rule has pass/fail/not_assessed fixtures | list per rule | qa-engineer |
| 3 | Adversarial tests reviewed | security-reviewer report | security-reviewer |
| 4 | No unaccepted blocking vulnerabilities | `npm audit --omit=dev`, CodeQL, Dependabot status | security-reviewer |
| 5 | No secrets in reports/logs | `redaction-check` result | qa-engineer |
| 6 | Clean external install | temp project: `npm init -y && npm i <tarballs>`; ESM + CJS import; CLI `--version`, `audit` on `examples/quickstart` (evidence files); import check against `examples/express-basic` | qa-engineer |
| 7 | Package contents verified | `npm pack --dry-run` per package | devops-release |
| 8 | Docs & platform claims accurate | README/docs vs. CI evidence; nothing "supported" that isn't tested | docs-community + lead |
| 9 | Owner approval | owner approves the `npm-release` environment run | **owner only** |

Also: changesets present and CHANGELOG readable; version numbers consistent across packages; Git tag matches.

## Stable (1.0.0) only
* Exit prerelease mode: `npx changeset pre exit` in its own PR (`.changeset/pre.json` currently has `tag: beta`), **together with a changeset that marks all three packages `major`**. All beta changesets are minor or patch, so without it the release PR versions to `0.1.0`, not `1.0.0`. Before the owner merges the release PR, check that all three `package.json` files say `1.0.0`.
* After publish: `latest` → `1.0.0`; keep `beta` pointing at the last beta or move it forward (owner decides; `npm dist-tag` is an owner action).
* README: drop "public beta" status, install lines without `@beta`, npm badge without `/beta`; `docs/beta.md` and `docs/release-policy.md` updated.
* Every BLUEPRINT §8 rule targeted at or before v0.4 is implemented, or the owner has explicitly deferred it in writing.

## After every publish
1. Small PR bumping version mentions in README (status line, Packages table, Install section) and docs (owner rule: README on every update).
2. Once merged: run the `wiki-sync` skill (Releases, Home, Getting-Started, Beta-Testing).
3. Verify: `npm view @bug-free-eureka/core dist-tags` and `npm audit signatures` in a clean temp project.

Output a table with ✅ / ❌ / ⚠️ per gate and the evidence link. Any ❌ = NO-GO. Use the built-in `engineering:deploy-checklist` skill for anything not covered here.
