# Rules

Each rule reads one evidence file and returns `pass`, `warning`, `fail` or `not_assessed`, with evidence and a suggested fix. Severities are defaults, not a judgment of your actual risk.

| ID | Checks for | Default severity |
|---|---|---|
| [BFE-001](./BFE-001) | Missing recommended security headers | medium |
| [BFE-002](./BFE-002) | Unsafe CORS on sensitive endpoints | high |
| [BFE-003](./BFE-003) | Missing request-size limit | medium |
| [BFE-004](./BFE-004) | Missing declared login rate-limit policy | high |
| [BFE-005](./BFE-005) | Sensitive data in configured logging | high |
| [BFE-006](./BFE-006) | Unsafe trusted-proxy configuration | high |
| [BFE-007](./BFE-007) | Stack traces in production error handling | medium |
| [BFE-008](./BFE-008) | Insecure session-cookie properties | high |

BFE-009 and BFE-010 are planned for a later release.

Each rule page is the full specification: its input type (section 2.1), decision table, fixtures and known limits.
