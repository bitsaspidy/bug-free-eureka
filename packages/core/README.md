# @bug-free-eureka/core

Deterministic API security and configuration rule engine.

Framework-free rule engine, eight rules (BFE-001 to BFE-008), finding model, report builder and a deep redaction utility (`redact`). Beta: `npm install @bug-free-eureka/core@beta`. Docs: https://bitsaspidy.github.io/bug-free-eureka/

## Check evidence before a run

Rules check their own input and report `not_assessed` when it is invalid. A tool that writes evidence files can check them earlier:

```ts
import { validateRuleInput, type LoginRateLimitInput } from "@bug-free-eureka/core";

const result = validateRuleInput("BFE-004", JSON.parse(text));
if (!result.ok) console.error(result.problem); // "input invalid: <paths>", never values
```

## Errors

Every error the packages throw on purpose extends `BfeError` and has a stable `code`, such as `E_INPUT_INVALID` or `E_RATE_LIMIT_OPTIONS`. Compare `code` rather than using `instanceof`, because an app can load the ESM and the CJS build side by side. The full list is the `BfeErrorCode` type.
