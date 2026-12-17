# Changelog

Versions are managed with [Changesets](https://github.com/changesets/changesets). Each package keeps its own generated changelog, which is the source of truth:

- [`@bug-free-eureka/core`](packages/core/CHANGELOG.md)
- [`@bug-free-eureka/cli`](packages/cli/CHANGELOG.md)
- [`@bug-free-eureka/express`](packages/express/CHANGELOG.md)

Release notes are also on the [GitHub releases page](https://github.com/bitsaspidy/bug-free-eureka/releases). There is no stable (1.0.0) release yet.

## Released betas

- **0.1.0-beta.0**: first public beta. Core rule engine, redaction utilities and rules BFE-001, BFE-003, BFE-005 and BFE-006; the CLI (`init`, `audit`, text, JSON and SARIF output, exit codes); the Express rate limiter and redacting audit logger.
- **0.1.0-beta.1**: package README fixes only (the npm pages still said "placeholder").

## On `main`, not yet released

The package changelogs already list a `0.1.0-beta.2` entry that adds rules BFE-002 (unsafe CORS), BFE-004 (login rate-limit policy), BFE-007 (stack traces) and BFE-008 (session cookies). At the time of writing there is no git tag for it, and no release date is promised. Check the package changelogs and the releases page for what has actually been published.
