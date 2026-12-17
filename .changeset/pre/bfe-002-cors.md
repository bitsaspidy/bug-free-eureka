---
"@bug-free-eureka/core": minor
"@bug-free-eureka/cli": minor
---

Add rule BFE-002 (unsafe CORS on sensitive endpoints): Zod-validated `CorsInput`, declared-evidence decision table (credentialed wildcard or reflected origin, `null` origin, unanchored origin patterns, broad origins on sensitive routes), and CLI support through the `BFE-002` config key. Origin patterns are checked against a strict allowlist grammar (string scanning, never executed); broad forms fail and unrecognised forms are not assessed.
