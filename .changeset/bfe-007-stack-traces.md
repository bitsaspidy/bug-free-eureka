---
"@bug-free-eureka/core": minor
"@bug-free-eureka/cli": minor
---

Add rule BFE-007 (stack traces in production error handling): Zod-validated `StackTracesInput`, a decision table for custom error handlers, the `errorhandler` package and Express's default handler against the declared `NODE_ENV`, and `builtinRules` registration. The CLI accepts `BFE-007` in its config and schema.
