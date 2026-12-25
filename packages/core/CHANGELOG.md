# @bug-free-eureka/core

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

## 0.1.0-beta.5

### Minor Changes

- a32cc28: BFE-004 (login rate limit) has stricter defaults, so an audit that passed or warned before may now warn or fail:
  
  - It fails above 60 attempts per minute per key (was 600). The warning threshold stays at 30. A login route that relies on the `@bug-free-eureka/express` limiter defaults (100 per minute) changes from `warning` to `fail`; set an explicit limit such as `limit: 5, windowMs: 900_000`.
  - It warns when one window allows more than 100 attempts per key, however long the window is, because all of them can be used at once. For example, 1,000,000 attempts per 30 days passed before. This applies to limiters and declared gateway policies.
  
  To choose your own limits, set `options.failAttemptsPerMinute` or the new `options.warnAttemptsPerWindow` in the BFE-004 evidence. If you set only `warnAttemptsPerMinute` to more than 60, also set `failAttemptsPerMinute`, otherwise the input is invalid and the rule reports `not_assessed`. In TypeScript, code that builds a `LoginRateLimitInput` with `options` must also give `warnAttemptsPerWindow` (JSON evidence may omit it). The rule version is 4.0.0.

## 0.1.0-beta.4

### Minor Changes

- 003744a: Rules BFE-001 to BFE-006 and BFE-008 now reject input where `coverage.complete` is `true` but `coverage.limitsHit` is not empty, as BFE-007 already did. A scan that hit a limit did not see everything, so the rule reports `not_assessed` instead of a possible `pass`. If your evidence files contain this combination, set `complete` to `false`. Rule versions: BFE-001, 002, 003, 005 and 006 are 2.0.0; BFE-004 and BFE-008 are 3.0.0.

## 0.1.0-beta.3

### Patch Changes

- 14df85f: BFE-008 v2.0.0: model the express-session `proxy` option, `expires`, `domain` and `path`; treat `secure: "auto"` as true for res.cookie and cookie-session; align S4/S5 with the spec; reject option values on `cookieOptions: "absent"`.

## 0.1.0-beta.2

### Minor Changes

- f9e216e: Add rule BFE-002 (unsafe CORS on sensitive endpoints): Zod-validated `CorsInput`, declared-evidence decision table (credentialed wildcard or reflected origin, `null` origin, unanchored origin patterns, broad origins on sensitive routes), and CLI support through the `BFE-002` config key. Origin patterns are checked against a strict allowlist grammar (string scanning, never executed); broad forms fail and unrecognised forms are not assessed.
- f1c8267: Add rule BFE-004 (missing declared login rate-limit policy): Zod-validated `LoginRateLimitInput`, one aggregated finding per scan, limiter and gateway-policy judging (unbounded limit, spoofable key, in-memory store with multiple instances, excessive rate), `not_assessed` for undeclared gateway config and non-literal options. The CLI accepts `rules.BFE-004` in its config.
  
  BFE-004 2.0.0: duplicate limiter or route ids are rejected as invalid input (result no longer depends on order); unidentified stores with an unknown instance count and shared stores with an unknown failure mode on multiple instances are `not_assessed`; new optional `deployment.trustProxy` makes `req.ip`-keyed limiters fail when every hop is trusted and `not_assessed` when trust is unknown behind a possible proxy.
- 4a299bd: Add rule BFE-007 (stack traces in production error handling): Zod-validated `StackTracesInput`, a decision table for custom error handlers, the `errorhandler` package and Express's default handler against the declared `NODE_ENV`, and `builtinRules` registration. The CLI accepts `BFE-007` in its config and schema.
- f7f3844: Add rule BFE-008 (insecure session-cookie properties): checks declared express-session, cookie-session and res.cookie options (Secure, HttpOnly, SameSite, lifetime, default name, secret source). The CLI accepts a `BFE-008` entry in the config.

## 0.1.0-beta.1

### Patch Changes

- 9ee2ea1: Package READMEs: describe the beta and how to install it (the core README on npm still said "placeholder").

## 0.1.0-beta.0

### Minor Changes

- c30adb5: Add the security rule engine: finding and report types, rule registry, deterministic runner with injected clock, not_assessed handling for crashing or invalid rules, evidence secret masking, and the report builder.
- 5da821b: Add rule BFE-001 (missing recommended security headers): Zod-validated `SecurityHeadersInput`, one aggregated finding per scan, helmet expansion, proxy and sample aware decision table, and `builtinRules` registry export.
- 4f74a52: Add rule BFE-003 (missing request-size limit): Zod-validated `RequestSizeInput`, one aggregated finding per scan, body-parser, multer and custom-reader judging, proxy-aware adjustment (never fails behind an undescribed proxy), and `builtinRules` registry export.
- 4f74a52: Add rule BFE-006 (unsafe trusted-proxy configuration): Zod-validated `TrustedProxyInput`, strict IPv4/IPv6/CIDR parsing without regular expressions, topology-aware decision table, and `builtinRules` registry export.
- 23a0795: Add rule BFE-005 (sensitive data in configured logging) with a Zod-validated `SensitiveLoggingInput`, and a bounded deep redaction utility (`redact`, `redactHeaders`, `isSensitiveKey`) that masks auth headers, cookies, passwords, OTPs and tokens in nested objects, arrays, Maps, Sets and Errors.

### Patch Changes

- 5c51ab1: Keep the line number of safe `file:line` evidence locations in findings and reports (only the path is masked), instead of masking locations such as `src/auth.ts:12` to `:****`.
