# @bug-free-eureka/core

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
