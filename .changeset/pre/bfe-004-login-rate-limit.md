---
"@bug-free-eureka/core": minor
"@bug-free-eureka/cli": minor
---

Add rule BFE-004 (missing declared login rate-limit policy): Zod-validated `LoginRateLimitInput`, one aggregated finding per scan, limiter and gateway-policy judging (unbounded limit, spoofable key, in-memory store with multiple instances, excessive rate), `not_assessed` for undeclared gateway config and non-literal options. The CLI accepts `rules.BFE-004` in its config.

BFE-004 2.0.0: duplicate limiter or route ids are rejected as invalid input (result no longer depends on order); unidentified stores with an unknown instance count and shared stores with an unknown failure mode on multiple instances are `not_assessed`; new optional `deployment.trustProxy` makes `req.ip`-keyed limiters fail when every hop is trusted and `not_assessed` when trust is unknown behind a possible proxy.
