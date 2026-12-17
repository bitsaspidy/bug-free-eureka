# Threat model

This page describes what Bug-Free Eureka protects, where it trusts or distrusts input, and what it does not cover. It is based on the code in this repository, not on a formal audit. Read it with [Limitations](/limitations). Report vulnerabilities privately, as described in `SECURITY.md`.

## Assets

- **The user's machine and CI runner**, which run the CLI against files the user (or a pull request author) supplies.
- **Secrets in the user's application**: tokens, cookies, passwords and keys that may appear in evidence files, logs or request data.
- **Integrity of results**: a report must not hide a problem or invent a pass.
- **Availability of the user's Express app** when the optional middleware is installed.

## Trust boundaries and threats

| Boundary | Threat | Existing mitigation | Where |
| --- | --- | --- | --- |
| Scanned project files and evidence JSON | Code execution or resource exhaustion through a hostile project | The audit never imports, requires or runs scanned code. Evidence is plain JSON, read as a regular file of at most 8 MiB, never from FIFOs or devices, then validated with Zod. | `packages/cli/src/fs-safe.ts` (`readSmallFile`, `MAX_INPUT_BYTES`), `packages/core/src/engine/schemas.ts` |
| Evidence values such as CORS origin patterns | Pattern strings executed as code or as expensive regular expressions | Patterns are checked by string scanning against an allowlist grammar and never executed; unknown forms become `not_assessed`. | `docs/rules/BFE-002.md`, `packages/core/src/rules/bfe-002-cors.ts` |
| CLI arguments and config paths | Path traversal or symlink escape to read or overwrite files outside the project | Every path is resolved against the project root and refused if it escapes lexically or through symlinks. Error messages do not echo the path. Windows device names are refused on every platform. Output files are written atomically (temp file, `wx`, rename). | `packages/cli/src/fs-safe.ts` (`resolveInside`, `isReservedName`, `writeAtomic`) |
| Rule logic | Non-reproducible or manipulated results | Rules are deterministic: no network, clock or randomness (the clock is injected). A rule that throws or gets invalid input yields `not_assessed`, not a pass. | `packages/core/src/engine/run.ts` |
| Reports, logs and errors | Leaking secrets in evidence, findings or SARIF | Evidence is masked before it enters a report (`mask` never reveals content or length); a bounded deep `redact` masks sensitive keys, auth headers and cookies; value patterns are linear-time and input is length-capped. CLI error messages carry no user-supplied values. | `packages/core/src/engine/mask.ts`, `packages/core/src/engine/redact.ts`, `packages/cli/src/errors.ts` |
| Report consumers (JSON, SARIF, code-scanning tools) | Misreading `not_assessed` as a pass | `not_assessed` has SARIF level `none` and kind `review`, and is labelled "not a pass" in text output. `--fail-on-unassessed` makes it fail a build. | `packages/cli/src/output/sarif.ts` (`classify`), `packages/cli/src/output/text.ts` |
| Express requests to the rate limiter | Bypass by choosing the client address; memory exhaustion by many keys | The limiter keys on `req.ip` and never parses forwarded headers itself. It warns when `trust proxy` is `true`. Keys are hashed (SHA-256) and IPv6 is grouped to /64. The in-memory store is bounded (`maxKeys`, default 100 000) and evicts the oldest keys. | `packages/express/src/rate-limit.ts` (`ipKey`, `hashKey`), `packages/express/src/stores.ts` |
| `X-Forwarded-For` | A client forges the header to pick its own `req.ip` | Not trusted by default. It only counts if the user sets Express `trust proxy`; rules BFE-004 and BFE-006 check the declared setting. The guide asks for an exact hop count or proxy addresses. | `packages/express/src/rate-limit.ts` (warning near line 200), `docs/deployment.md` |
| Redis store | A slow or failing store blocks or silently disables the limiter | Each store call has a timeout (`storeTimeoutMs`, default 100 ms). On error or timeout the limiter is `fail-open` by default (request passes) or `fail-closed` (answers 503) when chosen. A failing logger never affects the request. Counters are updated by one atomic script. | `packages/express/src/rate-limit.ts` (`onStoreError`), `packages/express/src/stores.ts` |
| Audit log events | Secrets written to the user's log sink | Headers, query and body pass through core redaction before the sink; query and body are off by default; extra names can be added with `sensitiveKeys`. | `packages/express/src/audit-log.ts` |
| Supply chain and releases | Tampered CI or packages | Actions are pinned to commit SHAs with read-only default permissions; packages are published through npm trusted publishing with provenance; tarball contents are verified in CI. | `.github/workflows/`, `docs/release-policy.md` |

## Known limits and out of scope

- **Evidence is declared, not observed.** The CLI trusts the facts a user writes. Wrong evidence gives a wrong result. Nothing probes the running app.
- **Redaction is by name and pattern.** A secret under an innocent name, or in an unusual format, can be missed. Depth is bounded (default 8 levels); deeper values become `[MaxDepth]`.
- **Fail-open is the default** for a failing rate-limit store. Use `fail-closed` for login routes if availability of the limiter matters more than availability of the route.
- **The in-memory store is per process.** It does not share counts across instances.
- **Not covered:** a compromised user machine or CI runner, a malicious dependency of the user's app, denial of service at the network layer, vulnerabilities in the scanned application's own code, TLS and proxy behaviour that was not declared, and anything a rule does not implement.
- **Severities are defaults**, not a risk judgment.
- **No formal audit.** No third-party security audit has been done. A passing report is not a security guarantee.
