# Release policy

How Bug-Free Eureka versions and publishes `@bug-free-eureka/core`, `@bug-free-eureka/express` and `@bug-free-eureka/cli`. The first release, `0.1.0-beta.0`, was published on 10 December 2026 by the release workflow with provenance; `0.1.0-beta.1` followed the same day (package README fixes), `0.1.0-beta.2` on 17 December 2026 (rules BFE-002, 004, 007 and 008, so all eight rules), and `0.1.0-beta.3` later that day (BFE-008 fixes), `0.1.0-beta.4` on 22 December 2026 (an unfinished scan can no longer pass as complete), `0.1.0-beta.5` on 25 December 2026 (stricter BFE-004 login limits), and `0.1.0-beta.6` later that day (breaking API cleanup before 1.0).

## Rules

- [SemVer](https://semver.org) and [Changesets](https://github.com/changesets/changesets). Before 1.0, a breaking change is a minor bump and its changeset says **BREAKING**.
- The three packages are linked, so they share version numbers.
- Only the owner (@bitsaspidy) approves a publish. Agents and contributors never publish, and they never create npm tokens or change repository or npm settings.
- Publishing runs only from `main`, only in the [release workflow](https://github.com/bitsaspidy/bug-free-eureka/blob/main/.github/workflows/release.yml), only after the owner approves the `npm-release` environment.
- npm [trusted publishing](https://docs.npmjs.com/trusted-publishers) (OIDC) only, with [provenance](https://docs.npmjs.com/generating-provenance-statements). There is no `NPM_TOKEN` secret, and no workflow triggered by a pull request has publish credentials.
- A bad release is fixed forward with a patch. `npm unpublish` is a last resort for leaked secrets or malware.

## What SemVer covers

- **Exports.** Only what a package's entry point exports is public. Tests list the exported names of core and express, so a change there is always deliberate. Zod is used internally and never appears in the published types (`npm run verify:packages` checks this).
- **Error codes.** Errors extend `BfeError` and carry an `E_*` code. A new code is a minor change. Renaming or removing one is breaking.
- **Evidence files.** The optional `schemaVersion` is `1`. A new optional field is a minor change and keeps `1`. An older version of the tool reports evidence with a field it does not know as `not_assessed`, never as a pass. A removed field or a changed meaning gets a new number and a major release.
- **Reports.** `schemaVersion` is `"1.0"`. A minor increase only adds fields. `ruleId` names the rule. `id` identifies the finding; the two are equal today, but a rule may report several findings in a later minor release.
- **Rule results.** A rule has its own version. A stricter rule can turn a pass into a fail, so its changeset always says so.
- **CLI.** Commands, options and exit codes are covered. The wording of messages and of the text report is not.

## How a release happens

1. **Changesets in PRs.** A PR that changes a published package adds a changeset (`npm run changeset`).
2. **Version PR.** On every push to `main`, the release workflow's `verify` job runs lint, typecheck, tests, the build and the package checks. If no publish is pending, the `version` job opens or updates the **`chore(release): version packages`** PR. That PR bumps versions, writes `CHANGELOG.md` files, syncs the `version` constants in the sources (`scripts/sync-versions.mjs`) and updates `package-lock.json`.
3. **Owner merges the version PR.** The next `verify` run sees package versions that are not on npm yet (`npm run release:status`) and starts the `publish` job.
4. **Owner approves the `npm-release` environment.** Until then the job waits. After approval it builds, re-runs the package checks, runs `changeset publish` with `NPM_CONFIG_PROVENANCE=true` (the same as `npm publish --provenance`), pushes the release tags and creates GitHub releases.

The version PR is opened by `github-actions[bot]` with the default `GITHUB_TOKEN`. GitHub does not start other workflows for such PRs, so CI does not run on it automatically. Close and reopen the PR to trigger CI, or push a commit to its branch.

## Prereleases (`0.1.0-beta.N`)

1. In a PR, run `npx changeset pre enter beta` and commit `.changeset/pre.json`. After merge, version PRs produce `0.1.0-beta.0`, `0.1.0-beta.1`, and so on. The WO-012 PR does this; once it is merged, `main` is in beta pre mode.
2. Prereleases are published under the npm dist-tag `beta`. Testers use `npm install @bug-free-eureka/core@beta`. While there is no stable version, `latest` also points at the newest beta, so `npm install @bug-free-eureka/core` installs a beta too. Changesets does not move `latest` for prereleases: after each beta publish the owner runs `npm dist-tag add <pkg>@<version> latest` for each package (see below).
3. To leave beta, run `npx changeset pre exit` in a PR. The next version PR produces the stable version. The changesets decide its number: the beta ones are all minor or patch, so on their own they produce `0.1.0`. For `1.0.0`, add a changeset in the same PR that marks all three packages `major`. Before merging the version PR, check that all three packages say `1.0.0`.

CI runs this path as a dry run on every PR (the `Prerelease dry run` job): it enters beta mode (or keeps it, if `.changeset/pre.json` already exists), versions, builds, tests and installs the beta tarballs, and commits nothing.

## Package checks (every PR and every release)

`npm run build && npm run verify:packages` ([scripts/verify-packages.mjs](https://github.com/bitsaspidy/bug-free-eureka/blob/main/scripts/verify-packages.mjs)):

- **Contents.** Each tarball holds only `dist/`, `README.md`, `LICENSE` and `package.json` (the CLI also ships `schema/`). Tests, fixtures and sources fail the check. No file may contain a build-machine path, and every source map must point inside its package.
- **Metadata and types.** [`publint`](https://publint.dev) and [`@arethetypeswrong/cli`](https://arethetypeswrong.github.io) check the `exports` map and that types resolve for both `import` and `require`.
- **Clean install.** The three tarballs are installed into a fresh temporary project, then ESM `import`, CJS `require`, `bug-free-eureka --version` and `bug-free-eureka audit` (on `examples/quickstart`) must work.

`npm run verify:versions` checks that each package's exported `version` matches its `package.json`.

## First publish: what it took (done)

Kept as a record. None of this can be done by an agent. Check npm's docs at the time, because trusted-publishing details can change.

- **Placeholders.** npm only lets you add a trusted publisher to a package that exists (`npm trust` returned 404 before). Each package got a one-time `0.0.0-beta.0` placeholder with no code (`npm publish --access public --tag beta`, 2FA). The placeholders are now deprecated.
- **Trusted publishers** were added with `npm trust github <pkg> --file release.yml --repo bitsaspidy/bug-free-eureka --env npm-release --allow-publish`.
- **Version PR.** The `version` job needs the repository setting "Allow GitHub Actions to create and approve pull requests".
- **Environment.** `npm-release` has the owner as required reviewer, deployment branch `main` only, and admin bypass off.
- **Dist-tags.** Changesets published `0.1.0-beta.0` under `beta` only, so `latest` still pointed at the placeholder. It was moved with `npm dist-tag add <pkg>@0.1.0-beta.0 latest`. Check `npm view <pkg> dist-tags` after every publish while there is no stable version.

## Owner checklist (original)

1. **npm scope.** Create or confirm the npm organization `bug-free-eureka`, so you own the `@bug-free-eureka` scope. Check with `npm view @bug-free-eureka/core` (a 404 means the name is free) and `npm org ls bug-free-eureka`. Turn on 2FA for the account and the org.
2. **GitHub environment.** In the repository settings, create the environment **`npm-release`**: add yourself as a required reviewer, turn on "Prevent self-review" only if another maintainer exists, and limit deployment branches to `main`.
3. **Trusted publishers.** On npmjs.com, for each of `@bug-free-eureka/core`, `@bug-free-eureka/express` and `@bug-free-eureka/cli`, add a GitHub Actions trusted publisher: organization or user `bitsaspidy`, repository `bug-free-eureka`, workflow file `release.yml`, environment `npm-release`. If npm only allows this on an existing package, do a one-time manual publish of each package from your machine with 2FA first (see step 5), then add the trusted publisher.
4. **After trusted publishing works**, in each package's npm settings, set publishing access to require 2FA and disallow tokens, so only the workflow can publish.
5. **First publish.**
   1. Decide on beta: merge a PR with `npx changeset pre enter beta` (recommended for v0.1).
   2. Merge the version PR the workflow opens (after its CI passes; see the note above).
   3. Approve the `npm-release` environment run.
   4. Check the results: `npm view @bug-free-eureka/core@beta` (or the version), the provenance badge on npmjs.com, and the GitHub release and tags.
   5. Open the beta: create the `beta-feedback` label and point testers at the [beta testing guide](./beta.md).
6. **Branch protection.** Require the CI checks, including `Packages / *` and `Prerelease dry run`, on `main`.
