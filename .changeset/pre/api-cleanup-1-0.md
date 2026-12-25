---
"@bug-free-eureka/core": minor
"@bug-free-eureka/express": minor
"@bug-free-eureka/cli": minor
---

**BREAKING:** the public API is cleaned up before 1.0.

- **CLI:** `audit` without a config file now exits 2 instead of 0, because nothing was checked. Run `npx bug-free-eureka init` first, or pass `--config`. It also exits 2 when no enabled rule has an evidence file, as is the case right after `init`.
- **Zod is no longer public.** The `*InputSchema` exports of core and `configSchema` of the CLI are gone. Use the new `validateRuleInput(ruleId, input)` and the plain input types, such as `LoginRateLimitInput`. Options that have a default are now optional in these types.
- **Errors:** every error extends `BfeError`. The express codes are renamed: `BFE_RATE_LIMIT_OPTIONS` to `E_RATE_LIMIT_OPTIONS`, `BFE_STORE_TIMEOUT` to `E_STORE_TIMEOUT`, `BFE_REDIS_REPLY` to `E_REDIS_REPLY` and `BFE_AUDIT_OPTIONS` to `E_AUDIT_OPTIONS`. The CLI's `UsageError` has the code `E_USAGE`. `createRedisStore` throws `RateLimitOptionsError` instead of `TypeError` when `eval` is not a function.
- **Internals are no longer exported:** `maskLocation`, `MASK`, `normalizeKey` and `isSensitiveKey` from core, `REDIS_HIT_SCRIPT` and `REDIS_RESET_SCRIPT` from express.

Also changed:

- Evidence files accept an optional `schemaVersion: 1`. Any other value is reported as `not_assessed`. Rule versions: BFE-001, 002, 003, 005, 006 and 007 are 2.1.0, BFE-004 is 4.1.0 and BFE-008 is 3.1.0.
- The type of `SecurityReport.schemaVersion` is `string` (the value is still `"1.0"`). `SecurityFinding.id` is documented as the id of the finding; use `ruleId` to find the rule.
- `runRules` accepts a registry created by the other build (ESM or CJS) of core.
