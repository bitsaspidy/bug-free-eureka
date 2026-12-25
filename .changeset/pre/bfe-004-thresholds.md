---
"@bug-free-eureka/core": minor
---

BFE-004 (login rate limit) has stricter defaults, so an audit that passed or warned before may now warn or fail:

- It fails above 60 attempts per minute per key (was 600). The warning threshold stays at 30. A login route that relies on the `@bug-free-eureka/express` limiter defaults (100 per minute) changes from `warning` to `fail`; set an explicit limit such as `limit: 5, windowMs: 900_000`.
- It warns when one window allows more than 100 attempts per key, however long the window is, because all of them can be used at once. For example, 1,000,000 attempts per 30 days passed before. This applies to limiters and declared gateway policies.

To choose your own limits, set `options.failAttemptsPerMinute` or the new `options.warnAttemptsPerWindow` in the BFE-004 evidence. If you set only `warnAttemptsPerMinute` to more than 60, also set `failAttemptsPerMinute`, otherwise the input is invalid and the rule reports `not_assessed`. In TypeScript, code that builds a `LoginRateLimitInput` with `options` must also give `warnAttemptsPerWindow` (JSON evidence may omit it). The rule version is 4.0.0.
