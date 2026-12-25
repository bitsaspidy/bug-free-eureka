# Changelog

Versions are managed with [Changesets](https://github.com/changesets/changesets). Each package keeps its own generated changelog, which is the source of truth:

- [`@bug-free-eureka/core`](packages/core/CHANGELOG.md)
- [`@bug-free-eureka/cli`](packages/cli/CHANGELOG.md)
- [`@bug-free-eureka/express`](packages/express/CHANGELOG.md)

Release notes are also on the [GitHub releases page](https://github.com/bitsaspidy/bug-free-eureka/releases). There is no stable (1.0.0) release yet.

## Released betas

- **0.1.0-beta.0**: first public beta. Core rule engine, redaction utilities and rules BFE-001, BFE-003, BFE-005 and BFE-006; the CLI (`init`, `audit`, text, JSON and SARIF output, exit codes); the Express rate limiter and redacting audit logger.
- **0.1.0-beta.1**: package README fixes only (the npm pages still said "placeholder").

- **0.1.0-beta.2 to 0.1.0-beta.4**: rules BFE-002 (unsafe CORS), BFE-004 (login rate-limit policy), BFE-007 (stack traces) and BFE-008 (session cookies), then fixes to BFE-008 and to how scan limits are handled.
- **0.1.0-beta.5**: stricter default limits in BFE-004.
- **0.1.0-beta.6**: breaking API cleanup before 1.0. `audit` exits 2 when nothing would be checked, Zod is no longer part of the public API, and all errors share one code scheme.

Later changes are in the package changelogs. Check the releases page for what has been published.
