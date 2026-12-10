# Governance

Bug-Free Eureka is a small project with one maintainer. This file says who decides what, and how that can change.

## Roles

| Role | Who | Can do |
|---|---|---|
| Owner and maintainer | Devavrat Singh ([@bitsaspidy](https://github.com/bitsaspidy)) | Merges to `main`, approves and runs npm releases, changes repository settings, handles security reports and Code of Conduct reports |
| Contributor | Anyone who opens an issue or pull request | Proposes changes, reviews, and discusses |

There are no other maintainers today. AI agents work on the code under the owner's direction (see [`docs/AI_TEAM.md`](docs/AI_TEAM.md)), but they never merge, publish, or change settings.

## How decisions are made

- **Day-to-day changes:** a pull request is merged once the owner approves it and the required CI checks pass.
- **Larger changes** (new rules, public API changes, breaking changes, new runtime dependencies): open an issue first. The owner decides after discussion and records the reason in the issue or pull request.
- **Security-sensitive changes** (redaction, parsing, file access, network, auth, output formats, dependencies) need the owner's review.
- **Vulnerabilities** are never discussed in public. Follow [SECURITY.md](SECURITY.md).
- **Releases** follow the [release policy](docs/release-policy.md). Only the owner publishes.

The owner has the final say. If a decision is disputed, say so in the issue, and the owner explains the outcome there.

## Becoming a maintainer

The project may add maintainers as it grows. A contributor may be invited after a sustained record of reviewed, merged work and good conduct. The owner makes the invitation. New maintainers will be listed in this file with their permissions.

## Sponsorship and decisions

Sponsors do not buy decisions, priority, fixes, or roadmap control. See [SPONSORS.md](SPONSORS.md).

## Code of Conduct

Everyone in project spaces follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Changing this file

Changes to governance go through a pull request that the owner approves.
