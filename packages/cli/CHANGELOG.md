# @bug-free-eureka/cli

## 0.1.0-beta.6

### Minor Changes

- d76c49a: **BREAKING:** the public API is cleaned up before 1.0.
  
  - **CLI:** `audit` without a config file now exits 2 instead of 0, because nothing was checked. Run `npx bug-free-eureka init` first, or pass `--config`. It also exits 2 when no enabled rule has an evidence file, as is the case right after `init`.
  - **Zod is no longer public.** The `*InputSchema` exports of core and `configSchema` of the CLI are gone. Use the new `validateRuleInput(ruleId, input)` and the plain input types, such as `LoginRateLimitInput`. Options that have a default are now optional in these types.
  - **Errors:** every error extends `BfeError`. The express codes are renamed: `BFE_RATE_LIMIT_OPTIONS` to `E_RATE_LIMIT_OPTIONS`, `BFE_STORE_TIMEOUT` to `E_STORE_TIMEOUT`, `BFE_REDIS_REPLY` to `E_REDIS_REPLY` and `BFE_AUDIT_OPTIONS` to `E_AUDIT_OPTIONS`. The CLI's `UsageError` has the code `E_USAGE`. `createRedisStore` throws `RateLimitOptionsError` instead of `TypeError` when `eval` is not a function.
  - **Internals are no longer exported:** `maskLocation`, `MASK`, `normalizeKey` and `isSensitiveKey` from core, `REDIS_HIT_SCRIPT` and `REDIS_RESET_SCRIPT` from express.
  
  Also changed:
  
  - Evidence files accept an optional `schemaVersion: 1`. Any other value is reported as `not_assessed`. Rule versions: BFE-001, 002, 003, 005, 006 and 007 are 2.1.0, BFE-004 is 4.1.0 and BFE-008 is 3.1.0.
  - The type of `SecurityReport.schemaVersion` is `string` (the value is still `"1.0"`). `SecurityFinding.id` is documented as the id of the finding; use `ruleId` to find the rule.
  - `runRules` accepts a registry created by the other build (ESM or CJS) of core.

### Patch Changes

- Updated dependencies [d76c49a]
  - @bug-free-eureka/core@0.1.0-beta.6

## 0.1.0-beta.5

### Patch Changes

- Updated dependencies [a32cc28]
  - @bug-free-eureka/core@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- Updated dependencies [003744a]
  - @bug-free-eureka/core@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- Updated dependencies [14df85f]
  - @bug-free-eureka/core@0.1.0-beta.3

## 0.1.0-beta.2

### Minor Changes

- f9e216e: Add rule BFE-002 (unsafe CORS on sensitive endpoints): Zod-validated `CorsInput`, declared-evidence decision table (credentialed wildcard or reflected origin, `null` origin, unanchored origin patterns, broad origins on sensitive routes), and CLI support through the `BFE-002` config key. Origin patterns are checked against a strict allowlist grammar (string scanning, never executed); broad forms fail and unrecognised forms are not assessed.
- f1c8267: Add rule BFE-004 (missing declared login rate-limit policy): Zod-validated `LoginRateLimitInput`, one aggregated finding per scan, limiter and gateway-policy judging (unbounded limit, spoofable key, in-memory store with multiple instances, excessive rate), `not_assessed` for undeclared gateway config and non-literal options. The CLI accepts `rules.BFE-004` in its config.
  
  BFE-004 2.0.0: duplicate limiter or route ids are rejected as invalid input (result no longer depends on order); unidentified stores with an unknown instance count and shared stores with an unknown failure mode on multiple instances are `not_assessed`; new optional `deployment.trustProxy` makes `req.ip`-keyed limiters fail when every hop is trusted and `not_assessed` when trust is unknown behind a possible proxy.
- 4a299bd: Add rule BFE-007 (stack traces in production error handling): Zod-validated `StackTracesInput`, a decision table for custom error handlers, the `errorhandler` package and Express's default handler against the declared `NODE_ENV`, and `builtinRules` registration. The CLI accepts `BFE-007` in its config and schema.
- f7f3844: Add rule BFE-008 (insecure session-cookie properties): checks declared express-session, cookie-session and res.cookie options (Secure, HttpOnly, SameSite, lifetime, default name, secret source). The CLI accepts a `BFE-008` entry in the config.

### Patch Changes

- Updated dependencies [f9e216e]
- Updated dependencies [f1c8267]
- Updated dependencies [4a299bd]
- Updated dependencies [f7f3844]
  - @bug-free-eureka/core@0.1.0-beta.2

## 0.1.0-beta.1

### Patch Changes

- 9ee2ea1: Package READMEs: describe the beta and how to install it (the core README on npm still said "placeholder").
- Updated dependencies [9ee2ea1]
  - @bug-free-eureka/core@0.1.0-beta.1

## 0.1.0-beta.0

### Minor Changes

- 0d37207: Add the `bug-free-eureka` CLI: `init` writes a safe JSON config (never overwrites without `--force`), and `audit` runs the built-in rules (BFE-001, 003, 005, 006) on JSON evidence files, with text, JSON and SARIF 2.1.0 output, atomic `--output`, `--fail-on` and documented exit codes (0, 1, 2, 3).

### Patch Changes

- Updated dependencies [c30adb5]
- Updated dependencies [5da821b]
- Updated dependencies [4f74a52]
- Updated dependencies [4f74a52]
- Updated dependencies [23a0795]
- Updated dependencies [5c51ab1]
  - @bug-free-eureka/core@0.1.0-beta.0
