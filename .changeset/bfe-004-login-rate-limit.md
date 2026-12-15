---
"@bug-free-eureka/core": minor
"@bug-free-eureka/cli": minor
---

Add rule BFE-004 (missing declared login rate-limit policy): Zod-validated `LoginRateLimitInput`, one aggregated finding per scan, limiter and gateway-policy judging (unbounded limit, spoofable key, in-memory store with multiple instances, excessive rate), `not_assessed` for undeclared gateway config and non-literal options. The CLI accepts `rules.BFE-004` in its config.
